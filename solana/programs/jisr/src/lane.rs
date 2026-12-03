//! The fair lane: an optional way to trade a coin in batches instead of instantly (the same rules as the EVM
//! `BatchLane`). Orders are collected for `LANE_WINDOW_SECS`; then anyone settles the batch: buys and sells
//! are matched with each other first, only the difference is traded on the market, and every buyer in the
//! batch pays one price per coin and every seller receives one price per coin. Each order carries its own
//! limit; an order the batch price does not meet is left out and gets everything back.
//!
//! Where things are held while a batch is open and until each order is claimed:
//!   * buyers' deposits: in the coin's lane vault, a stablecoin account owned by the market, separate from
//!     the market's own vault (so `reinforce` never counts them);
//!   * sellers' coins: in the market's coin vault. They stay outstanding for the pricing until the batch
//!     settles; the market's arithmetic never reads that vault's balance.
//! Settlement only records the batch price. Each order then claims its own result (`lane_claim`), so a
//! batch never needs every trader's accounts in one transaction.
//! A full side takes a new order only if it is larger than the smallest one (buys by deposit, sells by
//! coins); the smallest is cancelled and what it deposited is credited to its owner's lane account.

use crate::*;
use jisr_math::{LaneOrder, LanePrice, LANE_MAX_ORDERS, LANE_MIN_COINS, LANE_WINDOW_SECS};

pub const LANE_SEED: &[u8] = b"lane";
pub const LANE_VAULT_SEED: &[u8] = b"lane_vault";
pub const LANE_ACCOUNT_SEED: &[u8] = b"lane_account";

#[zero_copy]
#[derive(Default)]
#[repr(C)]
pub struct LaneSlot {
    pub owner: Pubkey,
    pub coins: u64,
    /// A buy: the stablecoin deposited, the most it pays. A sell: the least stablecoin it accepts.
    pub limit: u64,
}

/// One batch. Kept as raw memory (zero-copy): it is too large to copy onto the program's stack.
/// The 128-bit price numbers are stored as two little-endian 64-bit halves.
#[account(zero_copy)]
#[repr(C)]
pub struct LaneBatch {
    pub market: Pubkey,
    pub id: u64,
    pub buys: [LaneSlot; LANE_MAX_ORDERS],
    pub sells: [LaneSlot; LANE_MAX_ORDERS],
    pub buy_num: [u64; 2],
    pub sell_num: [u64; 2],
    pub den: [u64; 2],
    /// One bit per order: filled by the batch, and already claimed.
    pub filled_buys: u32,
    pub filled_sells: u32,
    pub claimed_buys: u32,
    pub claimed_sells: u32,
    pub n_buys: u8,
    pub n_sells: u8,
    pub settled: u8,
    pub bump: u8,
    pub _pad: [u8; 4],
}

pub const LANE_BATCH_SPACE: usize = 8 + core::mem::size_of::<LaneBatch>();
const fn split(v: u128) -> [u64; 2] { [v as u64, (v >> 64) as u64] }
const fn join(v: [u64; 2]) -> u128 { v[0] as u128 | ((v[1] as u128) << 64) }

impl LaneBatch {
    pub fn price(&self) -> LanePrice {
        LanePrice { buy_num: join(self.buy_num), sell_num: join(self.sell_num), den: join(self.den), market_buy: 0, market_sell: 0 }
    }
}

/// What the lane owes one wallet on one coin outside a batch: orders cancelled by a larger one.
#[account]
#[derive(InitSpace)]
pub struct LaneAccount {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub stable_owed: u64,
    pub coins_owed: u64,
    pub bump: u8,
}

pub fn current_batch() -> Result<u64> {
    let now = Clock::get()?.unix_timestamp;
    Ok((now / LANE_WINDOW_SECS) as u64)
}

/// The batch account, created by this order or already there.
fn open_batch<'a, 'info>(a: &'a AccountLoader<'info, LaneBatch>) -> Result<core::cell::RefMut<'a, LaneBatch>> {
    match a.load_mut() {
        Ok(b) => Ok(b),
        Err(_) => a.load_init(),
    }
}

/// Put an order on a side; returns the order it pushed out (a smaller one), if the side was full.
fn place(side: &mut [LaneSlot; LANE_MAX_ORDERS], n: &mut u8, o: LaneSlot, buy: bool) -> Result<Option<LaneSlot>> {
    let size = |s: &LaneSlot| if buy { s.limit } else { s.coins };
    if (*n as usize) < LANE_MAX_ORDERS {
        side[*n as usize] = o;
        *n += 1;
        return Ok(None);
    }
    let mut small = 0;
    for i in 1..LANE_MAX_ORDERS {
        if size(&side[i]) <= size(&side[small]) {
            small = i;
        }
    }
    require!(size(&o) > size(&side[small]), JisrError::BatchFull);
    let out = side[small];
    side[small] = o;
    Ok(Some(out))
}

fn credit_displaced(acct: &mut LaneAccount, out: Option<LaneSlot>, buy: bool) -> Result<()> {
    if let Some(o) = out {
        require_keys_eq!(acct.owner, o.owner, JisrError::WrongLaneAccount);
        if buy {
            acct.stable_owed = acct.stable_owed.checked_add(o.limit).ok_or(JisrError::Overflow)?;
        } else {
            acct.coins_owed = acct.coins_owed.checked_add(o.coins).ok_or(JisrError::Overflow)?;
        }
    }
    Ok(())
}

fn init_lane_account(acct: &mut LaneAccount, market: Pubkey, owner: Pubkey, bump: u8) {
    if acct.market == Pubkey::default() {
        acct.market = market;
        acct.owner = owner;
        acct.bump = bump;
    }
}

pub fn order_buy(ctx: Context<LaneOrderBuy>, id: u64, coins: u64, max_stable: u64, displaced_owner: Pubkey) -> Result<()> {
    require!(id == current_batch()?, JisrError::BatchClosed);
    require!(coins >= LANE_MIN_COINS && coins <= MAX_WALLET, JisrError::BadOrder);
    require!(max_stable > 0, JisrError::ZeroAmount);
    require_keys_neq!(ctx.accounts.owner.key(), ctx.accounts.market.creator, JisrError::CreatorNotAllowed);
    let market_key = ctx.accounts.market.key();
    let acct = &mut ctx.accounts.displaced_account;
    init_lane_account(acct, market_key, displaced_owner, ctx.bumps.displaced_account);

    token::transfer(
        CpiContext::new(
            ctx.accounts.token_program.to_account_info(),
            Transfer { from: ctx.accounts.owner_stable.to_account_info(), to: ctx.accounts.lane_vault.to_account_info(), authority: ctx.accounts.owner.to_account_info() },
        ),
        max_stable,
    )?;
    let out = {
        let mut b = open_batch(&ctx.accounts.batch)?;
        if b.market == Pubkey::default() { b.market = market_key; b.id = id; b.bump = ctx.bumps.batch; }
        let b = &mut *b;
        place(&mut b.buys, &mut b.n_buys, LaneSlot { owner: ctx.accounts.owner.key(), coins, limit: max_stable }, true)?
    };
    credit_displaced(&mut ctx.accounts.displaced_account, out, true)?;
    emit!(LaneOrdered { market: market_key, id, owner: ctx.accounts.owner.key(), buy: true, coins, limit: max_stable });
    Ok(())
}

pub fn order_sell(ctx: Context<LaneOrderSell>, id: u64, coins: u64, min_stable: u64, displaced_owner: Pubkey) -> Result<()> {
    require!(id == current_batch()?, JisrError::BatchClosed);
    require!(coins >= LANE_MIN_COINS, JisrError::BadOrder);
    require_keys_neq!(ctx.accounts.owner.key(), ctx.accounts.market.creator, JisrError::CreatorNotAllowed);
    held_long_enough(&ctx.accounts.stamp)?;
    let market_key = ctx.accounts.market.key();
    let acct = &mut ctx.accounts.displaced_account;
    init_lane_account(acct, market_key, displaced_owner, ctx.bumps.displaced_account);

    move_coins(
        &ctx.accounts.coin_token_program,
        ctx.accounts.owner_coin.to_account_info(),
        ctx.accounts.coin_mint.to_account_info(),
        ctx.accounts.coin_vault.to_account_info(),
        ctx.accounts.owner.to_account_info(),
        &[ctx.accounts.hook_program.to_account_info(), ctx.accounts.extra_metas.to_account_info(), ctx.accounts.coin_vault.to_account_info(), ctx.accounts.market.to_account_info(), ctx.accounts.jisr_program.to_account_info(), ctx.accounts.stamp.to_account_info()],
        coins,
        &[],
    )?;
    let out = {
        let mut b = open_batch(&ctx.accounts.batch)?;
        if b.market == Pubkey::default() { b.market = market_key; b.id = id; b.bump = ctx.bumps.batch; }
        let b = &mut *b;
        place(&mut b.sells, &mut b.n_sells, LaneSlot { owner: ctx.accounts.owner.key(), coins, limit: min_stable }, false)?
    };
    credit_displaced(&mut ctx.accounts.displaced_account, out, false)?;
    emit!(LaneOrdered { market: market_key, id, owner: ctx.accounts.owner.key(), buy: false, coins, limit: min_stable });
    Ok(())
}

pub fn settle(ctx: Context<LaneSettle>, id: u64) -> Result<()> {
    let now = Clock::get()?.unix_timestamp;
    require!(now >= (id as i64 + 1) * LANE_WINDOW_SECS, JisrError::BatchOpen);
    let mut bref = ctx.accounts.batch.load_mut()?;
    let b = &mut *bref;
    require!(b.settled == 0, JisrError::AlreadySettled);
    b.settled = 1;

    let mut m = ctx.accounts.market.math();
    m.fees = ctx.accounts.config.fees_now()?;
    let (nb, ns) = (b.n_buys as usize, b.n_sells as usize);
    let mut buys = [LaneOrder::default(); LANE_MAX_ORDERS];
    let mut sells = [LaneOrder::default(); LANE_MAX_ORDERS];
    for i in 0..nb { buys[i] = LaneOrder { coins: b.buys[i].coins, limit: b.buys[i].limit }; }
    for i in 0..ns { sells[i] = LaneOrder { coins: b.sells[i].coins, limit: b.sells[i].limit }; }
    let mut bin = [true; LANE_MAX_ORDERS];
    let mut sin = [true; LANE_MAX_ORDERS];
    let price = m.lane_fill(&buys[..nb], &sells[..ns], &mut bin[..nb], &mut sin[..ns]).map_err(JisrError::from)?;
    let Some(p) = price else {
        emit!(LaneSettled { market: b.market, id, bought: 0, sold: 0, buy_num: 0, sell_num: 0, den: 1 });
        return Ok(());
    };

    // What buyers pay and sellers receive in total; the difference is the market's side and the fee.
    let (mut cash_in, mut cash_out, mut bought, mut sold) = (0u64, 0u64, 0u64, 0u64);
    for i in 0..nb {
        if bin[i] {
            b.filled_buys |= 1 << i;
            cash_in = cash_in.checked_add(p.cost(buys[i].coins).map_err(JisrError::from)?).ok_or(JisrError::Overflow)?;
            bought += buys[i].coins;
        }
    }
    for i in 0..ns {
        if sin[i] {
            b.filled_sells |= 1 << i;
            cash_out = cash_out.checked_add(p.proceeds(sells[i].coins).map_err(JisrError::from)?).ok_or(JisrError::Overflow)?;
            sold += sells[i].coins;
        }
    }
    b.buy_num = split(p.buy_num);
    b.sell_num = split(p.sell_num);
    b.den = split(p.den);
    drop(bref);

    let floor_before = m.floor_price;
    let (mut to_market, mut from_market) = (0u64, 0u64);
    if p.market_buy > 0 {
        let q = m.quote_buy(p.market_buy).map_err(JisrError::from)?;
        m.apply_buy(&q).map_err(JisrError::from)?;
        to_market = q.total;
    } else if p.market_sell > 0 {
        let q = m.quote_sell(p.market_sell).map_err(JisrError::from)?;
        m.apply_sell(&q).map_err(JisrError::from)?;
        from_market = q.net;
    }
    // The fee on the coins matched inside the batch (never negative: buyers' prices round up and sellers' down).
    let left = (cash_in as u128 + from_market as u128).checked_sub(to_market as u128 + cash_out as u128).ok_or(JisrError::Overflow)? as u64;
    let f = m.fees;
    let total_bps = f.total();
    let (to_creator, to_platform) = if total_bps > 0 {
        ((left as u128 * f.creator_bps as u128 / total_bps as u128) as u64, (left as u128 * f.platform_bps as u128 / total_bps as u128) as u64)
    } else {
        (0, 0)
    };
    m.creator_fees = m.creator_fees.checked_add(to_creator).ok_or(JisrError::Overflow)?;
    m.platform_fees = m.platform_fees.checked_add(to_platform).ok_or(JisrError::Overflow)?;
    let to_reserve = left - to_creator - to_platform;
    if to_reserve > 0 {
        m.reinforce(to_reserve).map_err(JisrError::from)?;
    }
    ctx.accounts.market.store(&m);

    // Move the money between the lane vault and the market's vault.
    let coin_mint = ctx.accounts.market.coin_mint;
    let bump = [ctx.accounts.market.bump];
    let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
    let into_market = to_market as u128 + left as u128;
    if into_market > from_market as u128 {
        lane_pay(&ctx.accounts.token_program, &ctx.accounts.lane_vault, &ctx.accounts.stable_vault, &ctx.accounts.market, (into_market - from_market as u128) as u64, seeds)?;
    } else if (from_market as u128) > into_market {
        lane_pay(&ctx.accounts.token_program, &ctx.accounts.stable_vault, &ctx.accounts.lane_vault, &ctx.accounts.market, (from_market as u128 - into_market) as u64, seeds)?;
    }

    emit!(LaneSettled { market: ctx.accounts.market.key(), id, bought, sold, buy_num: p.buy_num, sell_num: p.sell_num, den: p.den });
    if m.floor_price > floor_before {
        emit!(FloorRaised { market: ctx.accounts.market.key(), floor_price: m.floor_price });
    }
    Ok(())
}

fn lane_pay<'info>(token_program: &Program<'info, Token>, from: &Account<'info, TokenAccount>, to: &Account<'info, TokenAccount>, market: &Account<'info, Market>, amount: u64, seeds: &[&[u8]]) -> Result<()> {
    if amount == 0 {
        return Ok(());
    }
    token::transfer(
        CpiContext::new_with_signer(token_program.to_account_info(), Transfer { from: from.to_account_info(), to: to.to_account_info(), authority: market.to_account_info() }, &[seeds]),
        amount,
    )
}

/// Take one order's result: a filled buy gets its coins and the rest of its deposit; a buy left out gets its
/// whole deposit back; a filled sell gets its money; a sell left out gets its coins back.
pub fn claim(ctx: Context<LaneClaim>, _id: u64, buy: bool, index: u8) -> Result<()> {
    let i = index as usize;
    let mut bref = ctx.accounts.batch.load_mut()?;
    let b = &mut *bref;
    require!(b.settled == 1, JisrError::BatchOpen);
    let bit = 1u32 << i;
    let slot = if buy {
        require!(i < b.n_buys as usize, JisrError::BadOrder);
        require!(b.claimed_buys & bit == 0, JisrError::AlreadyClaimed);
        b.claimed_buys |= bit;
        b.buys[i]
    } else {
        require!(i < b.n_sells as usize, JisrError::BadOrder);
        require!(b.claimed_sells & bit == 0, JisrError::AlreadyClaimed);
        b.claimed_sells |= bit;
        b.sells[i]
    };
    require_keys_eq!(slot.owner, ctx.accounts.owner.key(), JisrError::NotYourOrder);
    let filled = if buy { b.filled_buys & bit != 0 } else { b.filled_sells & bit != 0 };
    let p = b.price();
    drop(bref);

    let (stable_back, coins_back) = match (buy, filled) {
        (true, true) => (slot.limit - p.cost(slot.coins).map_err(JisrError::from)?, slot.coins),
        (true, false) => (slot.limit, 0),
        (false, true) => (p.proceeds(slot.coins).map_err(JisrError::from)?, 0),
        (false, false) => (0, slot.coins),
    };
    pay_out(&mut ctx.accounts.pay, stable_back, coins_back)?;
    emit!(LaneClaimed { market: ctx.accounts.pay.market.key(), owner: ctx.accounts.owner.key(), stable: stable_back, coins: coins_back });
    Ok(())
}

/// Take what an order cancelled by a larger one left in the owner's lane account.
pub fn withdraw(ctx: Context<LaneWithdraw>) -> Result<()> {
    let a = &mut ctx.accounts.lane_account;
    let (s, c) = (a.stable_owed, a.coins_owed);
    require!(s > 0 || c > 0, JisrError::ZeroAmount);
    a.stable_owed = 0;
    a.coins_owed = 0;
    pay_out(&mut ctx.accounts.pay, s, c)?;
    emit!(LaneClaimed { market: ctx.accounts.pay.market.key(), owner: ctx.accounts.owner.key(), stable: s, coins: c });
    Ok(())
}

/// Pay a lane result to its owner: stablecoin from the lane vault, coins from the market's coin vault
/// (counted against the 2.5% wallet limit, and stamped like a buy so they wait 10 slots before moving on).
fn pay_out(a: &mut LanePay, stable: u64, coins: u64) -> Result<()> {
    let coin_mint = a.market.coin_mint;
    let bump = [a.market.bump];
    let seeds: &[&[u8]] = &[MARKET_SEED, coin_mint.as_ref(), &bump];
    lane_pay(&a.token_program, &a.lane_vault, &a.owner_stable, &a.market, stable, seeds)?;
    if coins > 0 {
        let held_after = a.owner_coin.amount.checked_add(coins).ok_or(JisrError::Overflow)?;
        require!(held_after <= MAX_WALLET, JisrError::WalletLimit);
        a.stamp.slot = Clock::get()?.slot;
        move_coins(
            &a.coin_token_program,
            a.coin_vault.to_account_info(),
            a.coin_mint.to_account_info(),
            a.owner_coin.to_account_info(),
            a.market.to_account_info(),
            &[a.hook_program.to_account_info(), a.extra_metas.to_account_info(), a.coin_vault.to_account_info(), a.market.to_account_info(), a.jisr_program.to_account_info(), a.vault_stamp.to_account_info()],
            coins,
            &[seeds],
        )?;
    }
    Ok(())
}

// ------------------------------------------------------------------ accounts

#[derive(Accounts)]
#[instruction(id: u64, coins: u64, max_stable: u64, displaced_owner: Pubkey)]
pub struct LaneOrderBuy<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(init_if_needed, payer = owner, space = LANE_BATCH_SPACE, seeds = [LANE_SEED, market.key().as_ref(), &id.to_le_bytes()], bump)]
    pub batch: AccountLoader<'info, LaneBatch>,
    #[account(init_if_needed, payer = owner, space = 8 + LaneAccount::INIT_SPACE, seeds = [LANE_ACCOUNT_SEED, market.key().as_ref(), displaced_owner.as_ref()], bump)]
    pub displaced_account: Box<Account<'info, LaneAccount>>,
    #[account(init_if_needed, payer = owner, seeds = [LANE_VAULT_SEED, market.key().as_ref()], bump, token::mint = stable_mint, token::authority = market)]
    pub lane_vault: Box<Account<'info, TokenAccount>>,
    #[account(address = config.stable_mint)]
    pub stable_mint: Box<Account<'info, Mint>>,
    #[account(mut, token::mint = config.stable_mint, token::authority = owner)]
    pub owner_stable: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
    pub rent: Sysvar<'info, Rent>,
}

#[derive(Accounts)]
#[instruction(id: u64, coins: u64, min_stable: u64, displaced_owner: Pubkey)]
pub struct LaneOrderSell<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(init_if_needed, payer = owner, space = LANE_BATCH_SPACE, seeds = [LANE_SEED, market.key().as_ref(), &id.to_le_bytes()], bump)]
    pub batch: AccountLoader<'info, LaneBatch>,
    #[account(init_if_needed, payer = owner, space = 8 + LaneAccount::INIT_SPACE, seeds = [LANE_ACCOUNT_SEED, market.key().as_ref(), displaced_owner.as_ref()], bump)]
    pub displaced_account: Box<Account<'info, LaneAccount>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(mut, token::mint = market.coin_mint, token::authority = owner, token::token_program = coin_token_program)]
    pub owner_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(address = market.coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check.
    #[account(seeds = [EXTRA_METAS_SEED, market.coin_mint.as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
    /// CHECK: the seller's stamp (when it last bought this coin); it may not exist.
    #[account(seeds = [STAMP_SEED, market.coin_mint.as_ref(), owner.key().as_ref()], bump)]
    pub stamp: UncheckedAccount<'info>,
    /// CHECK: this program, named by the transfer check as the owner of the stamps.
    #[account(address = crate::ID)]
    pub jisr_program: UncheckedAccount<'info>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(id: u64)]
pub struct LaneSettle<'info> {
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(mut, seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [LANE_SEED, market.key().as_ref(), &id.to_le_bytes()], bump)]
    pub batch: AccountLoader<'info, LaneBatch>,
    #[account(mut, seeds = [LANE_VAULT_SEED, market.key().as_ref()], bump, token::mint = config.stable_mint, token::authority = market)]
    pub lane_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = config.stable_mint, associated_token::authority = market)]
    pub stable_vault: Box<Account<'info, TokenAccount>>,
    pub token_program: Program<'info, Token>,
}

/// The accounts a lane payout needs; shared by `lane_claim` and `lane_withdraw`.
#[derive(Accounts)]
pub struct LanePay<'info> {
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump)]
    pub config: Box<Account<'info, Config>>,
    #[account(seeds = [MARKET_SEED, market.coin_mint.as_ref()], bump = market.bump)]
    pub market: Box<Account<'info, Market>>,
    #[account(mut, seeds = [LANE_VAULT_SEED, market.key().as_ref()], bump, token::mint = config.stable_mint, token::authority = market)]
    pub lane_vault: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = config.stable_mint, token::authority = payer)]
    pub owner_stable: Box<Account<'info, TokenAccount>>,
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = market, associated_token::token_program = coin_token_program)]
    pub coin_vault: Box<InterfaceAccount<'info, CoinAccount>>,
    /// The owner's one canonical account for this coin, so the 2.5% limit is counted per wallet.
    #[account(mut, associated_token::mint = market.coin_mint, associated_token::authority = payer, associated_token::token_program = coin_token_program)]
    pub owner_coin: Box<InterfaceAccount<'info, CoinAccount>>,
    #[account(init_if_needed, payer = payer, space = 8 + Stamp::INIT_SPACE, seeds = [STAMP_SEED, market.coin_mint.as_ref(), payer.key().as_ref()], bump)]
    pub stamp: Box<Account<'info, Stamp>>,
    /// CHECK: the market's own stamp address, which never exists; the transfer check names it for coins leaving the vault.
    #[account(seeds = [STAMP_SEED, market.coin_mint.as_ref(), market.key().as_ref()], bump)]
    pub vault_stamp: UncheckedAccount<'info>,
    pub coin_token_program: Program<'info, Token2022>,
    #[account(address = market.coin_mint)]
    pub coin_mint: Box<InterfaceAccount<'info, CoinMint>>,
    /// CHECK: the transfer-check program; only this address is accepted.
    #[account(address = jisr_hook::ID)]
    pub hook_program: UncheckedAccount<'info>,
    /// CHECK: the coin's list of extra accounts for the transfer check.
    #[account(seeds = [EXTRA_METAS_SEED, market.coin_mint.as_ref()], bump, seeds::program = jisr_hook::ID)]
    pub extra_metas: UncheckedAccount<'info>,
    /// CHECK: this program, named by the transfer check as the owner of the stamps.
    #[account(address = crate::ID)]
    pub jisr_program: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
#[instruction(id: u64)]
pub struct LaneClaim<'info> {
    /// The order's owner; the same wallet as `pay.payer`.
    #[account(address = pay.payer.key())]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [LANE_SEED, pay.market.key().as_ref(), &id.to_le_bytes()], bump)]
    pub batch: AccountLoader<'info, LaneBatch>,
    pub pay: LanePay<'info>,
}

#[derive(Accounts)]
pub struct LaneWithdraw<'info> {
    #[account(address = pay.payer.key())]
    pub owner: Signer<'info>,
    #[account(mut, seeds = [LANE_ACCOUNT_SEED, pay.market.key().as_ref(), owner.key().as_ref()], bump = lane_account.bump, has_one = owner @ JisrError::NotYourOrder)]
    pub lane_account: Box<Account<'info, LaneAccount>>,
    pub pay: LanePay<'info>,
}

// ------------------------------------------------------------------ events

#[event]
pub struct LaneOrdered {
    pub market: Pubkey,
    pub id: u64,
    pub owner: Pubkey,
    pub buy: bool,
    pub coins: u64,
    pub limit: u64,
}

#[event]
pub struct LaneSettled {
    pub market: Pubkey,
    pub id: u64,
    pub bought: u64,
    pub sold: u64,
    pub buy_num: u128,
    pub sell_num: u128,
    pub den: u128,
}

#[event]
pub struct LaneClaimed {
    pub market: Pubkey,
    pub owner: Pubkey,
    pub stable: u64,
    pub coins: u64,
}
