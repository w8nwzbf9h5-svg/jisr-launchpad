// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {CoinMarket} from "../CoinMarket.sol";

interface ILaneFactory {
    function marketOf(address coin) external view returns (address);
    function platformWallet() external view returns (address);
    function currentFees() external view returns (uint256 creatorBps, uint256 platformBps, uint256 reserveBps);
}

/// @title BatchLane
/// @notice The fair lane: an optional way to trade any coin of one factory in batches instead of instantly.
///         Orders are collected for WINDOW seconds. Then anyone settles the batch: buys and sells are
///         matched with each other first, only the difference is traded on the coin's market, and every
///         buyer in the batch pays the same price per coin and every seller receives the same price per coin.
///         Nobody can stand between two orders of the same batch, so there is nothing to sandwich inside it.
///
///         Prices in a batch, with N the difference that goes to the market:
///         - more buys (N coins bought):  buyers pay the market's all-in price for N coins, per coin;
///           sellers receive the market's price before fees for N coins, less the fee.
///         - more sells (N coins sold):   sellers receive the market's all-in price for N coins, per coin;
///           buyers pay the market's price before fees for N coins, plus the fee.
///         - equal:                       both sides trade at the market's current price, with the fee.
///         Each order carries its own limit; an order the batch price does not meet is left out and refunded.
///         The fee on coins matched inside the batch is split like the market's fee: the creator's and the
///         platform's parts are owed to them here, the reserve part goes to the coin's floor reserve.
///
///         The lane has no owner and no admin. Money and coins leave it only to the people they are owed to,
///         to the market, or to the platform wallet the factory names.
contract BatchLane is ReentrancyGuard {
    using SafeERC20 for IERC20;

    uint256 public constant WINDOW = 120; // seconds a batch collects orders
    uint256 public constant MAX_ORDERS = 25; // per side and batch; a larger order replaces the smallest one
    uint256 public constant MIN_COINS = 1_000e18; // the smallest order
    uint256 private constant BPS = 10_000;
    uint256 private constant PRICE_SCALE = 1e36;

    ILaneFactory public immutable factory;
    IERC20 public immutable stable;

    struct Order {
        address owner;
        uint256 coins;
        uint256 limit; // buy: the most stablecoin to pay (deposited); sell: the least stablecoin to receive
    }

    struct Batch {
        Order[] buys;
        Order[] sells;
        bool settled;
    }

    mapping(address market => mapping(uint256 id => Batch)) private batches;
    mapping(address owner => uint256) public stableOwed;
    mapping(address coin => mapping(address owner => uint256)) public coinsOwed;
    uint256 public platformOwed;

    event Ordered(address indexed market, uint256 indexed id, address indexed owner, bool buy, uint256 coins, uint256 limit);
    event Replaced(address indexed market, uint256 indexed id, address indexed owner, bool buy, uint256 coins);
    event Settled(address indexed market, uint256 indexed id, uint256 boughtCoins, uint256 soldCoins, int256 toMarket, uint256 buyPriceNum, uint256 sellPriceNum, uint256 priceDen);
    event LeftOut(address indexed market, uint256 indexed id, address indexed owner, bool buy, uint256 coins);
    event Withdrawn(address indexed owner, address indexed to, address token, uint256 amount);

    error UnknownMarket();
    error TooSmall();
    error BatchFull();
    error NotClosed();
    error AlreadySettled();
    error CreatorNotAllowed();
    error ZeroAmount();
    error ZeroAddress();

    constructor(address stable_) {
        factory = ILaneFactory(msg.sender);
        stable = IERC20(stable_);
    }

    /// @notice The batch that is collecting orders now.
    function currentBatch() public view returns (uint256) {
        return block.timestamp / WINDOW;
    }

    /// @notice When batch `id` closes and can be settled.
    function closesAt(uint256 id) external pure returns (uint256) {
        return (id + 1) * WINDOW;
    }

    // ------------------------------------------------------------------ orders

    /// @notice Buy `coins` in the current batch, paying at most `maxStable` (deposited now; the rest comes back).
    function orderBuy(address market, uint256 coins, uint256 maxStable) external nonReentrant returns (uint256 id) {
        _checkTrader(market);
        if (coins < MIN_COINS) revert TooSmall();
        if (maxStable == 0) revert ZeroAmount();
        stable.safeTransferFrom(msg.sender, address(this), maxStable);
        id = currentBatch();
        _add(market, id, batches[market][id].buys, Order(msg.sender, coins, maxStable), true);
    }

    /// @notice Sell `coins` in the current batch, for at least `minStable` (the coins are deposited now).
    function orderSell(address market, uint256 coins, uint256 minStable) external nonReentrant returns (uint256 id) {
        _checkTrader(market);
        if (coins < MIN_COINS) revert TooSmall();
        IERC20(address(CoinMarket(payable(market)).coin())).safeTransferFrom(msg.sender, address(this), coins);
        id = currentBatch();
        _add(market, id, batches[market][id].sells, Order(msg.sender, coins, minStable), false);
    }

    function _checkTrader(address market) private view {
        address coin = address(CoinMarket(payable(market)).coin());
        if (factory.marketOf(coin) != market || address(CoinMarket(payable(market)).stable()) != address(stable)) revert UnknownMarket();
        if (msg.sender == CoinMarket(payable(market)).creator()) revert CreatorNotAllowed();
    }

    /// A full side takes a new order only if it is larger than the smallest one there (buys by deposit,
    /// sells by coins); the smallest is cancelled and everything it deposited is owed back at once.
    function _add(address market, uint256 id, Order[] storage side, Order memory o, bool buy) private {
        if (side.length < MAX_ORDERS) {
            side.push(o);
        } else {
            uint256 small;
            for (uint256 i = 1; i < side.length; i++) {
                if (_size(side[i], buy) <= _size(side[small], buy)) small = i;
            }
            if (_size(o, buy) <= _size(side[small], buy)) revert BatchFull();
            Order memory out = side[small];
            _refund(market, out, buy);
            emit Replaced(market, id, out.owner, buy, out.coins);
            side[small] = o;
        }
        emit Ordered(market, id, o.owner, buy, o.coins, o.limit);
    }

    function _size(Order memory o, bool buy) private pure returns (uint256) {
        return buy ? o.limit : o.coins;
    }

    function _refund(address market, Order memory o, bool buy) private {
        if (buy) stableOwed[o.owner] += o.limit;
        else coinsOwed[address(CoinMarket(payable(market)).coin())][o.owner] += o.coins;
    }

    // ------------------------------------------------------------------ settlement

    struct Price {
        uint256 buyNum; // a buyer pays coins * buyNum / den, rounded up
        uint256 sellNum; // a seller receives coins * sellNum / den, rounded down
        uint256 den;
        uint256 marketCost; // stablecoin paid to the market (more buys)
        uint256 marketProceeds; // stablecoin received from the market (more sells)
        bool ok;
    }

    /// @notice Settle a closed batch. Anyone may call it, at any time after the batch closes.
    function settle(address market, uint256 id) external nonReentrant {
        if (block.timestamp < (id + 1) * WINDOW) revert NotClosed();
        Batch storage b = batches[market][id];
        if (b.settled) revert AlreadySettled();
        b.settled = true;
        CoinMarket m = CoinMarket(payable(market));
        address coin = address(m.coin());
        if (factory.marketOf(coin) != market || address(CoinMarket(payable(market)).stable()) != address(stable)) revert UnknownMarket();

        bool[] memory outB = new bool[](b.buys.length);
        bool[] memory outS = new bool[](b.sells.length);
        uint256 bought;
        uint256 sold;
        Price memory p;
        // Leave out the orders the batch price does not meet, until every order left is met.
        for (uint256 round = 0; round <= b.buys.length + b.sells.length; round++) {
            bought = 0;
            sold = 0;
            for (uint256 i = 0; i < b.buys.length; i++) if (!outB[i]) bought += b.buys[i].coins;
            for (uint256 i = 0; i < b.sells.length; i++) if (!outS[i]) sold += b.sells[i].coins;
            if (bought == 0 && sold == 0) break;
            p = _price(m, bought, sold);
            bool changed;
            if (!p.ok) {
                // the market cannot take the difference (for example, past the end of the curve):
                // leave out the last order on the larger side
                if (bought > sold) changed = _dropLast(b.buys, outB);
                else changed = _dropLast(b.sells, outS);
            } else {
                for (uint256 i = 0; i < b.buys.length; i++) {
                    if (!outB[i] && Math.mulDiv(b.buys[i].coins, p.buyNum, p.den, Math.Rounding.Ceil) > b.buys[i].limit) { outB[i] = true; changed = true; }
                }
                for (uint256 i = 0; i < b.sells.length; i++) {
                    if (!outS[i] && Math.mulDiv(b.sells[i].coins, p.sellNum, p.den) < b.sells[i].limit) { outS[i] = true; changed = true; }
                }
            }
            if (!changed) break;
        }

        // Refund what was left out.
        for (uint256 i = 0; i < b.buys.length; i++) if (outB[i]) { _refund(market, b.buys[i], true); emit LeftOut(market, id, b.buys[i].owner, true, b.buys[i].coins); }
        for (uint256 i = 0; i < b.sells.length; i++) if (outS[i]) { _refund(market, b.sells[i], false); emit LeftOut(market, id, b.sells[i].owner, false, b.sells[i].coins); }
        if (bought == 0 && sold == 0) {
            emit Settled(market, id, 0, 0, 0, 0, 0, 1);
            return;
        }

        // Trade the difference on the market.
        uint256 cashIn; // stablecoin taken from buyers
        uint256 cashOut; // stablecoin owed to sellers
        if (bought > sold) {
            stable.forceApprove(market, p.marketCost);
            m.buy(bought - sold, p.marketCost, block.timestamp);
        } else if (sold > bought) {
            uint256 before = stable.balanceOf(address(this));
            IERC20(coin).forceApprove(market, sold - bought);
            m.sell(sold - bought, p.marketProceeds, address(this), block.timestamp);
            p.marketProceeds = stable.balanceOf(address(this)) - before;
        }

        // Pay everyone in the batch at one price per side.
        for (uint256 i = 0; i < b.buys.length; i++) {
            if (outB[i]) continue;
            Order storage o = b.buys[i];
            uint256 cost = Math.mulDiv(o.coins, p.buyNum, p.den, Math.Rounding.Ceil);
            cashIn += cost;
            stableOwed[o.owner] += o.limit - cost;
            coinsOwed[coin][o.owner] += o.coins;
        }
        for (uint256 i = 0; i < b.sells.length; i++) {
            if (outS[i]) continue;
            Order storage o = b.sells[i];
            uint256 got = Math.mulDiv(o.coins, p.sellNum, p.den);
            cashOut += got;
            stableOwed[o.owner] += got;
        }

        // What is left is the fee on the coins matched inside the batch (never negative: buyers' prices
        // round up and sellers' round down around the market's own prices).
        uint256 left = cashIn + p.marketProceeds - p.marketCost - cashOut;
        _splitFee(m, left);
        emit Settled(market, id, bought, sold, int256(sold) - int256(bought), p.buyNum, p.sellNum, p.den);
    }

    function _dropLast(Order[] storage side, bool[] memory out) private view returns (bool) {
        for (uint256 i = side.length; i > 0; i--) {
            if (!out[i - 1]) { out[i - 1] = true; return true; }
        }
        return false;
    }

    function _price(CoinMarket m, uint256 bought, uint256 sold) private view returns (Price memory p) {
        uint256 fee = m.FEE_BPS();
        if (bought > sold) {
            uint256 n = bought - sold;
            try m.quoteBuy(n) returns (CoinMarket.BuyQuote memory q) {
                p.marketCost = q.total;
                p.buyNum = q.total; // the market's all-in price per coin
                p.sellNum = Math.mulDiv(q.floorPart + q.premiumPart, BPS - fee, BPS); // before fees, less the fee
                p.den = n;
                p.ok = true;
            } catch {}
        } else if (sold > bought) {
            uint256 n = sold - bought;
            try m.quoteSell(n) returns (CoinMarket.SellQuote memory q) {
                if (q.net == 0) return p;
                p.marketProceeds = q.net;
                p.sellNum = q.net; // the market's all-in price per coin
                p.buyNum = Math.mulDiv(q.gross, BPS, BPS - fee, Math.Rounding.Ceil); // before fees, plus the fee
                p.den = n;
                p.ok = true;
            } catch {}
        } else {
            uint256 price = m.currentPrice(); // stablecoin units per 1e18 coin units, scaled by 1e18
            p.buyNum = Math.mulDiv(price, BPS, BPS - fee, Math.Rounding.Ceil);
            p.sellNum = Math.mulDiv(price, BPS - fee, BPS);
            p.den = PRICE_SCALE;
            p.ok = true;
        }
    }

    /// The fee on matched coins, split like the market's: creator and platform parts owed here,
    /// the reserve part (and any rounding dust) added to the coin's floor reserve.
    function _splitFee(CoinMarket m, uint256 amount) private {
        if (amount == 0) return;
        (uint256 c, uint256 pl, uint256 r) = factory.currentFees();
        uint256 total = c + pl + r;
        uint256 toCreator;
        uint256 toPlatform;
        if (total > 0) {
            toCreator = Math.mulDiv(amount, c, total);
            toPlatform = Math.mulDiv(amount, pl, total);
        }
        // the creator's part follows the coin's own fee plan (fee wallets and holders), as on a direct trade
        if (toCreator > 0) {
            stable.forceApprove(address(m), toCreator);
            m.addCreatorFees(toCreator);
        }
        platformOwed += toPlatform;
        uint256 toReserve = amount - toCreator - toPlatform;
        if (toReserve > 0) {
            stable.safeTransfer(address(m), toReserve);
            m.reinforce();
        }
    }

    // ------------------------------------------------------------------ withdrawals

    /// @notice Take the stablecoin owed to you (refunds, sale proceeds, creator fees).
    function withdrawStable(address to) external nonReentrant returns (uint256 amount) {
        if (to == address(0)) revert ZeroAddress();
        amount = stableOwed[msg.sender];
        if (amount == 0) revert ZeroAmount();
        stableOwed[msg.sender] = 0;
        stable.safeTransfer(to, amount);
        emit Withdrawn(msg.sender, to, address(stable), amount);
    }

    /// @notice Take `amount` of the coins owed to you (0 for all of them), to any wallet: a wallet holds at
    ///         most 2.5% of supply, so a large batch buy can be taken in parts to several wallets.
    ///         Coins bought in a batch can be taken from the block after it settled.
    function withdrawCoins(address coin, address to, uint256 amount) external nonReentrant returns (uint256) {
        if (to == address(0)) revert ZeroAddress();
        uint256 owed = coinsOwed[coin][msg.sender];
        if (amount == 0) amount = owed;
        if (amount == 0 || amount > owed) revert ZeroAmount();
        coinsOwed[coin][msg.sender] = owed - amount;
        IERC20(coin).safeTransfer(to, amount);
        emit Withdrawn(msg.sender, to, coin, amount);
        return amount;
    }

    /// @notice Send the platform's part of the fee to the platform wallet. Anyone may call it.
    function sweepPlatform() external nonReentrant returns (uint256 amount) {
        amount = platformOwed;
        if (amount == 0) revert ZeroAmount();
        platformOwed = 0;
        address wallet = factory.platformWallet();
        stable.safeTransfer(wallet, amount);
        emit Withdrawn(address(0), wallet, address(stable), amount);
    }

    // ------------------------------------------------------------------ views

    function ordersOf(address market, uint256 id) external view returns (Order[] memory buys, Order[] memory sells, bool settled) {
        Batch storage b = batches[market][id];
        return (b.buys, b.sells, b.settled);
    }
}
