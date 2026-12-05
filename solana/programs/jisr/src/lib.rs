//! Jisr launchpad for Solana.
//!
//! Same rules as the EVM contracts (`CoinMarket.sol`), with the pricing done by the `jisr-math` crate:
//!   * every coin is sold at one fixed price, and the money stays in the coin's own stablecoin vault;
//!   * the vault can always buy back every outstanding coin at the floor price;
//!   * after the sale sells out, the fee that stays in the vault lifts the floor, which never falls;
//!   * 5% fee on every trade: 1% creator, 2% launchpad, 2% stays in the vault.
//!   * launch rules for the creator's own wallet: it holds 5% of supply at most, sells and moves nothing
//!     for 30 days, then 3% of what it bought unlocks each day, all of it on day 64 (moving coins to another
//!     wallet stays blocked until day 64; the transfer hook enforces that part).
//!
//! Who controls what:
//!   * A coin's vaults are owned by its `Market` account, a program-derived address with no private key.
//!     Stablecoins leave only to a seller (by formula), to the creator (the 1%) and to the platform
//!     wallet (the 2%). There is no instruction that withdraws anything else.
//!   * The coin's mint authority is removed in the same instruction that creates it, and it never has a
//!     freeze authority.
//!   * The admin recorded in `Config` can change the platform wallet and hand the admin role on. Nothing else.
//!   * For "nobody can change the rules" to hold, the program's upgrade authority must be removed after
//!     deployment. Until then, whoever holds it can replace this code.
//!
//! Wallets and explorers learn a coin's name and ticker from a Metaplex metadata account. `create_coin`
//! writes it once, marked unchangeable, with the market's address as its authority: an address with no
//! private key. Nobody can edit it afterwards.
//!
//! Paying with SOL is done by the app, not here: it puts a swap (SOL to the stablecoin) and `buy` in one
//! transaction, so both succeed or neither does. This program only ever touches the stablecoin.

use anchor_lang::prelude::*;
use anchor_lang::solana_program::instruction::{AccountMeta, Instruction};
use anchor_lang::solana_program::program::invoke_signed;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_2022::spl_token_2022::instruction::AuthorityType;
use anchor_spl::token::{self, Mint, Token, TokenAccount, Transfer};
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{self, Mint as CoinMint, MintTo, SetAuthority, TokenAccount as CoinAccount};
use jisr_hook::EXTRA_METAS_SEED;
use jisr_math::{MathError, COIN_DECIMALS, CREATOR_MAX, CREATOR_VEST_SECS, HOLD_SLOTS, MAX_WALLET, STAMP_SEED, TOTAL_SUPPLY};

mod lane;
pub use lane::*;

declare_id!("5cbX2QdxMq948ySWxF6yHruKFtpp5Kf8WGA1wb3BaKC8");

pub const CONFIG_SEED: &[u8] = b"config";
pub const COIN_SEED: &[u8] = b"coin";
pub const MARKET_SEED: &[u8] = b"market";
/// One account per buyer and coin holding the money that buyer set aside (draft proposal).
pub const PROTECT_SEED: &[u8] = b"protect";

/// The Metaplex Token Metadata program, which wallets and explorers read a token's name from.
pub mod metaplex {
    use anchor_lang::prelude::Pubkey;
    pub const ID: Pubkey = anchor_lang::solana_program::pubkey!("metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s");
}
pub const METADATA_SEED: &[u8] = b"metadata";
/// Metaplex accepts a link of at most 200 bytes.
pub const MAX_METADATA_URI: usize = 200;

#[program]
pub mod jisr {
    use super::*;

    /// One-time setup. Records the stablecoin, the platform wallet and the admin.
    /// Anyone may send it, once. The deployment script sends it right after deploying, reads the settings
    /// back, and only then makes the program final; if somebody else got in first it takes the program down.
    pub fn initialize(ctx: Context<Initialize>, platform_wallet: Pubkey) -> Result<()> {
        // u64 amounts: above 9 decimals the reserves would overflow at ordinary sizes (internal review, finding 8)
        require!(ctx.accounts.stable_mint.decimals <= 9, JisrError::UnsupportedStablecoin);
        let sale_price = jisr_math::sale_price(ctx.accounts.stable_mint.decimals).ok_or(JisrError::Overflow)?;
        require!(sale_price > 0, JisrError::UnsupportedStablecoin);
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.admin.key();
        config.pending_admin = Pubkey::default();
        config.platform_wallet = platform_wallet;
        config.stable_mint = ctx.accounts.stable_mint.key();
        config.sale_price = sale_price;
        config.coin_count = 0;
        config.bump = ctx.bumps.config;
        let f = jisr_math::Fees::default();
        config.fee_creator_bps = f.creator_bps as u16;
        config.fee_platform_bps = f.platform_bps as u16;
        config.fee_reserve_bps = f.reserve_bps as u16;
        config.promo_creator_bps = 0;
        config.promo_platform_bps = 0;
        config.promo_reserve_bps = 0;
        config.promo_ends = 0;
        Ok(())
    }

    /// Change the wallet that receives the launchpad's 2% fee. Admin only.
    pub fn set_platform_wallet(ctx: Context<AdminOnly>, new_wallet: Pubkey) -> Result<()> {
        ctx.accounts.config.platform_wallet = new_wallet;
        emit!(PlatformWalletChanged { new_wallet });
        Ok(())
    }

    /// Set the trading fee outside promotions (creator, launchpad, floor reserve). Never above 2% in total. Admin only.
    pub fn set_fees(ctx: Context<AdminOnly>, creator_bps: u16, platform_bps: u16, reserve_bps: u16) -> Result<()> {
        require!((creator_bps as u64 + platform_bps as u64 + reserve_bps as u64) <= jisr_math::MAX_FEE_BPS, JisrError::FeeTooHigh);
        let c = &mut ctx.accounts.config;
        c.fee_creator_bps = creator_bps;
        c.fee_platform_bps = platform_bps;
        c.fee_reserve_bps = reserve_bps;
        emit!(FeesChanged { creator_bps, platform_bps, reserve_bps });
        Ok(())
    }

    /// Run a promotional fee until `ends` (unix time, at most 90 days ahead; a past time ends it). Admin only.
    pub fn set_promotion(ctx: Context<AdminOnly>, creator_bps: u16, platform_bps: u16, reserve_bps: u16, ends: i64) -> Result<()> {
        require!((creator_bps as u64 + platform_bps as u64 + reserve_bps as u64) <= jisr_math::MAX_FEE_BPS, JisrError::FeeTooHigh);
        require!(ends <= Clock::get()?.unix_timestamp + 90 * 86_400, JisrError::BadPromotion);
        let c = &mut ctx.accounts.config;
        c.promo_creator_bps = creator_bps;
        c.promo_platform_bps = platform_bps;
        c.promo_reserve_bps = reserve_bps;
        c.promo_ends = ends;
        emit!(PromotionSet { creator_bps, platform_bps, reserve_bps, ends });
        Ok(())
    }

    /// Name the next admin. They take over only when they call `accept_admin`.
    pub fn propose_admin(ctx: Context<AdminOnly>, new_admin: Pubkey) -> Result<()> {
        ctx.accounts.config.pending_admin = new_admin;
        Ok(())
    }

    pub fn accept_admin(ctx: Context<AcceptAdmin>) -> Result<()> {
        let config = &mut ctx.accounts.config;
        config.admin = ctx.accounts.new_admin.key();
        config.pending_admin = Pubkey::default();
        Ok(())
    }

    /// Launch a coin. The caller becomes its creator and earns the 1% creator fee.
    /// The creator receives no coins. The whole supply is minted to the market's vault and the
    /// mint authority is removed before this instruction ends.
    ///
    /// `uri` is the coin's details as the Jisr page stores them. `metadata_uri` is the link written into the
    /// coin's Metaplex metadata, where wallets look for its picture; it may be empty.
    ///
    /// With `metadata_uri` absent, no Metaplex metadata is written at all. The Metaplex program belongs to
    /// someone else and can be changed by them; this program cannot be changed. If that program ever stops
    /// accepting this call, coins can still be launched without it, and trading never depends on it.
    pub fn create_coin(ctx: Context<CreateCoin>, name: String, symbol: String, uri: String, metadata_uri: Option<String>) -> Result<()> {
        require!(
            (2..=32).contains(&name.len())
                && (2..=10).contains(&symbol.len())
                && uri.len() <= 400
                && metadata_uri.as_ref().map_or(true, |link| link.len() <= MAX_METADATA_URI),
            JisrError::BadName
        );

        let coin_mint = ctx.accounts.coin_mint.key();
        let index = ctx.accounts.config.coin_count;
        let market = &mut ctx.accounts.market;
        market.creator = ctx.accounts.creator.key();
        market.coin_mint = coin_mint;
        market.index = index;
        market.sale_price = ctx.accounts.config.sale_price;
        market.floor_price = ctx.accounts.config.sale_price;
        market.floor_out = 0;
        market.curve_out = 0;
        market.floor_reserve = 0;
        market.premium_reserve = 0;
        market.creator_fees = 0;
        market.platform_fees = 0;
        market.graduated = false;
        market.bump = ctx.bumps.market;
        market.name = name.clone();
        market.symbol = symbol.clone();
        market.uri = uri;
        // launch rules for the creator's own wallet: 5% at most, nothing sold or moved for 30 days, then 3%
        // of what they bought unlocks each day, all of it on day 64 (see `creator_bought`, `creator_sold`, the hook)
        market.launched_at = Clock::get()?.unix_timestamp;
        market.creator_bought = 0;
        market.creator_sold = 0;

        let bump = [market.bump];
        let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
        token_interface::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.coin_token_program.to_account_info(),
                MintTo { mint: ctx.accounts.coin_mint.to_account_info(), to: ctx.accounts.coin_vault.to_account_info(), authority: ctx.accounts.market.to_account_info() },
                &[seeds],
            ),
            TOTAL_SUPPLY,
        )?;

        // The transfer check (Token-2022 transfer hook): names this coin's vault, signed by the market as the
        // coin's mint authority. From here on every transfer between wallets is checked by `jisr_hook`.
        jisr_hook::cpi::initialize(CpiContext::new_with_signer(
            ctx.accounts.hook_program.to_account_info(),
            jisr_hook::cpi::accounts::Initialize {
                payer: ctx.accounts.creator.to_account_info(),
                mint_authority: ctx.accounts.market.to_account_info(),
                mint: ctx.accounts.coin_mint.to_account_info(),
                vault: ctx.accounts.coin_vault.to_account_info(),
                extra_metas: ctx.accounts.extra_metas.to_account_info(),
                system_program: ctx.accounts.system_program.to_account_info(),
            },
            &[seeds],
        ))?;

        // The coin's name, ticker and link for wallets and explorers, kept in the coin's own mint (Token-2022
        // metadata, which the mint points to itself). Written once; its update authority is then removed, so
        // nobody can edit it. Without a link nothing is written and wallets show the address only.
        if let Some(link) = metadata_uri {
            let mint_info = ctx.accounts.coin_mint.to_account_info();
            // the mint grows to hold the metadata: pay the extra rent first
            let added = 4 + 32 + 32 + (4 + name.len()) + (4 + symbol.len()) + (4 + link.len()) + 4;
            let need = Rent::get()?.minimum_balance(mint_info.data_len() + added).saturating_sub(mint_info.lamports());
            if need > 0 {
                anchor_lang::system_program::transfer(
                    CpiContext::new(ctx.accounts.system_program.to_account_info(), anchor_lang::system_program::Transfer { from: ctx.accounts.creator.to_account_info(), to: mint_info.clone() }),
                    need,
                )?;
            }
            token_interface::token_metadata_initialize(
                CpiContext::new_with_signer(
                    ctx.accounts.coin_token_program.to_account_info(),
                    token_interface::TokenMetadataInitialize {
                        program_id: ctx.accounts.coin_token_program.to_account_info(),
                        metadata: mint_info.clone(),
                        update_authority: ctx.accounts.market.to_account_info(),
                        mint_authority: ctx.accounts.market.to_account_info(),
                        mint: mint_info.clone(),
                    },
                    &[seeds],
                ),
                name.clone(),
                symbol.clone(),
                link,
            )?;
            token_interface::token_metadata_update_authority(
                CpiContext::new_with_signer(
                    ctx.accounts.coin_token_program.to_account_info(),
                    token_interface::TokenMetadataUpdateAuthority {
                        program_id: ctx.accounts.coin_token_program.to_account_info(),
                        metadata: mint_info.clone(),
                        current_authority: ctx.accounts.market.to_account_info(),
                        new_authority: ctx.accounts.market.to_account_info(),
                    },
                    &[seeds],
                ),
                anchor_spl::token_2022_extensions::spl_pod::optional_keys::OptionalNonZeroPubkey::default(),
            )?;
        }

        token_interface::set_authority(
            CpiContext::new_with_signer(
                ctx.accounts.coin_token_program.to_account_info(),
                SetAuthority { current_authority: ctx.accounts.market.to_account_info(), account_or_mint: ctx.accounts.coin_mint.to_account_info() },
                &[seeds],
            ),
            AuthorityType::MintTokens,
            None,
        )?;

        ctx.accounts.config.coin_count = index.checked_add(1).ok_or(JisrError::Overflow)?;
        emit!(CoinCreated { creator: ctx.accounts.creator.key(), coin_mint, market: ctx.accounts.market.key(), index, name, symbol });
        Ok(())
    }

    /// Buy exactly `coins_out` coins. `max_stable_in` is the most the buyer agrees to pay, fees included.
    pub fn buy(ctx: Context<Buy>, coins_out: u64, max_stable_in: u64) -> Result<()> {
        let mut m = ctx.accounts.market.math();
        m.fees = ctx.accounts.config.fees_now()?;
        let q = m.quote_buy(coins_out).map_err(JisrError::from)?;
        require!(q.total <= max_stable_in, JisrError::Slippage);
        let held_after = ctx.accounts.buyer_coin.amount.checked_add(coins_out).ok_or(JisrError::Overflow)?;
        require!(held_after <= MAX_WALLET, JisrError::WalletLimit);
        creator_bought(&mut ctx.accounts.market, &ctx.accounts.buyer.key(), held_after, coins_out)?;
        ctx.accounts.stamp.slot = Clock::get()?.slot;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer { from: ctx.accounts.buyer_stable.to_account_info(), to: ctx.accounts.stable_vault.to_account_info(), authority: ctx.accounts.buyer.to_account_info() },
            ),
            q.total,
        )?;

        let floor_before = m.floor_price;
        let graduated_now = m.apply_buy(&q).map_err(JisrError::from)?;
        ctx.accounts.market.store(&m);

        let coin_mint = ctx.accounts.market.coin_mint;
        let bump = [ctx.accounts.market.bump];
        let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
        move_coins(
            &ctx.accounts.coin_token_program,
            ctx.accounts.coin_vault.to_account_info(),
            ctx.accounts.coin_mint.to_account_info(),
            ctx.accounts.buyer_coin.to_account_info(),
            ctx.accounts.market.to_account_info(),
            &[ctx.accounts.hook_program.to_account_info(), ctx.accounts.extra_metas.to_account_info(), ctx.accounts.coin_vault.to_account_info(), ctx.accounts.market.to_account_info(), ctx.accounts.jisr_program.to_account_info(), ctx.accounts.vault_stamp.to_account_info()],
            coins_out,
            &[seeds],
        )?;

        emit!(Bought { market: ctx.accounts.market.key(), buyer: ctx.accounts.buyer.key(), coins: coins_out, stable_paid: q.total });
        if graduated_now {
            emit!(Graduated { market: ctx.accounts.market.key(), floor_reserve: m.floor_reserve });
        }
        if m.floor_price > floor_before {
            emit!(FloorRaised { market: ctx.accounts.market.key(), floor_price: m.floor_price });
        }
        Ok(())
    }

    /// Sell `coins_in` coins. The stablecoin is paid to `recipient_stable`, which may belong to anyone.
    pub fn sell(ctx: Context<Sell>, coins_in: u64, min_stable_out: u64) -> Result<()> {
        let mut m = ctx.accounts.market.math();
        m.fees = ctx.accounts.config.fees_now()?;
        let q = m.quote_sell(coins_in).map_err(JisrError::from)?;
        require!(q.net >= min_stable_out, JisrError::Slippage);
        held_long_enough(&ctx.accounts.stamp)?;
        creator_sells(&mut ctx.accounts.market, &ctx.accounts.seller.key(), coins_in)?;

        move_coins(
            &ctx.accounts.coin_token_program,
            ctx.accounts.seller_coin.to_account_info(),
            ctx.accounts.coin_mint.to_account_info(),
            ctx.accounts.coin_vault.to_account_info(),
            ctx.accounts.seller.to_account_info(),
            &[ctx.accounts.hook_program.to_account_info(), ctx.accounts.extra_metas.to_account_info(), ctx.accounts.coin_vault.to_account_info(), ctx.accounts.market.to_account_info(), ctx.accounts.jisr_program.to_account_info(), ctx.accounts.stamp.to_account_info()],
            coins_in,
            &[],
        )?;

        let floor_before = m.floor_price;
        m.apply_sell(&q).map_err(JisrError::from)?;
        ctx.accounts.market.store(&m);

        let coin_mint = ctx.accounts.market.coin_mint;
        let bump = [ctx.accounts.market.bump];
        let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer { from: ctx.accounts.stable_vault.to_account_info(), to: ctx.accounts.recipient_stable.to_account_info(), authority: ctx.accounts.market.to_account_info() },
                &[seeds],
            ),
            q.net,
        )?;

        emit!(Sold { market: ctx.accounts.market.key(), seller: ctx.accounts.seller.key(), coins: coins_in, stable_out: q.net });
        if m.floor_price > floor_before {
            emit!(FloorRaised { market: ctx.accounts.market.key(), floor_price: m.floor_price });
        }
        Ok(())
    }

    /// Buy `coins_out` coins and set aside `protect_bps` (0, 3000, 5000 or 7000) of the money in the
    /// buyer's name (draft proposal). The set-aside part buys nothing and does not move the price; it
    /// comes back, with no fee, through `sell_protected` or `reclaim_protection`.
    pub fn buy_protected(ctx: Context<BuyProtected>, coins_out: u64, protect_bps: u64, max_stable_in: u64) -> Result<()> {
        let mut m = ctx.accounts.market.math();
        m.fees = ctx.accounts.config.fees_now()?;
        let (q, kept) = m.quote_buy_protected(coins_out, protect_bps).map_err(JisrError::from)?;
        require!(q.total <= max_stable_in, JisrError::Slippage);
        // a buy that sets money aside is outside the 2.5% wallet limit; one that sets nothing aside is not
        let held_after = ctx.accounts.buyer_coin.amount.checked_add(coins_out).ok_or(JisrError::Overflow)?;
        require!(kept > 0 || held_after <= MAX_WALLET, JisrError::WalletLimit);
        creator_bought(&mut ctx.accounts.market, &ctx.accounts.buyer.key(), held_after, coins_out)?;
        ctx.accounts.stamp.slot = Clock::get()?.slot;

        token::transfer(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                Transfer { from: ctx.accounts.buyer_stable.to_account_info(), to: ctx.accounts.stable_vault.to_account_info(), authority: ctx.accounts.buyer.to_account_info() },
            ),
            q.total,
        )?;

        let floor_before = m.floor_price;
        let graduated_now = m.apply_buy_protected(&q, kept).map_err(JisrError::from)?;
        ctx.accounts.market.store(&m);
        let p = &mut ctx.accounts.protection;
        p.owner = ctx.accounts.buyer.key();
        p.market = ctx.accounts.market.key();
        p.bump = ctx.bumps.protection;
        p.amount = p.amount.checked_add(kept).ok_or(JisrError::Overflow)?;

        let coin_mint = ctx.accounts.market.coin_mint;
        let bump = [ctx.accounts.market.bump];
        let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
        move_coins(
            &ctx.accounts.coin_token_program,
            ctx.accounts.coin_vault.to_account_info(),
            ctx.accounts.coin_mint.to_account_info(),
            ctx.accounts.buyer_coin.to_account_info(),
            ctx.accounts.market.to_account_info(),
            &[ctx.accounts.hook_program.to_account_info(), ctx.accounts.extra_metas.to_account_info(), ctx.accounts.coin_vault.to_account_info(), ctx.accounts.market.to_account_info(), ctx.accounts.jisr_program.to_account_info(), ctx.accounts.vault_stamp.to_account_info()],
            coins_out,
            &[seeds],
        )?;

        emit!(Bought { market: ctx.accounts.market.key(), buyer: ctx.accounts.buyer.key(), coins: coins_out, stable_paid: q.total });
        if kept > 0 {
            emit!(Protected { market: ctx.accounts.market.key(), buyer: ctx.accounts.buyer.key(), amount: kept });
        }
        if graduated_now {
            emit!(Graduated { market: ctx.accounts.market.key(), floor_reserve: m.floor_reserve });
        }
        if m.floor_price > floor_before {
            emit!(FloorRaised { market: ctx.accounts.market.key(), floor_price: m.floor_price });
        }
        Ok(())
    }

    /// Re-inject: buy `coins_out` coins with money set aside in the buyer's name by earlier protected
    /// buys. It is an ordinary buy at the current price with the normal fee, paid from the set-aside
    /// money that already sits in the vault, so no stablecoin moves. `max_protected_in` is the most of
    /// that money the buyer agrees to spend. The coins are not protected: over the life of one
    /// protection account at most 2.5% of supply can be bought this way.
    pub fn reinject(ctx: Context<Reinject>, coins_out: u64, max_protected_in: u64) -> Result<()> {
        let mut m = ctx.accounts.market.math();
        m.fees = ctx.accounts.config.fees_now()?;
        let q = m.quote_buy(coins_out).map_err(JisrError::from)?;
        require!(q.total <= max_protected_in, JisrError::Slippage);
        require!(q.total <= ctx.accounts.protection.amount, JisrError::NotEnoughProtected);
        let reinjected = ctx.accounts.protection.reinjected.checked_add(coins_out).ok_or(JisrError::Overflow)?;
        require!(reinjected <= MAX_WALLET, JisrError::WalletLimit);
        let held_after = ctx.accounts.buyer_coin.amount.checked_add(coins_out).ok_or(JisrError::Overflow)?;
        creator_bought(&mut ctx.accounts.market, &ctx.accounts.buyer.key(), held_after, coins_out)?;
        ctx.accounts.stamp.slot = Clock::get()?.slot;

        let floor_before = m.floor_price;
        let graduated_now = m.apply_reinject(&q).map_err(JisrError::from)?;
        ctx.accounts.market.store(&m);
        let p = &mut ctx.accounts.protection;
        p.amount -= q.total;
        p.reinjected = reinjected;

        let coin_mint = ctx.accounts.market.coin_mint;
        let bump = [ctx.accounts.market.bump];
        let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
        move_coins(
            &ctx.accounts.coin_token_program,
            ctx.accounts.coin_vault.to_account_info(),
            ctx.accounts.coin_mint.to_account_info(),
            ctx.accounts.buyer_coin.to_account_info(),
            ctx.accounts.market.to_account_info(),
            &[ctx.accounts.hook_program.to_account_info(), ctx.accounts.extra_metas.to_account_info(), ctx.accounts.coin_vault.to_account_info(), ctx.accounts.market.to_account_info(), ctx.accounts.jisr_program.to_account_info(), ctx.accounts.vault_stamp.to_account_info()],
            coins_out,
            &[seeds],
        )?;

        emit!(Reinjected { market: ctx.accounts.market.key(), buyer: ctx.accounts.buyer.key(), coins: coins_out, protected_spent: q.total });
        emit!(Bought { market: ctx.accounts.market.key(), buyer: ctx.accounts.buyer.key(), coins: coins_out, stable_paid: q.total });
        if graduated_now {
            emit!(Graduated { market: ctx.accounts.market.key(), floor_reserve: m.floor_reserve });
        }
        if m.floor_price > floor_before {
            emit!(FloorRaised { market: ctx.accounts.market.key(), floor_price: m.floor_price });
        }
        Ok(())
    }

    /// Sell `coins_in` coins and receive, with the sale, the same share of the money set aside in the
    /// seller's name as the share of their coins they sell (draft proposal).
    pub fn sell_protected(ctx: Context<SellProtected>, coins_in: u64, min_stable_out: u64) -> Result<()> {
        let mut m = ctx.accounts.market.math();
        m.fees = ctx.accounts.config.fees_now()?;
        let q = m.quote_sell(coins_in).map_err(JisrError::from)?;
        let back = jisr_math::protection_return(ctx.accounts.protection.amount, coins_in, ctx.accounts.seller_coin.amount).map_err(JisrError::from)?;
        let out = q.net.checked_add(back).ok_or(JisrError::Overflow)?;
        require!(out >= min_stable_out, JisrError::Slippage);
        held_long_enough(&ctx.accounts.stamp)?;
        creator_sells(&mut ctx.accounts.market, &ctx.accounts.seller.key(), coins_in)?;

        move_coins(
            &ctx.accounts.coin_token_program,
            ctx.accounts.seller_coin.to_account_info(),
            ctx.accounts.coin_mint.to_account_info(),
            ctx.accounts.coin_vault.to_account_info(),
            ctx.accounts.seller.to_account_info(),
            &[ctx.accounts.hook_program.to_account_info(), ctx.accounts.extra_metas.to_account_info(), ctx.accounts.coin_vault.to_account_info(), ctx.accounts.market.to_account_info(), ctx.accounts.jisr_program.to_account_info(), ctx.accounts.stamp.to_account_info()],
            coins_in,
            &[],
        )?;

        let floor_before = m.floor_price;
        m.apply_sell(&q).map_err(JisrError::from)?;
        m.release_protection(back).map_err(JisrError::from)?;
        ctx.accounts.market.store(&m);
        ctx.accounts.protection.amount -= back;
        // Nothing left in the seller's name: the account goes, and its rent goes back to the seller. An account
        // that has re-injected stays until the wallet holds none of the coin, so its count of re-injected coins
        // (2.5% of supply at most) cannot be started again by emptying and remaking it (review finding L-3).
        let coins_left = ctx.accounts.seller_coin.amount.saturating_sub(coins_in);
        let closed = ctx.accounts.protection.amount == 0 && (ctx.accounts.protection.reinjected == 0 || coins_left == 0);

        let coin_mint = ctx.accounts.market.coin_mint;
        let bump = [ctx.accounts.market.bump];
        let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
        token::transfer(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                Transfer { from: ctx.accounts.stable_vault.to_account_info(), to: ctx.accounts.recipient_stable.to_account_info(), authority: ctx.accounts.market.to_account_info() },
                &[seeds],
            ),
            out,
        )?;

        if closed {
            ctx.accounts.protection.close(ctx.accounts.seller.to_account_info())?;
        }
        emit!(Sold { market: ctx.accounts.market.key(), seller: ctx.accounts.seller.key(), coins: coins_in, stable_out: out });
        if back > 0 {
            emit!(ProtectionReturned { market: ctx.accounts.market.key(), holder: ctx.accounts.seller.key(), amount: back });
        }
        if m.floor_price > floor_before {
            emit!(FloorRaised { market: ctx.accounts.market.key(), floor_price: m.floor_price });
        }
        Ok(())
    }

    /// Take back everything set aside in your name once you hold none of this coin, for example after
    /// selling with plain `sell` or moving the coins to another wallet (draft proposal).
    pub fn reclaim_protection(ctx: Context<ReclaimProtection>) -> Result<()> {
        require!(ctx.accounts.owner_coin.amount == 0, JisrError::StillHolding);
        let amount = ctx.accounts.protection.amount;
        require!(amount > 0, JisrError::ZeroAmount);
        let mut m = ctx.accounts.market.math();
        m.release_protection(amount).map_err(JisrError::from)?;
        ctx.accounts.market.store(&m);
        ctx.accounts.protection.amount = 0;
        pay_from_vault(&ctx.accounts.market, &ctx.accounts.stable_vault, &ctx.accounts.recipient_stable, &ctx.accounts.token_program, amount)?;
        // the account is empty now: it goes, and its rent goes back to the owner
        ctx.accounts.protection.close(ctx.accounts.owner.to_account_info())?;
        emit!(ProtectionReturned { market: ctx.accounts.market.key(), holder: ctx.accounts.owner.key(), amount });
        Ok(())
    }

    /// Pay the creator the 1% fees collected so far. Anyone may call; the money goes to the creator.
    pub fn claim_creator_fees(ctx: Context<ClaimCreatorFees>) -> Result<()> {
        let amount = ctx.accounts.market.creator_fees;
        ctx.accounts.market.creator_fees = 0;
        pay_from_vault(&ctx.accounts.market, &ctx.accounts.stable_vault, &ctx.accounts.creator_stable, &ctx.accounts.token_program, amount)
    }

    /// Pay the launchpad the 2% fees collected so far. Anyone may call; the money goes to the platform wallet.
    pub fn sweep_platform_fees(ctx: Context<SweepPlatformFees>) -> Result<()> {
        let amount = ctx.accounts.market.platform_fees;
        ctx.accounts.market.platform_fees = 0;
        pay_from_vault(&ctx.accounts.market, &ctx.accounts.stable_vault, &ctx.accounts.platform_stable, &ctx.accounts.token_program, amount)
    }

    // ------------------------------------------------------------------ fair lane (see lane.rs)

    /// Buy `coins` in the batch now open (`id`), paying at most `max_stable` (deposited now).
    /// `displaced_owner` names the owner of the order this one would push out of a full batch (or the buyer).
    pub fn lane_order_buy(ctx: Context<LaneOrderBuy>, id: u64, coins: u64, max_stable: u64, displaced_owner: Pubkey) -> Result<()> {
        lane::order_buy(ctx, id, coins, max_stable, displaced_owner)
    }

    /// Sell `coins` in the batch now open, for at least `min_stable`. The coins are deposited now.
    pub fn lane_order_sell(ctx: Context<LaneOrderSell>, id: u64, coins: u64, min_stable: u64, displaced_owner: Pubkey) -> Result<()> {
        lane::order_sell(ctx, id, coins, min_stable, displaced_owner)
    }

    /// Settle a closed batch. Anyone may send it.
    pub fn lane_settle(ctx: Context<LaneSettle>, id: u64) -> Result<()> {
        lane::settle(ctx, id)
    }

    /// Take one order's result from a settled batch.
    pub fn lane_claim(ctx: Context<LaneClaim>, id: u64, buy: bool, index: u8) -> Result<()> {
        lane::claim(ctx, id, buy, index)
    }

    /// Take what orders cancelled by larger ones left in your lane account.
    pub fn lane_withdraw(ctx: Context<LaneWithdraw>) -> Result<()> {
        lane::withdraw(ctx)
    }

    /// Add any stablecoin sent to the vault outside a trade to the floor reserve. It can only grow the reserve.
    pub fn reinforce(ctx: Context<Reinforce>) -> Result<()> {
        let mut m = ctx.accounts.market.math();
        let accounted = m.accounted().map_err(JisrError::from)?;
        let surplus = ctx.accounts.stable_vault.amount.saturating_sub(accounted);
        if surplus > 0 {
            let floor_before = m.floor_price;
            m.reinforce(surplus).map_err(JisrError::from)?;
            ctx.accounts.market.store(&m);
            if m.floor_price > floor_before {
                emit!(FloorRaised { market: ctx.accounts.market.key(), floor_price: m.floor_price });
            }
        }
        Ok(())
    }
}

/// The creator's wallet holds 5% of supply at most, protected buys included; what it buys is counted.
/// A wallet's coins bought less than HOLD_SLOTS slots ago cannot be sold yet (a wallet that never bought has no stamp).
fn held_long_enough(stamp: &AccountInfo) -> Result<()> {
    if *stamp.owner != crate::ID {
        return Ok(());
    }
    let d = stamp.try_borrow_data()?;
    if d.len() < 16 {
        return Ok(());
    }
    let slot = u64::from_le_bytes(d[8..16].try_into().unwrap());
    require!(Clock::get()?.slot >= slot.saturating_add(HOLD_SLOTS), JisrError::SameSlot);
    Ok(())
}

fn creator_bought(market: &mut Account<Market>, buyer: &Pubkey, held_after: u64, coins_out: u64) -> Result<()> {
    if *buyer != market.creator {
        return Ok(());
    }
    require!(held_after <= CREATOR_MAX, JisrError::CreatorCap);
    market.creator_bought = market.creator_bought.checked_add(coins_out).ok_or(JisrError::Overflow)?;
    Ok(())
}

/// The creator sells nothing in the first 30 days, then 3% of what they bought unlocks each day, all on day 64.
fn creator_sells(market: &mut Account<Market>, seller: &Pubkey, coins_in: u64) -> Result<()> {
    if *seller != market.creator {
        return Ok(());
    }
    let elapsed = Clock::get()?.unix_timestamp.saturating_sub(market.launched_at);
    if elapsed < CREATOR_VEST_SECS {
        require!(
            jisr_math::creator_may_sell(market.creator_bought, market.creator_sold, coins_in, elapsed),
            JisrError::CreatorLocked
        );
    }
    market.creator_sold = market.creator_sold.saturating_add(coins_in);
    Ok(())
}

/// Move coins with Token-2022, passing the accounts its transfer check needs.
#[allow(clippy::too_many_arguments)]
fn move_coins<'info>(
    coin_token_program: &Program<'info, Token2022>,
    from: AccountInfo<'info>,
    mint: AccountInfo<'info>,
    to: AccountInfo<'info>,
    authority: AccountInfo<'info>,
    hook_accounts: &[AccountInfo<'info>],
    amount: u64,
    seeds: &[&[&[u8]]],
) -> Result<()> {
    anchor_spl::token_2022::spl_token_2022::onchain::invoke_transfer_checked(
        coin_token_program.key, from, mint, to, authority, hook_accounts, amount, COIN_DECIMALS, seeds,
    )?;
    Ok(())
}

fn pay_from_vault<'info>(
    market: &Account<'info, Market>,
    vault: &Account<'info, TokenAccount>,
    to: &Account<'info, TokenAccount>,
    token_program: &Program<'info, Token>,
    amount: u64,
) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    let bump = [market.bump];
    let seeds: &[&[u8]] = &[MARKET_SEED, market.coin_mint.as_ref(), &bump];
    token::transfer(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            Transfer { from: vault.to_account_info(), to: to.to_account_info(), authority: market.to_account_info() },
            &[seeds],
        ),
        amount,
    )
}

// ------------------------------------------------------------------ state

#[account]
#[derive(InitSpace)]
pub struct Config {
    /// May change `platform_wallet` and hand the admin role on. Nothing else.
    pub admin: Pubkey,
    pub pending_admin: Pubkey,
    /// Owner of the token account that receives the launchpad's 2% fee.
    pub platform_wallet: Pubkey,
    /// The stablecoin every coin is priced and reserved in. Fixed forever.
    pub stable_mint: Pubkey,
    /// $0.0001 a coin, in `jisr-math` price format. Fixed forever.
    pub sale_price: u128,
    pub coin_count: u64,
    pub bump: u8,
    /// The trading fee outside promotions, in basis points: creator, launchpad, floor reserve. Never above 2% in total.
    pub fee_creator_bps: u16,
    pub fee_platform_bps: u16,
    pub fee_reserve_bps: u16,
    /// A promotional fee, used instead until `promo_ends` (unix time).
    pub promo_creator_bps: u16,
    pub promo_platform_bps: u16,
    pub promo_reserve_bps: u16,
    pub promo_ends: i64,
}

impl Config {
    /// The fee in force now.
    pub fn fees_now(&self) -> Result<jisr_math::Fees> {
        Ok(self.fees_now_at(Clock::get()?.unix_timestamp))
    }

    /// The fee in force at unix time `now`.
    pub fn fees_now_at(&self, now: i64) -> jisr_math::Fees {
        let (c, p, r) = if now < self.promo_ends { (self.promo_creator_bps, self.promo_platform_bps, self.promo_reserve_bps) } else { (self.fee_creator_bps, self.fee_platform_bps, self.fee_reserve_bps) };
        jisr_math::Fees { creator_bps: c as u64, platform_bps: p as u64, reserve_bps: r as u64 }
    }
}

#[account]
#[derive(InitSpace)]
pub struct Market {
    pub creator: Pubkey,
    pub coin_mint: Pubkey,
    pub index: u64,
    pub sale_price: u128,
    pub floor_price: u128,
    pub floor_out: u64,
    pub curve_out: u64,
    pub floor_reserve: u64,
    pub premium_reserve: u64,
    pub creator_fees: u64,
    pub platform_fees: u64,
    pub graduated: bool,
    pub bump: u8,
    #[max_len(32)]
    pub name: String,
    #[max_len(10)]
    pub symbol: String,
    #[max_len(400)]
    pub uri: String,
    /// Money set aside by buyers who chose protection (draft proposal), held in the vault in their names.
    pub protected_total: u64,
    /// When the coin was launched (unix seconds). The creator's 30-day lock and daily 3% unlock count from here.
    pub launched_at: i64,
    /// Coins the creator's wallet bought here, and how many of them it has sold back.
    pub creator_bought: u64,
    pub creator_sold: u64,
}

/// When a wallet last bought this coin (one per wallet and coin). Sales and transfers wait HOLD_SLOTS after it.
#[account]
#[derive(InitSpace)]
pub struct Stamp {
    pub slot: u64,
}

/// Money one buyer set aside on one coin (draft proposal). Comes back, with no fee, as they sell.
#[account]
#[derive(InitSpace)]
pub struct Protection {
    pub owner: Pubkey,
    pub market: Pubkey,
    pub amount: u64,
    pub bump: u8,
    /// Coins bought by re-inject while this account has lived: 2.5% of supply at most.
    pub reinjected: u64,
}

impl Market {
    pub fn math(&self) -> jisr_math::Market {
        jisr_math::Market {
            sale_price: self.sale_price,
            floor_price: self.floor_price,
            floor_out: self.floor_out,
            curve_out: self.curve_out,
            floor_reserve: self.floor_reserve,
            premium_reserve: self.premium_reserve,
            creator_fees: self.creator_fees,
            platform_fees: self.platform_fees,
            graduated: self.graduated,
            protected_total: self.protected_total,
            fees: jisr_math::Fees::default(),
        }
    }

    pub fn store(&mut self, m: &jisr_math::Market) {
        self.floor_price = m.floor_price;
        self.floor_out = m.floor_out;
        self.curve_out = m.curve_out;
        self.floor_reserve = m.floor_reserve;
        self.premium_reserve = m.premium_reserve;
        self.creator_fees = m.creator_fees;
        self.platform_fees = m.platform_fees;
        self.graduated = m.graduated;
        self.protected_total = m.protected_total;
    }
}

// ------------------------------------------------------------------ accounts

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub stable_mint: Account<'info, Mint>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin @ JisrError::NotAdmin)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct AcceptAdmin<'info> {
    pub new_admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, constraint = config.pending_admin == new_admin.key() @ JisrError::NotAdmin)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct CreateCoin<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(address = config.stable_mint)]
    pub stable_mint: Box<Account<'info, Mint>>,
    /// The new coin. Its address is derived from the coin's number, so coins can be listed by counting.
    /// A Token-2022 mint whose every transfer between wallets is checked by `jisr_hook` (one account per
    /// wallet, 2.5% at most). The hook's own authority is the market, which has no key and no instruction
    /// here that changes it, so the check cannot be switched off.
    #[account(init, payer = creator, seeds = [COIN_SEED, &config.coin_count.to_le_bytes()], bump,
        mint::decimals = COIN_DECIMALS, mint::authority = market, mint::token_program = coin_token_program,
        extensions::transfer_hook::authority = market, extensions::transfer_hook::program_id = hook_program,
        extensions::metadata_pointer::authority = market, extensions::metadata_pointer::metadata_address = coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    #[account(init, payer = creator, space = 8 + Market::INIT_SPACE, seeds = [MARKET_SEED, coin_mint.key().as_ref()], bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(init, payer = creator, associated_token::mint = coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    /// The market's stablecoin account. Its address is known before the coin exists, and anyone may create
    /// a token account for any owner, so it is accepted if it is already there. With plain `init`, a
    /// stranger who created it first would block this coin number, and with it every later launch.
    /// It can only be the market's own standard account: the mint, the owner and the address are checked.
    /// Whatever it already holds is a gift that `reinforce` adds to the floor reserve.
    #[account(init_if_needed, payer = creator, associated_token::mint = stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub coin_token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check; created by `jisr_hook` at this address.
    #[account(mut, seeds = [EXTRA_METAS_SEED, coin_mint.key().as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.stable_mint, token::authority = buyer)]
    pub buyer_stable: Box<Account<'info, TokenAccount>>,
    /// The buyer's one canonical account for this coin, so the 2.5% limit is counted per wallet.
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = buyer, associated_token::token_program = coin_token_program)]
    pub buyer_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(address = market.coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check.
    #[account(seeds = [EXTRA_METAS_SEED, market.coin_mint.as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    #[account(init_if_needed, payer = buyer, space = 8 + Stamp::INIT_SPACE, seeds = [STAMP_SEED, market.coin_mint.as_ref(), buyer.key().as_ref()], bump)]
    pub stamp: Box<Account<'info, Stamp>>,
    /// CHECK: the market's own stamp address, which never exists; the transfer check names it for coins leaving the vault.
    #[account(seeds = [STAMP_SEED, market.coin_mint.as_ref(), market.key().as_ref()], bump)]
    pub vault_stamp: UncheckedAccount<'info>,
    /// CHECK: this program, named by the transfer check as the owner of the stamps.
    #[account(address = crate::ID)]
    pub jisr_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Sell<'info> {
    pub seller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = market.coin_mint, token::authority = seller, token::token_program = coin_token_program)]
    pub seller_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, token::mint = config.stable_mint)]
    pub recipient_stable: Box<Account<'info, TokenAccount>>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(address = market.coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check.
    #[account(seeds = [EXTRA_METAS_SEED, market.coin_mint.as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    /// CHECK: the seller's stamp (when it last bought this coin); it may not exist.
    #[account(seeds = [STAMP_SEED, market.coin_mint.as_ref(), seller.key().as_ref()], bump)]
    pub stamp: UncheckedAccount<'info>,
    /// CHECK: this program, named by the transfer check as the owner of the stamps.
    #[account(address = crate::ID)]
    pub jisr_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct BuyProtected<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(init_if_needed, payer = buyer, space = 8 + Protection::INIT_SPACE, seeds = [PROTECT_SEED, market.key().as_ref(), buyer.key().as_ref()], bump)]
    pub protection: Box<Account<'info, Protection>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.stable_mint, token::authority = buyer)]
    pub buyer_stable: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = buyer, associated_token::token_program = coin_token_program)]
    pub buyer_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(address = market.coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check.
    #[account(seeds = [EXTRA_METAS_SEED, market.coin_mint.as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    #[account(init_if_needed, payer = buyer, space = 8 + Stamp::INIT_SPACE, seeds = [STAMP_SEED, market.coin_mint.as_ref(), buyer.key().as_ref()], bump)]
    pub stamp: Box<Account<'info, Stamp>>,
    /// CHECK: the market's own stamp address, which never exists; the transfer check names it for coins leaving the vault.
    #[account(seeds = [STAMP_SEED, market.coin_mint.as_ref(), market.key().as_ref()], bump)]
    pub vault_stamp: UncheckedAccount<'info>,
    /// CHECK: this program, named by the transfer check as the owner of the stamps.
    #[account(address = crate::ID)]
    pub jisr_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct Reinject<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    /// The buyer's set-aside money on this coin: it must already exist, and it pays for the buy.
    #[account(mut, seeds = [PROTECT_SEED, market.key().as_ref(), buyer.key().as_ref()], bump = protection.bump)]
    pub protection: Box<Account<'info, Protection>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = buyer, associated_token::token_program = coin_token_program)]
    pub buyer_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(address = market.coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check.
    #[account(seeds = [EXTRA_METAS_SEED, market.coin_mint.as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
    #[account(init_if_needed, payer = buyer, space = 8 + Stamp::INIT_SPACE, seeds = [STAMP_SEED, market.coin_mint.as_ref(), buyer.key().as_ref()], bump)]
    pub stamp: Box<Account<'info, Stamp>>,
    /// CHECK: the market's own stamp address, which never exists; the transfer check names it for coins leaving the vault.
    #[account(seeds = [STAMP_SEED, market.coin_mint.as_ref(), market.key().as_ref()], bump)]
    pub vault_stamp: UncheckedAccount<'info>,
    /// CHECK: this program, named by the transfer check as the owner of the stamps.
    #[account(address = crate::ID)]
    pub jisr_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct SellProtected<'info> {
    /// Receives the rent of the protection account when it is emptied and closed.
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [PROTECT_SEED, market.key().as_ref(), seller.key().as_ref()], bump = protection.bump)]
    pub protection: Box<Account<'info, Protection>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    /// The seller's canonical account: the share returned is counted against the coins held there.
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = seller, associated_token::token_program = coin_token_program)]
    pub seller_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, token::mint = config.stable_mint)]
    pub recipient_stable: Box<Account<'info, TokenAccount>>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(address = market.coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check.
    #[account(seeds = [EXTRA_METAS_SEED, market.coin_mint.as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    /// CHECK: the seller's stamp (when it last bought this coin); it may not exist.
    #[account(seeds = [STAMP_SEED, market.coin_mint.as_ref(), seller.key().as_ref()], bump)]
    pub stamp: UncheckedAccount<'info>,
    /// CHECK: this program, named by the transfer check as the owner of the stamps.
    #[account(address = crate::ID)]
    pub jisr_program: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct ReclaimProtection<'info> {
    /// Receives the rent of the protection account, which is closed.
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [PROTECT_SEED, market.key().as_ref(), owner.key().as_ref()], bump = protection.bump)]
    pub protection: Box<Account<'info, Protection>>,
    #[account(associated_token::mint = market.coin_mint, associated_token::authority = owner, associated_token::token_program = coin_token_program)]
    pub owner_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.stable_mint)]
    pub recipient_stable: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ClaimCreatorFees<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.stable_mint, token::authority = market.creator)]
    pub creator_stable: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct SweepPlatformFees<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.stable_mint, token::authority = config.platform_wallet)]
    pub platform_stable: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct Reinforce<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
}

// ------------------------------------------------------------------ events and errors

#[event]
pub struct Protected {
    pub market: Pubkey,
    pub buyer: Pubkey,
    pub amount: u64,
}

#[event]
pub struct Reinjected {
    pub market: Pubkey,
    pub buyer: Pubkey,
    pub coins: u64,
    pub protected_spent: u64,
}

#[event]
pub struct ProtectionReturned {
    pub market: Pubkey,
    pub holder: Pubkey,
    pub amount: u64,
}

#[event]
pub struct CoinCreated {
    pub creator: Pubkey,
    pub coin_mint: Pubkey,
    pub market: Pubkey,
    pub index: u64,
    pub name: String,
    pub symbol: String,
}

#[event]
pub struct Bought {
    pub market: Pubkey,
    pub buyer: Pubkey,
    pub coins: u64,
    pub stable_paid: u64,
}

#[event]
pub struct Sold {
    pub market: Pubkey,
    pub seller: Pubkey,
    pub coins: u64,
    pub stable_out: u64,
}

#[event]
pub struct Graduated {
    pub market: Pubkey,
    pub floor_reserve: u64,
}

#[event]
pub struct FloorRaised {
    pub market: Pubkey,
    pub floor_price: u128,
}

#[event]
pub struct PlatformWalletChanged {
    pub new_wallet: Pubkey,
}

#[event]
pub struct FeesChanged {
    pub creator_bps: u16,
    pub platform_bps: u16,
    pub reserve_bps: u16,
}

#[event]
pub struct PromotionSet {
    pub creator_bps: u16,
    pub platform_bps: u16,
    pub reserve_bps: u16,
    pub ends: i64,
}

#[error_code]
pub enum JisrError {
    #[msg("Enter an amount greater than zero")]
    ZeroAmount,
    #[msg("The price moved past the limit you set")]
    Slippage,
    #[msg("The coins above the floor are sold out")]
    SoldOut,
    #[msg("More coins offered than are outstanding")]
    NotOutstanding,
    #[msg("One wallet can hold 2.5% of supply at most")]
    WalletLimit,
    #[msg("Name must be 2 to 32 bytes, symbol 2 to 10, details up to 400, metadata link up to 200")]
    BadName,
    #[msg("Only the admin can do this")]
    NotAdmin,
    #[msg("This stablecoin's decimals are not supported")]
    UnsupportedStablecoin,
    #[msg("Arithmetic overflow")]
    Overflow,
    #[msg("Protection must be 0%, 30%, 50% or 70%")]
    BadProtection,
    #[msg("Sell or move every coin first")]
    StillHolding,
    #[msg("The creator's wallet can hold 5% of supply at most")]
    CreatorCap,
    #[msg("The creator's coins are locked: nothing for 30 days, then 3% of what was bought unlocks each day")]
    CreatorLocked,
    #[msg("A wallet can sell or send a coin only about 4 seconds (10 slots) after buying it")]
    SameSlot,
    #[msg("The total fee can never pass 2%")]
    FeeTooHigh,
    #[msg("A promotion can run 90 days at most")]
    BadPromotion,
    #[msg("This batch is full of larger orders; try a larger order or the next batch")]
    BatchFull,
    #[msg("That lane account belongs to someone else")]
    WrongLaneAccount,
    #[msg("Orders go into the batch that is open now")]
    BatchClosed,
    #[msg("An order is at least 1,000 coins, and a buy at most 2.5% of supply")]
    BadOrder,
    #[msg("The coin's creator trades instantly only")]
    CreatorNotAllowed,
    #[msg("This batch is still collecting orders")]
    BatchOpen,
    #[msg("This batch is already settled")]
    AlreadySettled,
    #[msg("This order was already claimed")]
    AlreadyClaimed,
    #[msg("This order is not yours")]
    NotYourOrder,
    #[msg("A re-inject cannot cost more than the money set aside in your name")]
    NotEnoughProtected,
}



impl From<MathError> for JisrError {
    fn from(e: MathError) -> Self {
        match e {
            MathError::ZeroAmount => JisrError::ZeroAmount,
            MathError::SoldOut => JisrError::SoldOut,
            MathError::NotOutstanding => JisrError::NotOutstanding,
            MathError::Overflow => JisrError::Overflow,
            MathError::BadProtection => JisrError::BadProtection,
            MathError::NotEnoughProtected => JisrError::NotEnoughProtected,
        }
    }
}
