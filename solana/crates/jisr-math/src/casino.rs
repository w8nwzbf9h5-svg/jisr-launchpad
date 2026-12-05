//! The casino option: the bonding curve of pump.fun, with its numbers.
//!
//! A coin has 1,000,000,000 units of supply with 6 decimals. Its curve is a constant product of two
//! virtual reserves: it starts with 30 SOL that do not exist and 1,073,000,000 coins, of which
//! 793,100,000 can really be bought. Buying moves SOL in and coins out along `sol * coins = constant`,
//! selling does the reverse. When the 793,100,000 coins are sold out (about 85 SOL paid in) the curve is
//! complete: the virtual SOL is dropped and the last 206,900,000 coins trade against the SOL really held,
//! as an open pool in the same program, with no cap. There is no floor: the price can fall to nearly zero.
//!
//! The fee is taken in SOL on every trade, on top of a buy and out of a sale.

use crate::MathError;

pub const DECIMALS: u8 = 6;
pub const UNIT: u64 = 1_000_000;
pub const TOTAL_SUPPLY: u64 = 1_000_000_000 * UNIT;
pub const INITIAL_VIRTUAL_TOKEN_RESERVES: u64 = 1_073_000_000 * UNIT;
pub const INITIAL_VIRTUAL_SOL_RESERVES: u64 = 30 * 1_000_000_000; // 30 SOL, in lamports
pub const INITIAL_REAL_TOKEN_RESERVES: u64 = 793_100_000 * UNIT;
pub const BPS: u64 = 10_000;
pub const MAX_FEE_BPS: u64 = 200;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Curve {
    pub virtual_token_reserves: u64,
    pub virtual_sol_reserves: u64,
    pub real_token_reserves: u64,
    pub real_sol_reserves: u64,
    /// True once the curve's coins are sold out: from then on it is an open pool.
    pub complete: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Trade {
    pub tokens: u64,
    /// What moves through the curve, before the fee is added (a buy) or taken (a sale).
    pub sol: u64,
    pub fee: u64,
}

impl Default for Curve {
    fn default() -> Self {
        Self::new()
    }
}

impl Curve {
    pub fn new() -> Self {
        Curve {
            virtual_token_reserves: INITIAL_VIRTUAL_TOKEN_RESERVES,
            virtual_sol_reserves: INITIAL_VIRTUAL_SOL_RESERVES,
            real_token_reserves: INITIAL_REAL_TOKEN_RESERVES,
            real_sol_reserves: 0,
            complete: false,
        }
    }

    /// The two sides of the product a trade moves along.
    fn sides(&self) -> (u128, u128) {
        (self.virtual_sol_reserves as u128, self.virtual_token_reserves as u128)
    }

    /// Lamports for one whole coin, scaled by 1e9.
    pub fn price(&self) -> u128 {
        let (s, t) = self.sides();
        s * UNIT as u128 * 1_000_000_000 / t
    }

    /// Market value of the whole supply, in lamports.
    pub fn market_cap(&self) -> u128 {
        let (s, t) = self.sides();
        s * TOTAL_SUPPLY as u128 / t
    }

    /// SOL needed to buy exactly `tokens`, before the fee. Rounded against the buyer.
    pub fn sol_for_tokens(&self, tokens: u64) -> Result<u64, MathError> {
        if tokens == 0 {
            return Err(MathError::ZeroAmount);
        }
        if tokens > self.real_token_reserves {
            return Err(MathError::SoldOut);
        }
        let (s, t) = self.sides();
        let left = t - tokens as u128;
        if left == 0 {
            return Err(MathError::SoldOut);
        }
        let k = s * t;
        let need = k.div_ceil(left) - s;
        u64::try_from(need).map_err(|_| MathError::Overflow)
    }

    /// Coins bought with `sol` (before the fee), capped at what the curve has left.
    pub fn tokens_for_sol(&self, sol: u64) -> Result<u64, MathError> {
        if sol == 0 {
            return Err(MathError::ZeroAmount);
        }
        let (s, t) = self.sides();
        let k = s * t;
        let out = t - k.div_ceil(s + sol as u128);
        Ok((out as u64).min(self.real_token_reserves))
    }

    /// SOL a seller gets for `tokens`, before the fee. Rounded against the seller.
    pub fn sol_for_sale(&self, tokens: u64) -> Result<u64, MathError> {
        if tokens == 0 {
            return Err(MathError::ZeroAmount);
        }
        let (s, t) = self.sides();
        let k = s * t;
        let out = s - k.div_ceil(t + tokens as u128);
        let out = u64::try_from(out).map_err(|_| MathError::Overflow)?;
        if out > self.real_sol_reserves {
            return Err(MathError::NotOutstanding);
        }
        Ok(out)
    }

    /// A buy of exactly `tokens`: what it costs and the fee on top.
    pub fn quote_buy(&self, tokens: u64, fee_bps: u64) -> Result<Trade, MathError> {
        let sol = self.sol_for_tokens(tokens)?;
        let fee = (sol as u128 * fee_bps as u128).div_ceil(BPS as u128) as u64;
        Ok(Trade { tokens, sol, fee })
    }

    /// A sale of `tokens`: what the curve pays and the fee taken out of it.
    pub fn quote_sell(&self, tokens: u64, fee_bps: u64) -> Result<Trade, MathError> {
        let sol = self.sol_for_sale(tokens)?;
        let fee = (sol as u128 * fee_bps as u128).div_ceil(BPS as u128) as u64;
        Ok(Trade { tokens, sol, fee })
    }

    /// Record a buy. `kept_fee` is the part of the fee that stays in the pool. Returns true if this buy
    /// completed the curve.
    pub fn apply_buy(&mut self, t: &Trade, kept_fee: u64) -> Result<bool, MathError> {
        let mut n = *self;
        n.virtual_token_reserves = n.virtual_token_reserves.checked_sub(t.tokens).ok_or(MathError::Overflow)?;
        n.real_token_reserves = n.real_token_reserves.checked_sub(t.tokens).ok_or(MathError::SoldOut)?;
        let add = t.sol.checked_add(kept_fee).ok_or(MathError::Overflow)?;
        n.virtual_sol_reserves = n.virtual_sol_reserves.checked_add(add).ok_or(MathError::Overflow)?;
        n.real_sol_reserves = n.real_sol_reserves.checked_add(add).ok_or(MathError::Overflow)?;
        let mut done = false;
        if !n.complete && n.real_token_reserves == 0 {
            // The curve is sold out. It goes on as an open pool of what is really there: the SOL paid in
            // and the coins that were never on the curve. The price is the same just before and just after.
            n.complete = true;
            done = true;
            let rest = TOTAL_SUPPLY - INITIAL_REAL_TOKEN_RESERVES; // 206,900,000 coins
            // keep the price: real_sol / pool_tokens must equal virtual_sol / virtual_tokens
            let tokens = (n.real_sol_reserves as u128 * n.virtual_token_reserves as u128 / n.virtual_sol_reserves as u128) as u64;
            n.virtual_token_reserves = tokens.min(rest);
            n.real_token_reserves = n.virtual_token_reserves;
            n.virtual_sol_reserves = n.real_sol_reserves;
        }
        *self = n;
        Ok(done)
    }

    /// Record a sale. `kept_fee` is the part of the fee that stays in the pool.
    pub fn apply_sell(&mut self, t: &Trade, kept_fee: u64) -> Result<(), MathError> {
        let mut n = *self;
        let out = t.sol.checked_sub(kept_fee).ok_or(MathError::Overflow)?;
        n.virtual_token_reserves = n.virtual_token_reserves.checked_add(t.tokens).ok_or(MathError::Overflow)?;
        n.real_token_reserves = n.real_token_reserves.checked_add(t.tokens).ok_or(MathError::Overflow)?;
        n.virtual_sol_reserves = n.virtual_sol_reserves.checked_sub(out).ok_or(MathError::NotOutstanding)?;
        n.real_sol_reserves = n.real_sol_reserves.checked_sub(out).ok_or(MathError::NotOutstanding)?;
        *self = n;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    const SOL: u64 = 1_000_000_000;

    #[test]
    fn starts_with_pump_fun_numbers() {
        let c = Curve::new();
        assert_eq!(c.virtual_sol_reserves, 30 * SOL);
        assert_eq!(c.virtual_token_reserves, 1_073_000_000 * UNIT);
        assert_eq!(c.real_token_reserves, 793_100_000 * UNIT);
        // a new coin is worth 30 / 1.073 = 27.96 SOL
        let cap = c.market_cap();
        assert!(cap > 27_950_000_000 && cap < 27_970_000_000, "{cap}");
    }

    #[test]
    fn one_sol_buys_what_pump_fun_gives() {
        // 1,073,000,000 - 32,190,000,000 / 31 = 34,612,903.2258 coins for the first SOL
        let c = Curve::new();
        let got = c.tokens_for_sol(SOL).unwrap();
        assert_eq!(got, 34_612_903_225_806);
        // buying that many back costs one SOL, never less
        assert!(c.sol_for_tokens(got).unwrap() >= SOL - 1 && c.sol_for_tokens(got).unwrap() <= SOL);
    }

    #[test]
    fn the_curve_sells_out_at_about_85_sol_and_goes_on_at_the_same_price() {
        let mut c = Curve::new();
        let q = c.quote_buy(INITIAL_REAL_TOKEN_RESERVES, 125).unwrap();
        // 32,190,000,000 / 279,900,000 - 30 = 85.0054 SOL
        assert!(q.sol > 85 * SOL && q.sol < 85 * SOL + 10_000_000, "{}", q.sol);
        let before = Curve { virtual_token_reserves: c.virtual_token_reserves - q.tokens, virtual_sol_reserves: c.virtual_sol_reserves + q.sol, ..c };
        let done = c.apply_buy(&q, 0).unwrap();
        assert!(done && c.complete);
        assert_eq!(c.real_sol_reserves, q.sol);
        assert_eq!(c.virtual_sol_reserves, c.real_sol_reserves); // nothing virtual is left
        assert!(c.real_token_reserves <= 206_900_000 * UNIT);
        let (a, b) = (before.price(), c.price());
        assert!(a.abs_diff(b) * 1_000_000 < a, "price jumped: {a} -> {b}");
        // the open pool has no cap: a large buy still goes through and raises the price
        let more = c.tokens_for_sol(100 * SOL).unwrap();
        let t = Trade { tokens: more, sol: 100 * SOL, fee: 0 };
        c.apply_buy(&t, 0).unwrap();
        assert!(c.price() > b);
    }

    #[test]
    fn everyone_can_leave_and_the_curve_never_pays_out_more_than_it_holds() {
        let mut c = Curve::new();
        let mut held = vec![];
        let mut vault: u64 = 0; // SOL really held for the curve
        for i in 0..40u64 {
            let sol = (i % 7 + 1) * SOL / 2;
            let tokens = c.tokens_for_sol(sol).unwrap();
            if tokens == 0 { break; }
            let q = c.quote_buy(tokens, 125).unwrap();
            let kept = q.fee * 45 / 125; // the pool's part of the fee
            vault += q.sol + kept;
            c.apply_buy(&q, kept).unwrap();
            held.push(tokens);
            assert_eq!(vault, c.real_sol_reserves);
        }
        for (i, tokens) in held.into_iter().enumerate().rev() {
            let _ = i;
            let q = c.quote_sell(tokens, 125).unwrap();
            let kept = q.fee * 45 / 125;
            vault -= q.sol - kept;
            c.apply_sell(&q, kept).unwrap();
            assert_eq!(vault, c.real_sol_reserves);
        }
        // every coin is back and the fees that stayed are still in the pool
        assert!(c.real_sol_reserves > 0);
    }

    #[test]
    fn refuses_empty_trades_and_more_than_there_is() {
        let c = Curve::new();
        assert_eq!(c.quote_buy(0, 125), Err(MathError::ZeroAmount));
        assert_eq!(c.quote_buy(INITIAL_REAL_TOKEN_RESERVES + 1, 125), Err(MathError::SoldOut));
        assert_eq!(c.quote_sell(UNIT, 125), Err(MathError::NotOutstanding)); // nothing was paid in yet
    }
}
