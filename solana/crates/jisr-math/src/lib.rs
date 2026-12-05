//! Pricing, fees and reserve accounting for one launchpad coin.
//!
//! This is the same model as `CoinMarket.sol`, in integer math with no dependencies, so it can be
//! tested exhaustively off-chain and used unchanged inside the Solana program.
//!
//! Price is one line over "coins outstanding" (coins held outside the market):
//!   * the first 800M coins cost the floor price each (the fixed-price sale);
//!   * the last 200M cost the floor price plus a premium that grows as they sell out.
//! Every coin that leaves the market puts one floor price into the floor reserve, so the reserve can
//! always buy back every outstanding coin at the floor price. After the sale has sold out, the fee that
//! stays in the reserve lifts the floor price. The floor price never goes down.
//!
//! All rounding favours the reserve.
#![cfg_attr(not(test), no_std)]

pub mod casino;

/// Base units in one coin (6 decimals).
pub const COIN: u64 = 1_000_000;
pub const COIN_DECIMALS: u8 = 6;
pub const TOTAL_SUPPLY: u64 = 1_000_000_000 * COIN;
/// Sold at the floor price.
pub const SALE_SUPPLY: u64 = 800_000_000 * COIN;
/// Sold above the floor price.
pub const CURVE_SUPPLY: u64 = 200_000_000 * COIN;
/// The curve stops here (about 1.1 million times the sale price).
pub const CURVE_MAX: u64 = 197_000_000 * COIN;
/// The curve has two phases (plan 3). Phase one: the first 100M curve coins rise fast, to about 1,009 times
/// the sale price. Phase two: the last 100M coins trade like a constant-product pool about 100M coins times
/// that price deep, so the price moves slowly. The same formula as the EVM CoinMarket.
pub const CURVE_VERSION: u8 = 3;
pub const PHASE_ONE: u64 = 100_000_000 * COIN;
const PHASE_ONE_VIRTUAL: u64 = 103_250_000 * COIN;
const PHASE_ONE_GAP: u64 = PHASE_ONE_VIRTUAL - PHASE_ONE;
const PHASE_TWO: u64 = CURVE_SUPPLY - PHASE_ONE;
/// One wallet may hold 2.5% of supply.
pub const MAX_WALLET: u64 = 25_000_000 * COIN;

pub const BPS: u64 = 10_000;
/// 1.25% of every trade, the same as pump.fun.
pub const FEE_BPS: u64 = 125;
/// 0.30% to the creator.
pub const CREATOR_BPS: u64 = 30;
/// 0.50% to the launchpad. The remaining 0.45% stays in the floor reserve.
pub const PLATFORM_BPS: u64 = 50;
/// The highest the total fee can ever be set to: 2%.
pub const MAX_FEE_BPS: u64 = 200;

/// The fee in force: the creator's, the launchpad's and the floor reserve's parts, in basis points.
/// Set by the admin within MAX_FEE_BPS; 1.25% (30 / 50 / 45) at launch.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Fees {
    pub creator_bps: u64,
    pub platform_bps: u64,
    pub reserve_bps: u64,
}
impl Default for Fees {
    fn default() -> Self {
        Fees { creator_bps: CREATOR_BPS, platform_bps: PLATFORM_BPS, reserve_bps: FEE_BPS - CREATOR_BPS - PLATFORM_BPS }
    }
}
impl Fees {
    pub fn total(&self) -> u64 {
        self.creator_bps + self.platform_bps + self.reserve_bps
    }
}

/// Prices are stablecoin base units per coin base unit, scaled by 1e18.
pub const PRICE_SCALE: u128 = 1_000_000_000_000_000_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum MathError {
    ZeroAmount,
    /// The curve above the floor has no coins left.
    SoldOut,
    /// More coins offered for sale than are outstanding.
    NotOutstanding,
    Overflow,
    /// Protection must be 0%, 30%, 50% or 70%.
    BadProtection,
    /// A re-inject costs more than the money set aside.
    NotEnoughProtected,
}

/// What a holder gets back from `kept` set aside in their name on selling `coins_in` of the `held`
/// coins they hold: the same share. Selling everything returns all of it.
pub fn protection_return(kept: u64, coins_in: u64, held: u64) -> Result<u64, MathError> {
    if kept == 0 || held == 0 {
        return Ok(0);
    }
    if coins_in >= held {
        return Ok(kept);
    }
    to_u64(mul_div(kept as u128, coins_in as u128, held as u128, false)?)
}

/// The sale price, $0.0001 a coin, for a stablecoin with `stable_decimals` decimals.
pub fn sale_price(stable_decimals: u8) -> Option<u128> {
    let unit = 10u128.checked_pow(stable_decimals as u32)?;
    Some(unit.checked_mul(PRICE_SCALE)? / (10_000 * COIN as u128))
}

fn mul_div(a: u128, b: u128, d: u128, round_up: bool) -> Result<u128, MathError> {
    if d == 0 {
        return Err(MathError::Overflow);
    }
    let p = a.checked_mul(b).ok_or(MathError::Overflow)?;
    let q = p / d;
    if round_up && p % d != 0 {
        q.checked_add(1).ok_or(MathError::Overflow)
    } else {
        Ok(q)
    }
}

fn to_u64(v: u128) -> Result<u64, MathError> {
    u64::try_from(v).map_err(|_| MathError::Overflow)
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct Market {
    /// Floor price at launch; fixed for the whole sale.
    pub sale_price: u128,
    /// Current floor price; never decreases.
    pub floor_price: u128,
    /// Coins outstanding from the floor zone, 0..=SALE_SUPPLY.
    pub floor_out: u64,
    /// Coins outstanding from the curve, 0..=CURVE_MAX.
    pub curve_out: u64,
    /// Backs every outstanding coin at the floor price.
    pub floor_reserve: u64,
    /// Backs the premium paid on curve coins.
    pub premium_reserve: u64,
    /// Owed to the creator.
    pub creator_fees: u64,
    /// Owed to the platform wallet.
    pub platform_fees: u64,
    /// The sale has sold out at least once.
    pub graduated: bool,
    /// Money set aside by buyers who chose protection (draft proposal). Held in the vault in their
    /// names; part of neither reserve and never used to price or back a coin.
    pub protected_total: u64,
    /// The fee in force for this trade (not stored on the market; taken from the program's settings).
    pub fees: Fees,
}

/// Protection levels a buyer may choose, in basis points: none, 30%, 50% or 70%.
/// The creator's wallet may hold at most 5% of supply, protected buys included (launch rule).
pub const CREATOR_MAX: u64 = 50_000_000 * COIN;
/// The creator cannot sell or move coins for the first 30 days after launch (launch rule).
pub const CREATOR_LOCK_SECS: i64 = 30 * 86_400;
/// From then on 3% of the coins the creator bought unlock with each full day (launch rule).
pub const CREATOR_DAILY_BPS: u64 = 300;
/// The day everything is unlocked: day 30 + 34 days (33 days reach 99%, the 34th the rest). From then on
/// there is no limit, and the creator may also move coins to another wallet.
pub const CREATOR_VEST_SECS: i64 = CREATOR_LOCK_SECS + 34 * 86_400;
/// A wallet that bought a coin can sell it or send it to another wallet only this many slots later (about 4 seconds,
/// longer than one leader's run of 4 slots), so a sandwich cannot be closed in the buy's slot or in the next ones.
pub const HOLD_SLOTS: u64 = 10;
pub const STAMP_SEED: &[u8] = b"stamp";

/// How many of the coins the creator bought may have been sold `elapsed` seconds after launch.
/// None in the first 30 days, then 3% more with each full day (3% on day 31, 99% on day 63), and no limit
/// from day 64 on.
pub fn creator_unlocked(bought: u64, elapsed: i64) -> u64 {
    if elapsed < CREATOR_LOCK_SECS {
        return 0;
    }
    if elapsed >= CREATOR_VEST_SECS {
        return u64::MAX;
    }
    let days = ((elapsed - CREATOR_LOCK_SECS) / 86_400) as u64;
    let bps = days.saturating_mul(CREATOR_DAILY_BPS).min(BPS);
    ((bought as u128 * bps as u128) / BPS as u128) as u64
}

/// Whether the creator, having sold `sold` already, may now sell `coins_in` more.
pub fn creator_may_sell(bought: u64, sold: u64, coins_in: u64, elapsed: i64) -> bool {
    match sold.checked_add(coins_in) {
        Some(total) => total <= creator_unlocked(bought, elapsed),
        None => false,
    }
}

pub const PROTECT_LEVELS: [u64; 4] = [0, 3_000, 5_000, 7_000];

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct BuyQuote {
    pub from_floor: u64,
    pub from_curve: u64,
    pub floor_part: u64,
    pub premium_part: u64,
    /// What the buyer pays, fees included.
    pub total: u64,
    pub creator_fee: u64,
    pub platform_fee: u64,
    pub community_fee: u64,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct SellQuote {
    pub from_curve: u64,
    pub from_floor: u64,
    pub floor_part: u64,
    pub premium_part: u64,
    pub gross: u64,
    pub creator_fee: u64,
    pub platform_fee: u64,
    pub community_fee: u64,
    /// What the seller receives.
    pub net: u64,
}

impl Market {
    pub fn new(sale_price: u128) -> Self {
        Market { sale_price, floor_price: sale_price, ..Default::default() }
    }

    /// Coins held outside the market.
    pub fn outstanding(&self) -> u64 {
        self.floor_out + self.curve_out
    }

    /// Everything the market's stablecoin account must hold.
    pub fn accounted(&self) -> Result<u64, MathError> {
        let sum = self.floor_reserve as u128 + self.premium_reserve as u128 + self.creator_fees as u128 + self.platform_fees as u128 + self.protected_total as u128;
        to_u64(sum)
    }

    /// Stablecoin needed to buy back every outstanding coin at the floor price.
    pub fn floor_liability(&self) -> Result<u64, MathError> {
        self.floor_value(self.outstanding(), true)
    }

    /// Price of the next coin, before fees.
    pub fn current_price(&self) -> Result<u128, MathError> {
        if self.curve_out == 0 {
            return Ok(self.floor_price);
        }
        let (v, g) = (PHASE_ONE_VIRTUAL as u128, PHASE_ONE_GAP as u128);
        let scaled = if self.curve_out <= PHASE_ONE {
            let left = (PHASE_ONE_VIRTUAL - self.curve_out) as u128;
            mul_div(mul_div(self.sale_price, v, left, false)?, v, left, false)?
        } else {
            let left = (CURVE_SUPPLY - self.curve_out) as u128;
            let start = mul_div(mul_div(self.sale_price, v, g, false)?, v, g, false)?;
            mul_div(mul_div(start, PHASE_TWO as u128, left, false)?, PHASE_TWO as u128, left, false)?
        };
        self.floor_price.checked_add(scaled - self.sale_price).ok_or(MathError::Overflow)
    }

    fn floor_value(&self, coins: u64, round_up: bool) -> Result<u64, MathError> {
        to_u64(mul_div(coins as u128, self.floor_price, PRICE_SCALE, round_up)?)
    }

    /// Total premium held when `s` curve coins are outstanding (the money paid above the sale price).
    /// Phase one: sale_price * s^2 / (V - s). Phase two, with t = s - PHASE_ONE coins out of the pool:
    /// premium(PHASE_ONE) + start * PHASE_TWO * t / (PHASE_TWO - t) - sale_price * t, start being the
    /// price where phase one ends. Same rounding as the EVM CoinMarket.
    fn premium(&self, s: u64, round_up: bool) -> Result<u64, MathError> {
        if s == 0 {
            return Ok(0);
        }
        let (v, g) = (PHASE_ONE_VIRTUAL as u128, PHASE_ONE_GAP as u128);
        if s <= PHASE_ONE {
            let inner = mul_div(s as u128, s as u128, (PHASE_ONE_VIRTUAL - s) as u128, round_up)?;
            return to_u64(mul_div(inner, self.sale_price, PRICE_SCALE, round_up)?);
        }
        let t = (s - PHASE_ONE) as u128;
        let first = mul_div(mul_div(PHASE_ONE as u128, PHASE_ONE as u128, g, round_up)?, self.sale_price, PRICE_SCALE, round_up)?;
        let pool = mul_div(mul_div(mul_div(t, PHASE_TWO as u128, PHASE_TWO as u128 - t, round_up)?, v, g, round_up)?, v, g, round_up)?;
        let up = mul_div(pool, self.sale_price, PRICE_SCALE, round_up)?;
        let down = mul_div(t, self.sale_price, PRICE_SCALE, !round_up)?;
        to_u64(first.checked_add(up).ok_or(MathError::Overflow)? - down)
    }

    /// A buy of `coins_out` with `bps` of the money set aside in the buyer's name. Returns the quote,
    /// with the total and fees taken on the whole amount paid, and the amount set aside. A buy that
    /// takes nothing from the curve has nothing above the floor to protect and sets nothing aside.
    pub fn quote_buy_protected(&self, coins_out: u64, bps: u64) -> Result<(BuyQuote, u64), MathError> {
        if !PROTECT_LEVELS.contains(&bps) {
            return Err(MathError::BadProtection);
        }
        let mut q = self.quote_buy(coins_out)?;
        if bps == 0 || q.from_curve == 0 {
            return Ok((q, 0));
        }
        let base = q.floor_part as u128 + q.premium_part as u128;
        let kept = mul_div(base, bps as u128, (BPS - bps) as u128, false)?;
        let total = to_u64(mul_div(base + kept, BPS as u128, (BPS - self.fees.total()) as u128, true)?)?;
        let kept = to_u64(kept)?;
        q.total = total;
        q.creator_fee = to_u64(total as u128 * self.fees.creator_bps as u128 / BPS as u128)?;
        q.platform_fee = to_u64(total as u128 * self.fees.platform_bps as u128 / BPS as u128)?;
        q.community_fee = total - to_u64(base)? - kept - q.creator_fee - q.platform_fee;
        Ok((q, kept))
    }

    /// Record a protected buy: the trade itself, plus the money set aside.
    pub fn apply_buy_protected(&mut self, q: &BuyQuote, kept: u64) -> Result<bool, MathError> {
        let mut next = *self;
        next.protected_total = next.protected_total.checked_add(kept).ok_or(MathError::Overflow)?;
        let r = next.apply_buy_inner(q)?;
        next.accounted()?; // everything the vault holds must fit in one u64 (R-18)
        *self = next;
        Ok(r)
    }

    /// Re-inject: a buy paid with money that is already set aside in the vault. The set-aside total goes
    /// down by what the buy costs, fee included, and the trade is recorded like any other buy. No money
    /// enters or leaves the vault, so everything it holds stays accounted for.
    pub fn apply_reinject(&mut self, q: &BuyQuote) -> Result<bool, MathError> {
        let mut next = *self;
        next.protected_total = next.protected_total.checked_sub(q.total).ok_or(MathError::NotEnoughProtected)?;
        let r = next.apply_buy_inner(q)?;
        next.accounted()?;
        *self = next;
        Ok(r)
    }

    /// Hand back set-aside money that leaves the vault.
    pub fn release_protection(&mut self, amount: u64) -> Result<(), MathError> {
        self.protected_total = self.protected_total.checked_sub(amount).ok_or(MathError::Overflow)?;
        Ok(())
    }

    pub fn quote_buy(&self, coins_out: u64) -> Result<BuyQuote, MathError> {
        if coins_out == 0 {
            return Err(MathError::ZeroAmount);
        }
        let from_floor = coins_out.min(SALE_SUPPLY - self.floor_out);
        let from_curve = coins_out - from_floor;
        let new_curve = self.curve_out.checked_add(from_curve).ok_or(MathError::Overflow)?;
        if new_curve > CURVE_MAX {
            return Err(MathError::SoldOut);
        }
        // Every coin, sale or curve, pays one floor price into the floor reserve. Rounded up.
        let floor_part = self.floor_value(coins_out, true)?;
        let premium_part = if from_curve > 0 { self.premium(new_curve, true)? - self.premium(self.curve_out, false)? } else { 0 };
        let base = floor_part as u128 + premium_part as u128;
        let total = to_u64(mul_div(base, BPS as u128, (BPS - self.fees.total()) as u128, true)?)?;
        let creator_fee = to_u64(total as u128 * self.fees.creator_bps as u128 / BPS as u128)?;
        let platform_fee = to_u64(total as u128 * self.fees.platform_bps as u128 / BPS as u128)?;
        let community_fee = total - to_u64(base)? - creator_fee - platform_fee;
        Ok(BuyQuote { from_floor, from_curve, floor_part, premium_part, total, creator_fee, platform_fee, community_fee })
    }

    pub fn quote_sell(&self, coins_in: u64) -> Result<SellQuote, MathError> {
        if coins_in == 0 {
            return Err(MathError::ZeroAmount);
        }
        let from_curve = coins_in.min(self.curve_out);
        let from_floor = coins_in - from_curve;
        if from_floor > self.floor_out {
            return Err(MathError::NotOutstanding);
        }
        // Rounded down, so rounding always favours the reserve.
        let floor_part = self.floor_value(coins_in, false)?;
        let mut premium_part = 0;
        if from_curve > 0 {
            let high = self.premium(self.curve_out, false)?;
            let low = self.premium(self.curve_out - from_curve, true)?;
            premium_part = high.saturating_sub(low).min(self.premium_reserve);
        }
        let gross = floor_part.checked_add(premium_part).ok_or(MathError::Overflow)?;
        let creator_fee = to_u64(gross as u128 * self.fees.creator_bps as u128 / BPS as u128)?;
        let platform_fee = to_u64(gross as u128 * self.fees.platform_bps as u128 / BPS as u128)?;
        let community_fee = to_u64(gross as u128 * self.fees.reserve_bps as u128 / BPS as u128)?;
        let net = gross - creator_fee - platform_fee - community_fee;
        Ok(SellQuote { from_curve, from_floor, floor_part, premium_part, gross, creator_fee, platform_fee, community_fee, net })
    }

    /// Record a buy. Returns true if this buy sold out the sale (graduation).
    pub fn apply_buy(&mut self, q: &BuyQuote) -> Result<bool, MathError> {
        let mut next = *self;
        let r = next.apply_buy_inner(q)?;
        next.accounted()?; // everything the vault holds must fit in one u64 (R-18)
        *self = next;
        Ok(r)
    }

    fn apply_buy_inner(&mut self, q: &BuyQuote) -> Result<bool, MathError> {
        let add = |a: u64, b: u64| a.checked_add(b).ok_or(MathError::Overflow);
        self.floor_out = add(self.floor_out, q.from_floor)?;
        self.curve_out = add(self.curve_out, q.from_curve)?;
        self.floor_reserve = add(add(self.floor_reserve, q.floor_part)?, q.community_fee)?;
        self.premium_reserve = add(self.premium_reserve, q.premium_part)?;
        self.creator_fees = add(self.creator_fees, q.creator_fee)?;
        self.platform_fees = add(self.platform_fees, q.platform_fee)?;
        let mut graduated_now = false;
        if !self.graduated && self.floor_out == SALE_SUPPLY {
            self.graduated = true;
            graduated_now = true;
        }
        self.raise_floor()?;
        Ok(graduated_now)
    }

    /// Record a sell.
    pub fn apply_sell(&mut self, q: &SellQuote) -> Result<(), MathError> {
        let mut next = *self;
        next.apply_sell_inner(q)?;
        *self = next;
        Ok(())
    }

    fn apply_sell_inner(&mut self, q: &SellQuote) -> Result<(), MathError> {
        let sub = |a: u64, b: u64| a.checked_sub(b).ok_or(MathError::Overflow);
        let add = |a: u64, b: u64| a.checked_add(b).ok_or(MathError::Overflow);
        self.curve_out = sub(self.curve_out, q.from_curve)?;
        self.floor_out = sub(self.floor_out, q.from_floor)?;
        self.floor_reserve = add(sub(self.floor_reserve, q.floor_part)?, q.community_fee)?;
        self.premium_reserve = sub(self.premium_reserve, q.premium_part)?;
        self.creator_fees = add(self.creator_fees, q.creator_fee)?;
        self.platform_fees = add(self.platform_fees, q.platform_fee)?;
        self.raise_floor()
    }

    /// Add stablecoins that reached the market outside a trade to the floor reserve.
    pub fn reinforce(&mut self, amount: u64) -> Result<(), MathError> {
        let mut next = *self;
        next.floor_reserve = next.floor_reserve.checked_add(amount).ok_or(MathError::Overflow)?;
        next.raise_floor()?;
        next.accounted()?;
        *self = next;
        Ok(())
    }

    /// Raise the floor price to what the floor reserve can pay for every outstanding coin.
    /// While coins have been sold back (fewer than SALE_SUPPLY outstanding) the reserve is spread over
    /// the full SALE_SUPPLY, so a nearly empty market cannot produce a runaway floor.
    fn raise_floor(&mut self) -> Result<(), MathError> {
        if !self.graduated {
            return Ok(());
        }
        let coins = self.outstanding().max(SALE_SUPPLY);
        let price = mul_div(self.floor_reserve as u128, PRICE_SCALE, coins as u128, false)?;
        if price > self.floor_price {
            self.floor_price = price;
        }
        Ok(())
    }
}

// ---------------------------------------------------------------------------------------------- fair lane

/// The fair lane: orders collected for a while, buys and sells matched with each other first, only the
/// difference traded on the market, one price per side for the whole batch (the same rules as the EVM
/// `BatchLane`). These functions only do the arithmetic; the program moves the money and the coins.
pub const LANE_WINDOW_SECS: i64 = 120;
pub const LANE_MAX_ORDERS: usize = 25;
pub const LANE_MIN_COINS: u64 = 1_000 * COIN;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct LaneOrder {
    pub coins: u64,
    /// A buy: the most stablecoin to pay (deposited). A sell: the least stablecoin to receive.
    pub limit: u64,
}

/// One batch's prices. A buyer pays `coins * buy_num / den` rounded up; a seller receives
/// `coins * sell_num / den` rounded down.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub struct LanePrice {
    pub buy_num: u128,
    pub sell_num: u128,
    pub den: u128,
    /// Coins bought from the market (more buys) or sold to it (more sells); at most one is not zero.
    pub market_buy: u64,
    pub market_sell: u64,
}

impl LanePrice {
    pub fn cost(&self, coins: u64) -> Result<u64, MathError> {
        to_u64(mul_div(coins as u128, self.buy_num, self.den, true)?)
    }
    pub fn proceeds(&self, coins: u64) -> Result<u64, MathError> {
        to_u64(mul_div(coins as u128, self.sell_num, self.den, false)?)
    }
}

impl Market {
    /// The prices for a batch that buys `bought` and sells `sold` coins in total.
    /// More buys: buyers pay the market's all-in price for the difference; sellers get its price before
    /// fees, less the fee. More sells: the mirror image. Equal: the current price, with the fee each way.
    pub fn lane_price(&self, bought: u64, sold: u64) -> Result<LanePrice, MathError> {
        let fee = self.fees.total();
        if fee >= BPS {
            return Err(MathError::Overflow);
        }
        if bought > sold {
            let n = bought - sold;
            let q = self.quote_buy(n)?;
            let base = q.floor_part as u128 + q.premium_part as u128;
            Ok(LanePrice { buy_num: q.total as u128, sell_num: mul_div(base, (BPS - fee) as u128, BPS as u128, false)?, den: n as u128, market_buy: n, market_sell: 0 })
        } else if sold > bought {
            let n = sold - bought;
            let q = self.quote_sell(n)?;
            if q.net == 0 {
                return Err(MathError::ZeroAmount);
            }
            Ok(LanePrice { buy_num: mul_div(q.gross as u128, BPS as u128, (BPS - fee) as u128, true)?, sell_num: q.net as u128, den: n as u128, market_buy: 0, market_sell: n })
        } else {
            let price = self.current_price()?;
            Ok(LanePrice {
                buy_num: mul_div(price, BPS as u128, (BPS - fee) as u128, true)?,
                sell_num: mul_div(price, (BPS - fee) as u128, BPS as u128, false)?,
                den: PRICE_SCALE,
                market_buy: 0,
                market_sell: 0,
            })
        }
    }

    /// Decide which orders a batch fills: leave out every order its price does not meet, and repeat until
    /// every order left is met (an order the market cannot take, such as one past the end of the curve,
    /// leaves out the last order on the larger side). `buys_in` and `sells_in` come in all true and come
    /// out marking the orders filled. Returns the batch price, or None when nothing is filled.
    pub fn lane_fill(&self, buys: &[LaneOrder], sells: &[LaneOrder], buys_in: &mut [bool], sells_in: &mut [bool]) -> Result<Option<LanePrice>, MathError> {
        for _ in 0..=(buys.len() + sells.len()) {
            let mut bought: u64 = 0;
            let mut sold: u64 = 0;
            for (o, &k) in buys.iter().zip(buys_in.iter()) {
                if k { bought = bought.checked_add(o.coins).ok_or(MathError::Overflow)?; }
            }
            for (o, &k) in sells.iter().zip(sells_in.iter()) {
                if k { sold = sold.checked_add(o.coins).ok_or(MathError::Overflow)?; }
            }
            if bought == 0 && sold == 0 {
                return Ok(None);
            }
            let mut changed = false;
            match self.lane_price(bought, sold) {
                Err(MathError::Overflow) => return Err(MathError::Overflow),
                Err(_) => {
                    let side: &mut [bool] = if bought > sold { &mut *buys_in } else { &mut *sells_in };
                    if let Some(k) = side.iter_mut().rev().find(|k| **k) { *k = false; changed = true; }
                }
                Ok(p) => {
                    for (o, k) in buys.iter().zip(buys_in.iter_mut()) {
                        if *k && p.cost(o.coins)? > o.limit { *k = false; changed = true; }
                    }
                    for (o, k) in sells.iter().zip(sells_in.iter_mut()) {
                        if *k && p.proceeds(o.coins)? < o.limit { *k = false; changed = true; }
                    }
                    if !changed { return Ok(Some(p)); }
                }
            }
            if !changed { return Ok(None); }
        }
        Ok(None)
    }
}

#[cfg(test)]
mod tests {

    #[test]
    fn creator_rules_lock_then_unlock_evenly() {
        let b = 40_000_000 * COIN;
        let day = 86_400;
        assert_eq!(creator_unlocked(b, 0), 0);
        assert_eq!(creator_unlocked(b, 30 * day - 1), 0);
        assert_eq!(creator_unlocked(b, 30 * day), 0);
        assert_eq!(creator_unlocked(b, 31 * day - 1), 0);
        assert_eq!(creator_unlocked(b, 31 * day), b * 3 / 100);
        assert_eq!(creator_unlocked(b, 40 * day + 5), b * 30 / 100);
        assert_eq!(creator_unlocked(b, 63 * day), b * 99 / 100);
        assert_eq!(creator_unlocked(b, 64 * day - 1), b * 99 / 100);
        assert_eq!(creator_unlocked(b, 64 * day), u64::MAX);
        assert!(!creator_may_sell(b, 0, 1, 29 * day));
        assert!(creator_may_sell(b, b / 10, b / 5, 40 * day));
        assert!(!creator_may_sell(b, b / 10, b / 5 + 1, 40 * day));
        assert!(creator_may_sell(0, 0, 5 * COIN, 64 * day));
        for d in 0..64 {
            assert!(creator_unlocked(b, d * day) <= b);
        }
    }
    use super::*;

    const USD: u64 = 1_000_000; // 6-decimal stablecoin
    const M: u64 = 1_000_000 * COIN;

    struct Rng(u64);
    impl Rng {
        fn next(&mut self) -> u64 {
            self.0 ^= self.0 << 13;
            self.0 ^= self.0 >> 7;
            self.0 ^= self.0 << 17;
            self.0
        }
        fn below(&mut self, n: u64) -> u64 {
            self.next() % n
        }
    }

    /// A market plus the wallets and the stablecoin vault around it, the way the chain would hold them.
    struct World {
        m: Market,
        vault: u64,
        coins: Vec<u64>,
        cash: Vec<i128>,
        creator_paid: u64,
        platform_paid: u64,
        last_floor: u128,
    }
    impl World {
        fn new(wallets: usize) -> Self {
            let m = Market::new(sale_price(6).unwrap());
            World { last_floor: m.floor_price, m, vault: 0, coins: vec![0; wallets], cash: vec![0; wallets], creator_paid: 0, platform_paid: 0 }
        }
        fn buy(&mut self, w: usize, coins: u64) -> BuyQuote {
            assert!(self.coins[w] + coins <= MAX_WALLET, "test must respect the wallet limit");
            let q = self.m.quote_buy(coins).unwrap();
            self.m.apply_buy(&q).unwrap();
            self.vault += q.total;
            self.cash[w] -= q.total as i128;
            self.coins[w] += coins;
            self.check();
            q
        }
        fn sell(&mut self, w: usize, coins: u64) -> SellQuote {
            let q = self.m.quote_sell(coins).unwrap();
            self.m.apply_sell(&q).unwrap();
            assert!(self.vault >= q.net, "vault cannot pay the seller");
            self.vault -= q.net;
            self.cash[w] += q.net as i128;
            self.coins[w] -= coins;
            self.check();
            q
        }
        fn pay_fees(&mut self) {
            self.vault -= self.m.creator_fees + self.m.platform_fees;
            self.creator_paid += self.m.creator_fees;
            self.platform_paid += self.m.platform_fees;
            self.m.creator_fees = 0;
            self.m.platform_fees = 0;
            self.check();
        }
        fn check(&mut self) {
            assert!(self.vault >= self.m.accounted().unwrap(), "the vault holds less than the market owes");
            assert!(self.m.floor_reserve >= self.m.floor_liability().unwrap(), "the floor reserve cannot buy back every coin");
            assert!(self.m.floor_price >= self.last_floor, "the floor fell");
            assert!(self.m.current_price().unwrap() >= self.m.floor_price, "price under the floor");
            assert_eq!(self.m.outstanding(), self.coins.iter().sum::<u64>());
            self.last_floor = self.m.floor_price;
        }
        fn sell_out(&mut self) {
            for w in 0..40 {
                self.buy(w, 20 * M);
            }
        }
    }

    #[test]
    fn vault_total_must_fit_in_u64() {
        // each reserve fits, their sum does not: the buy must be refused and change nothing
        let mut m = Market::new(sale_price(6).unwrap());
        m.premium_reserve = u64::MAX - 10;
        let before = m;
        let q = m.quote_buy(1_000 * COIN).unwrap();
        assert!(m.apply_buy(&q).is_err());
        assert_eq!(m, before);
    }

    #[test]
    fn overflowing_trade_changes_nothing() {
        // R-18: a reserve at the top of the u64 range must make a buy fail without half-applying it
        let mut m = Market::new(sale_price(6).unwrap());
        m.floor_out = SALE_SUPPLY;
        m.graduated = true;
        m.floor_reserve = u64::MAX - 10;
        m.floor_price = mul_div(m.floor_reserve as u128, PRICE_SCALE, SALE_SUPPLY as u128, false).unwrap();
        let before = m;
        let q = m.quote_buy(1_000 * COIN);
        if let Ok(q) = q {
            assert!(m.apply_buy(&q).is_err(), "the buy must be refused");
            assert_eq!(m, before, "a refused buy must leave the market untouched");
            assert!(m.apply_buy_protected(&q, 5).is_err());
            assert_eq!(m, before, "a refused protected buy must leave the market untouched");
        } else {
            assert_eq!(m, before); // the quote itself refused it: also fine
        }
        assert!(m.reinforce(100).is_err());
        assert_eq!(m, before, "a refused reinforce must leave the market untouched");
    }

    #[test]
    fn sale_price_is_one_hundredth_of_a_cent() {
        let m = Market::new(sale_price(6).unwrap());
        assert_eq!(m.floor_value(M, false).unwrap(), 100 * USD); // one million coins cost $100
        assert_eq!(sale_price(6).unwrap(), 100_000_000_000_000);
    }

    #[test]
    fn one_thousand_dollars_in_nine_hundred_seventy_five_out() {
        let mut w = World::new(2);
        let coins = 9_875_000 * COIN;
        let q = w.buy(0, coins);
        assert_eq!(q.total, 1000 * USD);
        assert_eq!((q.creator_fee, q.platform_fee, q.community_fee), (3 * USD, 5 * USD, 4_500_000));
        assert_eq!(w.m.floor_reserve, 992 * USD);
        // a later buyer pays exactly the same
        assert_eq!(w.buy(1, coins).total, 1000 * USD);
        assert_eq!(w.m.floor_price, w.m.sale_price);
        assert_eq!(w.sell(0, coins).net, 975_156_250);
    }

    #[test]
    fn graduation_lifts_the_floor_and_the_curve_prices_above_it() {
        let mut w = World::new(45);
        w.sell_out();
        assert!(w.m.graduated);
        assert_eq!(w.m.floor_out, SALE_SUPPLY);
        assert_eq!(w.m.floor_price * 10_000 / w.m.sale_price, 10_045); // +0.46% from the fees kept during the sale
        let q = w.m.quote_buy(20 * M).unwrap();
        assert_eq!(q.from_curve, 20 * M);
        assert!(q.premium_part / (USD / 100) == 48_048 || q.premium_part / (USD / 100) == 48_049); // $480.48 in phase one
        let floor = w.m.floor_price;
        w.buy(40, 20 * M);
        assert!(w.m.current_price().unwrap() > w.m.floor_price);
        w.sell(40, 20 * M);
        assert_eq!(w.m.curve_out, 0);
        assert_eq!(w.m.current_price().unwrap(), w.m.floor_price);
        assert!(w.m.floor_price >= floor);
    }

    #[test]
    fn rejects_bad_amounts() {
        let mut w = World::new(60);
        assert_eq!(w.m.quote_buy(0), Err(MathError::ZeroAmount));
        assert_eq!(w.m.quote_sell(0), Err(MathError::ZeroAmount));
        assert_eq!(w.m.quote_sell(1), Err(MathError::NotOutstanding));
        w.sell_out();
        for i in 40..49 {
            w.buy(i, 20 * M);
        }
        w.buy(49, 17 * M); // the curve is now at its 197M limit
        assert_eq!(w.m.curve_out, CURVE_MAX);
        assert_eq!(w.m.quote_buy(1), Err(MathError::SoldOut));
    }

    #[test]
    fn stays_covered_through_random_trading_and_everyone_can_exit() {
        for seed in 1..=20u64 {
            let mut rng = Rng(seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1);
            let n = 57;
            let mut w = World::new(n);
            for i in 0..3000 {
                let who = rng.below(n as u64) as usize;
                let roll = rng.below(100);
                let want_buy = if i < 500 { roll < 92 } else { roll < 50 };
                if want_buy {
                    let room = MAX_WALLET - w.coins[who];
                    let left = (SALE_SUPPLY - w.m.floor_out) + (CURVE_MAX - w.m.curve_out);
                    let dust = rng.below(10) == 0;
                    let amt = (if dust { 1 + rng.below(1000) } else { (1 + rng.below(20_000_000)) * COIN }).min(room).min(left);
                    if amt > 0 {
                        w.buy(who, amt);
                    }
                } else if roll < 92 {
                    let held = w.coins[who];
                    if held > 0 {
                        let amt = if rng.below(10) < 4 { held } else { 1 + rng.below(held) };
                        w.sell(who, amt);
                    }
                } else if roll < 96 {
                    let gift = rng.below(500) * USD; // stablecoins sent straight to the market
                    w.vault += gift;
                    w.m.reinforce(gift).unwrap();
                    w.check();
                } else {
                    w.pay_fees();
                }
            }
            assert!(w.m.graduated, "seed {seed} never graduated");
            assert!(w.m.floor_price > w.m.sale_price);
            for who in 0..n {
                let held = w.coins[who];
                if held > 0 {
                    w.sell(who, held);
                }
            }
            assert_eq!(w.m.outstanding(), 0);
            w.pay_fees();
            assert!(w.vault >= w.m.floor_reserve + w.m.premium_reserve);
        }
    }

    #[test]
    fn an_attacker_with_many_wallets_cannot_extract_value() {
        for (seed, graduated) in [(11u64, false), (12, true), (13, false), (14, true), (15, true)] {
            let mut rng = Rng(seed.wrapping_mul(0x2545_F491_4F6C_DD1D) | 1);
            let mut w = World::new(52);
            if graduated {
                w.sell_out();
                w.sell(0, 20 * M); // leave room in the floor zone
            } else {
                for v in 0..15 {
                    w.buy(v, 20 * M);
                }
            }
            let reserve_before = w.m.floor_reserve + w.m.premium_reserve;
            let cash_before: i128 = (40..52).map(|g| w.cash[g]).sum();
            let mut donated: i128 = 0;
            for _ in 0..4000 {
                let g = 40 + rng.below(12) as usize;
                let roll = rng.below(100);
                if roll < 45 {
                    let room = MAX_WALLET - w.coins[g];
                    let left = (SALE_SUPPLY - w.m.floor_out) + (CURVE_MAX - w.m.curve_out);
                    let amt = (if rng.below(5) == 0 { 1 + rng.below(1000) } else { (1 + rng.below(25_000_000)) * COIN }).min(room).min(left);
                    if amt > 0 {
                        w.buy(g, amt);
                    }
                } else if roll < 88 {
                    let held = w.coins[g];
                    if held > 0 {
                        let amt = if rng.below(2) == 0 { held } else { 1 + rng.below(held) };
                        w.sell(g, amt);
                    }
                } else if roll < 94 {
                    let gift = rng.below(300) * USD;
                    w.vault += gift;
                    donated += gift as i128;
                    w.m.reinforce(gift).unwrap();
                    w.check();
                } else {
                    // shuffle coins between the attacker's own wallets
                    let h = 40 + rng.below(12) as usize;
                    let amt = w.coins[g].min(MAX_WALLET - w.coins[h]);
                    if h != g && amt > 0 {
                        w.coins[g] -= amt;
                        w.coins[h] += amt;
                    }
                }
            }
            for g in 40..52 {
                let held = w.coins[g];
                if held > 0 {
                    w.sell(g, held);
                }
            }
            let cash_after: i128 = (40..52).map(|g| w.cash[g]).sum::<i128>() - donated;
            assert!(cash_after <= cash_before, "attacker profit with seed {seed}: {}", cash_after - cash_before);
            assert!(w.m.floor_reserve + w.m.premium_reserve >= reserve_before, "the victims' reserve shrank");
            for v in 0..40 {
                let held = w.coins[v];
                if held > 0 {
                    w.sell(v, held);
                }
            }
        }
    }

    #[test]
    fn extreme_sizes_do_not_overflow() {
        // A floor reserve near the top of u64 and a full curve still compute without overflow.
        let mut m = Market::new(sale_price(6).unwrap());
        m.floor_out = SALE_SUPPLY;
        m.curve_out = CURVE_MAX;
        m.graduated = true;
        m.floor_reserve = u64::MAX / 4;
        m.premium_reserve = m.premium(CURVE_MAX, true).unwrap();
        m.raise_floor().unwrap();
        assert!(m.floor_reserve >= m.floor_liability().unwrap());
        let q = m.quote_sell(MAX_WALLET).unwrap();
        assert!(q.net > 0);
        // 9-decimal and 18-decimal stablecoins get a usable sale price too
        assert!(sale_price(9).is_some());
        assert_eq!(sale_price(18).unwrap(), 100_000_000_000_000_000_000_000_000);
    }
}


#[cfg(test)]
mod protection_tests {
    use super::*;

    fn graduated() -> Market {
        let mut m = Market::new(sale_price(6).unwrap());
        let q = m.quote_buy(SALE_SUPPLY).unwrap();
        m.apply_buy(&q).unwrap();
        m
    }

    #[test]
    fn sets_aside_without_moving_the_curve() {
        let m = graduated();
        let plain = m.quote_buy(2_000_000 * COIN).unwrap();
        let (q, kept) = m.quote_buy_protected(2_000_000 * COIN, 5_000).unwrap();
        assert_eq!(kept, plain.floor_part + plain.premium_part);
        assert_eq!((q.from_curve, q.premium_part), (plain.from_curve, plain.premium_part));
        assert_eq!(q.total, q.floor_part + q.premium_part + kept + q.creator_fee + q.platform_fee + q.community_fee);
        let (mut a, mut b) = (m, m);
        a.apply_buy(&plain).unwrap();
        b.apply_buy_protected(&q, kept).unwrap();
        assert_eq!(a.curve_out, b.curve_out);
        assert_eq!(a.premium_reserve, b.premium_reserve);
        assert_eq!(b.protected_total, kept);
        assert_eq!(b.accounted().unwrap(), b.floor_reserve + b.premium_reserve + b.creator_fees + b.platform_fees + kept);
    }

    #[test]
    fn only_four_levels_and_nothing_inside_the_sale() {
        let fresh = Market::new(sale_price(6).unwrap());
        assert_eq!(fresh.quote_buy_protected(COIN, 4_000), Err(MathError::BadProtection));
        let (q, kept) = fresh.quote_buy_protected(1_000_000 * COIN, 7_000).unwrap();
        assert_eq!(kept, 0);
        assert_eq!(q, fresh.quote_buy(1_000_000 * COIN).unwrap());
    }

    #[test]
    fn reinject_buys_with_set_aside_money_and_keeps_the_books() {
        let mut m = graduated();
        let (q, kept) = m.quote_buy_protected(2_000_000 * COIN, 5_000).unwrap();
        m.apply_buy_protected(&q, kept).unwrap();
        let held = m.accounted().unwrap();
        // re-inject part of it: priced and charged like any buy, paid from the set-aside money
        let r = m.quote_buy(500_000 * COIN).unwrap();
        assert!(r.total < kept);
        let mut plain = m;
        plain.apply_buy(&r).unwrap();
        let fees_before = m.creator_fees + m.platform_fees;
        m.apply_reinject(&r).unwrap();
        assert_eq!(m.protected_total, kept - r.total);
        assert_eq!(m.accounted().unwrap(), held); // no money entered or left the vault
        assert_eq!((m.curve_out, m.premium_reserve, m.floor_reserve), (plain.curve_out, plain.premium_reserve, plain.floor_reserve));
        assert_eq!(m.creator_fees + m.platform_fees, fees_before + r.creator_fee + r.platform_fee); // the normal fee
        // more than is set aside is refused, and nothing changes
        let big = m.quote_buy(50_000_000 * COIN).unwrap();
        assert!(big.total > m.protected_total);
        let snap = m;
        assert_eq!(m.apply_reinject(&big), Err(MathError::NotEnoughProtected));
        assert_eq!(m, snap);
        // all of what is left can be re-injected down to the last unit the price allows
        let rest = m.quote_buy(100_000 * COIN).unwrap();
        m.apply_reinject(&rest).unwrap();
        assert_eq!(m.accounted().unwrap(), held);
    }

    #[test]
    fn returns_the_same_share_as_the_coins_sold() {
        assert_eq!(protection_return(1_000, 25, 100).unwrap(), 250);
        assert_eq!(protection_return(1_000, 100, 100).unwrap(), 1_000);
        assert_eq!(protection_return(1_000, 150, 100).unwrap(), 1_000);
        assert_eq!(protection_return(0, 50, 100).unwrap(), 0);
        let mut m = graduated();
        let (q, kept) = m.quote_buy_protected(COIN * 1_000_000, 3_000).unwrap();
        m.apply_buy_protected(&q, kept).unwrap();
        m.release_protection(kept).unwrap();
        assert_eq!(m.protected_total, 0);
        assert!(m.release_protection(1).is_err());
    }

    /// Stateful fuzzing with the fee changing at random (0 to 2%) between trades: after every step the
    /// vault holds at least what is owed, the floor reserve covers every coin at the floor price, and the
    /// floor price never falls. Seeded; set JISR_FUZZ_RUNS for a longer campaign.
    #[test]
    fn fuzz_random_trades_and_fees_keep_every_rule() {
        let runs: u64 = std::env::var("JISR_FUZZ_RUNS").ok().and_then(|v| v.parse().ok()).unwrap_or(200);
        for seed in 1..=runs {
            let mut s = seed.wrapping_mul(0x9E37_79B9_7F4A_7C15) | 1;
            let mut next = move || { s ^= s << 13; s ^= s >> 7; s ^= s << 17; s };
            let mut m = Market::new(sale_price(6).unwrap());
            let mut vault: u128 = 0;
            let mut held = [0u64; 3];
            let mut last_floor = m.floor_price;
            for _ in 0..200 {
                let who = (next() % 3) as usize;
                match next() % 10 {
                    0..=4 => {
                        let coins = (next() % (150_000_000 * COIN)).max(1);
                        if let Ok(q) = m.quote_buy(coins) {
                            if m.apply_buy(&q).is_ok() { vault += q.total as u128; held[who] += q.from_floor + q.from_curve; }
                        }
                    }
                    5..=6 => {
                        let coins = held[who] / 1000 * (next() % 1001);
                        if coins > 0 {
                            if let Ok(q) = m.quote_sell(coins) {
                                if m.apply_sell(&q).is_ok() { vault -= q.net as u128; held[who] -= coins; }
                            }
                        }
                    }
                    7 => {
                        let c = next() % 80; let p = next() % 80; let r = next() % (201 - c - p);
                        m.fees = Fees { creator_bps: c, platform_bps: p, reserve_bps: r };
                    }
                    _ => { vault -= (m.creator_fees + m.platform_fees) as u128; m.creator_fees = 0; m.platform_fees = 0; }
                }
                assert!(vault >= m.accounted().unwrap() as u128, "seed {seed}: vault below what is owed");
                assert!(m.floor_reserve >= m.floor_liability().unwrap(), "seed {seed}: floor reserve below liability");
                assert!(m.floor_price >= last_floor, "seed {seed}: floor price fell");
                assert_eq!(held.iter().sum::<u64>(), m.outstanding(), "seed {seed}: coin count drifted");
                last_floor = m.floor_price;
            }
            // Everyone sells everything back.
            for h in held.iter_mut() {
                if *h > 0 { let q = m.quote_sell(*h).unwrap(); m.apply_sell(&q).unwrap(); vault -= q.net as u128; *h = 0; }
            }
            assert!(vault >= m.accounted().unwrap() as u128, "seed {seed}: cannot pay everyone back");
        }
    }

    /// The fair lane: random batches on random markets and fees. Every filled order meets its limit, every
    /// buyer pays one price and every seller gets one price, and the lane never pays out more than it takes in.
    #[test]
    fn fuzz_lane_batches_meet_limits_and_never_lose_money() {
        let runs: u64 = std::env::var("JISR_FUZZ_RUNS").ok().and_then(|v| v.parse().ok()).unwrap_or(300);
        let mut filled_batches = 0u64;
        for seed in 1..=runs {
            let mut s = seed.wrapping_mul(0x2545_F491_4F6C_DD1D) | 1;
            let mut next = move || { s ^= s << 13; s ^= s >> 7; s ^= s << 17; s };
            let mut m = Market::new(sale_price(6).unwrap());
            // some history first
            let pre = next() % (990_000_000 * COIN);
            if pre > 0 { if let Ok(q) = m.quote_buy(pre) { m.apply_buy(&q).unwrap(); } }
            let c = next() % 80; let p = next() % 80; let r = next() % (201 - c - p);
            m.fees = Fees { creator_bps: c, platform_bps: p, reserve_bps: r };
            let nb = (next() % 6) as usize; let ns = (next() % 6) as usize;
            let mut buys = [LaneOrder::default(); 6]; let mut sells = [LaneOrder::default(); 6];
            let mut sell_total = 0u64;
            for o in buys.iter_mut().take(nb) {
                o.coins = LANE_MIN_COINS + next() % (40_000_000 * COIN);
                let fair = m.quote_buy(o.coins).map(|q| q.total).unwrap_or(u64::MAX / 4);
                o.limit = if next() % 4 == 0 { fair / 2 } else { fair.saturating_mul(3) };
            }
            for o in sells.iter_mut().take(ns) {
                let room = m.outstanding().saturating_sub(sell_total);
                if room < LANE_MIN_COINS { break; }
                o.coins = LANE_MIN_COINS + next() % (room - LANE_MIN_COINS + 1).min(40_000_000 * COIN);
                sell_total += o.coins;
                o.limit = if next() % 4 == 0 { u64::MAX / 4 } else { 0 };
            }
            let ns = sells.iter().take(ns).filter(|o| o.coins > 0).count();
            let mut bin = [true; 6]; let mut sin = [true; 6];
            let price = m.lane_fill(&buys[..nb], &sells[..ns], &mut bin[..nb], &mut sin[..ns]).unwrap();
            let Some(pr) = price else { continue };
            filled_batches += 1;
            let mut cash_in: u128 = 0; let mut cash_out: u128 = 0;
            for (o, &k) in buys[..nb].iter().zip(bin.iter()) { if k { let c = pr.cost(o.coins).unwrap(); assert!(c <= o.limit, "seed {seed}: buyer limit broken"); cash_in += c as u128; } }
            for (o, &k) in sells[..ns].iter().zip(sin.iter()) { if k { let g = pr.proceeds(o.coins).unwrap(); assert!(g >= o.limit, "seed {seed}: seller limit broken"); cash_out += g as u128; } }
            let (mut paid, mut got) = (0u128, 0u128);
            if pr.market_buy > 0 { let q = m.quote_buy(pr.market_buy).unwrap(); m.apply_buy(&q).unwrap(); paid = q.total as u128; }
            if pr.market_sell > 0 { let q = m.quote_sell(pr.market_sell).unwrap(); m.apply_sell(&q).unwrap(); got = q.net as u128; }
            assert!(cash_in + got >= cash_out + paid, "seed {seed}: the lane would pay out more than it takes in");
            assert!(m.floor_reserve >= m.floor_liability().unwrap(), "seed {seed}: floor reserve below liability");
        }
        println!("lane fuzz: {filled_batches} of {runs} batches filled");
        assert!(filled_batches > runs / 4, "too few batches filled to mean anything: {filled_batches}");
    }
}

