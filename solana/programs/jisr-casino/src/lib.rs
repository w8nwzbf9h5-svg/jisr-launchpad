//! Landing Pad, the casino option on Solana: the bonding curve of pump.fun, with its numbers.
//!
//! One program, one curve account for each coin. A coin has a supply of 1,000,000,000 with 6 decimals, all
//! of it minted once to the curve's own token account; the right to mint is then removed for good. The
//! curve is the constant product pump.fun uses: 30 virtual SOL against 1,073,000,000 coins, of which
//! 793,100,000 can be bought. When they are sold out (about 85 SOL paid in) the curve is complete and the
//! same account goes on as an open pool of the SOL really held and the last 206,900,000 coins, at the
//! same price and with no cap. (pump.fun moves the coin to its own exchange at that point; here it stays
//! in this program.) There is no floor: the price can fall to nearly zero.
//!
//! The fee on every trade is 1.25%, in SOL: 0.30% the creator's part, 0.50% to the platform wallet, and
//! 0.45% stays in the coin's pool. The creator's part waits in the curve account until it is collected,
//! and the account shows what has been collected so far. The right to it can be handed to another wallet.
//!
//! Nobody can pause a coin, take its SOL or change its curve. The admin can change the platform wallet
//! and nothing else.
//!
//! The program id below is a placeholder: the real one is set when the program's key is made at deployment.

use anchor_lang::prelude::*;
use anchor_lang::system_program;
use anchor_spl::associated_token::AssociatedToken;
use anchor_spl::token_2022::spl_token_2022::instruction::AuthorityType;
use anchor_spl::token_2022::Token2022;
use anchor_spl::token_interface::{self, Mint, MintTo, SetAuthority, TokenAccount, TransferChecked};
use jisr_math::casino::{Curve as Math, BPS, DECIMALS, TOTAL_SUPPLY};
use jisr_math::MathError;

declare_id!("xvf4671AjfEHnktg43cke5HgRHSn79akeYCp4kf95Rv");

pub const CONFIG_SEED: &[u8] = b"config";
pub const COIN_SEED: &[u8] = b"coin";
pub const CURVE_SEED: &[u8] = b"curve";
pub const MAX_URI: usize = 200;

/// The fee, fixed in the code: 1.25% of every trade.
pub const FEE_BPS: u64 = 125;
pub const CREATOR_BPS: u64 = 30;
pub const PLATFORM_BPS: u64 = 50;

#[program]
pub mod jisr_casino {
    use super::*;

    pub fn initialize(ctx: Context<Initialize>, platform_wallet: Pubkey) -> Result<()> {
        let c = &mut ctx.accounts.config;
        c.admin = ctx.accounts.admin.key();
        c.platform_wallet = platform_wallet;
        c.coin_count = 0;
        c.bump = ctx.bumps.config;
        Ok(())
    }

    /// The only thing the admin can change: the wallet that receives the platform's part of the fee.
    pub fn set_platform_wallet(ctx: Context<AdminOnly>, new_wallet: Pubkey) -> Result<()> {
        ctx.accounts.config.platform_wallet = new_wallet;
        Ok(())
    }

    /// Launch a coin. The caller becomes its creator and receives the creator's part of the fee. The
    /// creator gets no coins: the whole supply goes to the curve.
    pub fn create(ctx: Context<Create>, name: String, symbol: String, uri: String) -> Result<()> {
        require!((2..=32).contains(&name.len()) && (2..=10).contains(&symbol.len()) && uri.len() <= MAX_URI, CasinoError::BadName);
        let mint_key = ctx.accounts.mint.key();
        let index = ctx.accounts.config.coin_count;
        let m = Math::new();
        let curve = &mut ctx.accounts.curve;
        curve.mint = mint_key;
        curve.creator = ctx.accounts.creator.key();
        curve.fee_wallet = ctx.accounts.creator.key();
        curve.index = index;
        curve.bump = ctx.bumps.curve;
        curve.creator_fees = 0;
        curve.creator_fees_paid = 0;
        curve.store(&m);

        let bump = [curve.bump];
        let seeds: &[&[u8]] = &[CURVE_SEED, mint_key.as_ref(), &bump];
        token_interface::mint_to(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                MintTo { mint: ctx.accounts.mint.to_account_info(), to: ctx.accounts.vault.to_account_info(), authority: ctx.accounts.curve.to_account_info() },
                &[seeds],
            ),
            TOTAL_SUPPLY,
        )?;

        // The coin's name, ticker and link, kept in the coin's own mint for wallets and explorers. Written
        // once; its update authority is then removed, so nobody can edit it.
        let mint_info = ctx.accounts.mint.to_account_info();
        let added = 4 + 32 + 32 + (4 + name.len()) + (4 + symbol.len()) + (4 + uri.len()) + 4;
        let need = Rent::get()?.minimum_balance(mint_info.data_len() + added).saturating_sub(mint_info.lamports());
        if need > 0 {
            system_program::transfer(
                CpiContext::new(ctx.accounts.system_program.to_account_info(), system_program::Transfer { from: ctx.accounts.creator.to_account_info(), to: mint_info.clone() }),
                need,
            )?;
        }
        token_interface::token_metadata_initialize(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                token_interface::TokenMetadataInitialize {
                    program_id: ctx.accounts.token_program.to_account_info(),
                    metadata: mint_info.clone(),
                    update_authority: ctx.accounts.curve.to_account_info(),
                    mint_authority: ctx.accounts.curve.to_account_info(),
                    mint: mint_info.clone(),
                },
                &[seeds],
            ),
            name.clone(),
            symbol.clone(),
            uri,
        )?;
        token_interface::token_metadata_update_authority(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                token_interface::TokenMetadataUpdateAuthority {
                    program_id: ctx.accounts.token_program.to_account_info(),
                    metadata: mint_info.clone(),
                    current_authority: ctx.accounts.curve.to_account_info(),
                    new_authority: ctx.accounts.curve.to_account_info(),
                },
                &[seeds],
            ),
            anchor_spl::token_2022_extensions::spl_pod::optional_keys::OptionalNonZeroPubkey::default(),
        )?;
        // nobody can mint more, ever
        token_interface::set_authority(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                SetAuthority { current_authority: ctx.accounts.curve.to_account_info(), account_or_mint: ctx.accounts.mint.to_account_info() },
                &[seeds],
            ),
            AuthorityType::MintTokens,
            None,
        )?;

        ctx.accounts.config.coin_count = index.checked_add(1).ok_or(CasinoError::Overflow)?;
        emit!(Created { creator: ctx.accounts.creator.key(), mint: mint_key, curve: ctx.accounts.curve.key(), index, name, symbol });
        Ok(())
    }

    /// Buy exactly `tokens` coins. `max_sol_cost` is the most the buyer agrees to pay, the fee included.
    pub fn buy(ctx: Context<Buy>, tokens: u64, max_sol_cost: u64) -> Result<()> {
        let mut m = ctx.accounts.curve.math();
        let q = m.quote_buy(tokens, FEE_BPS).map_err(CasinoError::from)?;
        let total = q.sol.checked_add(q.fee).ok_or(CasinoError::Overflow)?;
        require!(total <= max_sol_cost, CasinoError::Slippage);
        let to_creator = q.sol * CREATOR_BPS / BPS;
        let to_platform = q.sol * PLATFORM_BPS / BPS;
        let kept = q.fee - to_creator - to_platform; // the pool's part of the fee
        let done = m.apply_buy(&q, kept).map_err(CasinoError::from)?;

        // the SOL for the curve, the pool's part of the fee and the creator's part go into the curve account
        system_program::transfer(
            CpiContext::new(ctx.accounts.system_program.to_account_info(), system_program::Transfer { from: ctx.accounts.buyer.to_account_info(), to: ctx.accounts.curve.to_account_info() }),
            q.sol + kept + to_creator,
        )?;
        if to_platform > 0 {
            system_program::transfer(
                CpiContext::new(ctx.accounts.system_program.to_account_info(), system_program::Transfer { from: ctx.accounts.buyer.to_account_info(), to: ctx.accounts.platform_wallet.to_account_info() }),
                to_platform,
            )?;
        }
        let curve = &mut ctx.accounts.curve;
        curve.store(&m);
        curve.creator_fees = curve.creator_fees.checked_add(to_creator).ok_or(CasinoError::Overflow)?;

        let mint_key = curve.mint;
        let bump = [curve.bump];
        let seeds: &[&[u8]] = &[CURVE_SEED, mint_key.as_ref(), &bump];
        token_interface::transfer_checked(
            CpiContext::new_with_signer(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked { from: ctx.accounts.vault.to_account_info(), mint: ctx.accounts.mint.to_account_info(), to: ctx.accounts.buyer_coin.to_account_info(), authority: ctx.accounts.curve.to_account_info() },
                &[seeds],
            ),
            tokens,
            DECIMALS,
        )?;
        emit!(Traded { mint: mint_key, user: ctx.accounts.buyer.key(), is_buy: true, tokens, sol: q.sol, fee: q.fee, virtual_sol_reserves: m.virtual_sol_reserves, virtual_token_reserves: m.virtual_token_reserves });
        if done {
            emit!(Completed { mint: mint_key, sol_in_pool: m.real_sol_reserves, tokens_in_pool: m.real_token_reserves });
        }
        Ok(())
    }

    /// Sell `tokens` coins. `min_sol_output` is the least the seller agrees to receive, after the fee.
    pub fn sell(ctx: Context<Sell>, tokens: u64, min_sol_output: u64) -> Result<()> {
        let mut m = ctx.accounts.curve.math();
        let q = m.quote_sell(tokens, FEE_BPS).map_err(CasinoError::from)?;
        let out = q.sol - q.fee;
        require!(out >= min_sol_output, CasinoError::Slippage);
        let to_creator = q.sol * CREATOR_BPS / BPS;
        let to_platform = q.sol * PLATFORM_BPS / BPS;
        let kept = q.fee - to_creator - to_platform;
        m.apply_sell(&q, kept).map_err(CasinoError::from)?;

        token_interface::transfer_checked(
            CpiContext::new(
                ctx.accounts.token_program.to_account_info(),
                TransferChecked { from: ctx.accounts.seller_coin.to_account_info(), mint: ctx.accounts.mint.to_account_info(), to: ctx.accounts.vault.to_account_info(), authority: ctx.accounts.seller.to_account_info() },
            ),
            tokens,
            DECIMALS,
        )?;
        // the curve account belongs to this program, so its SOL is moved by changing the balances
        let curve_info = ctx.accounts.curve.to_account_info();
        **curve_info.try_borrow_mut_lamports()? -= out + to_platform;
        **ctx.accounts.seller.to_account_info().try_borrow_mut_lamports()? += out;
        **ctx.accounts.platform_wallet.to_account_info().try_borrow_mut_lamports()? += to_platform;

        let curve = &mut ctx.accounts.curve;
        curve.store(&m);
        curve.creator_fees = curve.creator_fees.checked_add(to_creator).ok_or(CasinoError::Overflow)?;
        emit!(Traded { mint: curve.mint, user: ctx.accounts.seller.key(), is_buy: false, tokens, sol: q.sol, fee: q.fee, virtual_sol_reserves: m.virtual_sol_reserves, virtual_token_reserves: m.virtual_token_reserves });
        Ok(())
    }

    /// Pay the creator's part of the fees collected so far to the wallet that holds the right to them.
    /// Anyone may call it; the SOL can only go to that wallet.
    pub fn collect_creator_fee(ctx: Context<CollectCreatorFee>) -> Result<()> {
        let amount = ctx.accounts.curve.creator_fees;
        require!(amount > 0, CasinoError::ZeroAmount);
        let curve_info = ctx.accounts.curve.to_account_info();
        **curve_info.try_borrow_mut_lamports()? -= amount;
        **ctx.accounts.fee_wallet.to_account_info().try_borrow_mut_lamports()? += amount;
        let curve = &mut ctx.accounts.curve;
        curve.creator_fees = 0;
        curve.creator_fees_paid = curve.creator_fees_paid.checked_add(amount).ok_or(CasinoError::Overflow)?;
        emit!(CreatorFeeCollected { mint: curve.mint, wallet: curve.fee_wallet, amount });
        Ok(())
    }

    /// Hand the right to the creator's part of the fee, with anything not yet collected, to another wallet.
    pub fn move_fee_right(ctx: Context<MoveFeeRight>, to: Pubkey) -> Result<()> {
        let curve = &mut ctx.accounts.curve;
        emit!(FeeRightMoved { mint: curve.mint, from: curve.fee_wallet, to });
        curve.fee_wallet = to;
        Ok(())
    }
}

// ------------------------------------------------------------------ state

#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub platform_wallet: Pubkey,
    pub coin_count: u64,
    pub bump: u8,
}

#[account]
#[derive(InitSpace)]
pub struct Curve {
    pub mint: Pubkey,
    /// Who launched the coin.
    pub creator: Pubkey,
    /// Who receives the creator's part of the fee now.
    pub fee_wallet: Pubkey,
    pub index: u64,
    pub virtual_token_reserves: u64,
    pub virtual_sol_reserves: u64,
    pub real_token_reserves: u64,
    pub real_sol_reserves: u64,
    pub complete: bool,
    /// The creator's part of the fees, waiting in this account to be collected.
    pub creator_fees: u64,
    /// The creator's part of the fees collected so far.
    pub creator_fees_paid: u64,
    pub bump: u8,
}

impl Curve {
    pub fn math(&self) -> Math {
        Math {
            virtual_token_reserves: self.virtual_token_reserves,
            virtual_sol_reserves: self.virtual_sol_reserves,
            real_token_reserves: self.real_token_reserves,
            real_sol_reserves: self.real_sol_reserves,
            complete: self.complete,
        }
    }

    pub fn store(&mut self, m: &Math) {
        self.virtual_token_reserves = m.virtual_token_reserves;
        self.virtual_sol_reserves = m.virtual_sol_reserves;
        self.real_token_reserves = m.real_token_reserves;
        self.real_sol_reserves = m.real_sol_reserves;
        self.complete = m.complete;
    }
}

// ------------------------------------------------------------------ accounts

#[derive(Accounts)]
pub struct Initialize<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(init, payer = admin, space = 8 + Config::INIT_SPACE, seeds = [CONFIG_SEED], bump)]
    pub config: Account<'info, Config>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct AdminOnly<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = admin)]
    pub config: Account<'info, Config>,
}

#[derive(Accounts)]
pub struct Create<'info> {
    #[account(mut)]
    pub creator: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    /// The new coin. Its address comes from the coin's number, so coins can be listed by counting. The
    /// mint keeps its own name, ticker and link (Token-2022 metadata, which the mint points to itself).
    #[account(init, payer = creator, seeds = [COIN_SEED, &config.coin_count.to_le_bytes()], bump,
        mint::decimals = DECIMALS, mint::authority = curve, mint::token_program = token_program,
        extensions::metadata_pointer::authority = curve, extensions::metadata_pointer::metadata_address = mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(init, payer = creator, space = 8 + Curve::INIT_SPACE, seeds = [CURVE_SEED, mint.key().as_ref()], bump)]
    pub curve: Box<Account<'info, Curve>>,
    #[account(init, payer = creator, associated_token::mint = mint, associated_token::authority = curve, associated_token::token_program = token_program)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    pub token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Buy<'info> {
    #[account(mut)]
    pub buyer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [CURVE_SEED, curve.mint.as_ref()], bump = curve.bump)]
    pub curve: Box<Account<'info, Curve>>,
    #[account(address = curve.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = curve, associated_token::token_program = token_program)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(init_if_needed, payer = buyer, associated_token::mint = mint, associated_token::authority = buyer, associated_token::token_program = token_program)]
    pub buyer_coin: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: the platform wallet named in the config; only this address is accepted. It receives SOL.
    #[account(mut, address = config.platform_wallet)]
    pub platform_wallet: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token2022>,
    pub associated_token_program: Program<'info, AssociatedToken>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct Sell<'info> {
    #[account(mut)]
    pub seller: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [CURVE_SEED, curve.mint.as_ref()], bump = curve.bump)]
    pub curve: Box<Account<'info, Curve>>,
    #[account(address = curve.mint)]
    pub mint: Box<InterfaceAccount<'info, Mint>>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = curve, associated_token::token_program = token_program)]
    pub vault: Box<InterfaceAccount<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = mint, associated_token::authority = seller, associated_token::token_program = token_program)]
    pub seller_coin: Box<InterfaceAccount<'info, TokenAccount>>,
    /// CHECK: the platform wallet named in the config; only this address is accepted. It receives SOL.
    #[account(mut, address = config.platform_wallet)]
    pub platform_wallet: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token2022>,
}

#[derive(Accounts)]
pub struct CollectCreatorFee<'info> {
    #[account(mut, seeds = [CURVE_SEED, curve.mint.as_ref()], bump = curve.bump)]
    pub curve: Box<Account<'info, Curve>>,
    /// CHECK: the wallet that holds the right to the creator's part of the fee; only this address is accepted.
    #[account(mut, address = curve.fee_wallet)]
    pub fee_wallet: UncheckedAccount<'info>,
}

#[derive(Accounts)]
pub struct MoveFeeRight<'info> {
    pub fee_wallet: Signer<'info>,
    #[account(mut, seeds = [CURVE_SEED, curve.mint.as_ref()], bump = curve.bump, has_one = fee_wallet)]
    pub curve: Box<Account<'info, Curve>>,
}

// ------------------------------------------------------------------ events and errors

#[event]
pub struct Created {
    pub creator: Pubkey,
    pub mint: Pubkey,
    pub curve: Pubkey,
    pub index: u64,
    pub name: String,
    pub symbol: String,
}

#[event]
pub struct Traded {
    pub mint: Pubkey,
    pub user: Pubkey,
    pub is_buy: bool,
    pub tokens: u64,
    pub sol: u64,
    pub fee: u64,
    pub virtual_sol_reserves: u64,
    pub virtual_token_reserves: u64,
}

#[event]
pub struct Completed {
    pub mint: Pubkey,
    pub sol_in_pool: u64,
    pub tokens_in_pool: u64,
}

#[event]
pub struct CreatorFeeCollected {
    pub mint: Pubkey,
    pub wallet: Pubkey,
    pub amount: u64,
}

#[event]
pub struct FeeRightMoved {
    pub mint: Pubkey,
    pub from: Pubkey,
    pub to: Pubkey,
}

#[error_code]
pub enum CasinoError {
    #[msg("Enter an amount greater than zero")]
    ZeroAmount,
    #[msg("The curve has no coins left at this size")]
    SoldOut,
    #[msg("The pool does not hold that much")]
    NotOutstanding,
    #[msg("Number too large")]
    Overflow,
    #[msg("The price moved past your limit")]
    Slippage,
    #[msg("The name needs 2 to 32 characters, the ticker 2 to 10, the link at most 200")]
    BadName,
}

impl From<MathError> for CasinoError {
    fn from(e: MathError) -> Self {
        match e {
            MathError::ZeroAmount => CasinoError::ZeroAmount,
            MathError::SoldOut => CasinoError::SoldOut,
            MathError::NotOutstanding => CasinoError::NotOutstanding,
            _ => CasinoError::Overflow,
        }
    }
}
