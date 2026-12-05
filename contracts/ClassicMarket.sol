// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {ERC20} from "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {FeeBook, FeePlan} from "./FeeBook.sol";

/// The fixed terms of a classic market.
struct ClassicTerms {
    uint256 virtualStable; // the virtual reserve the curve starts with
    uint256 feeBps; // the whole fee
    uint256 creatorBps; // the creator's part of it
    uint256 platformBps; // the platform's part of it
}

interface IClassicMarketHook {
    function moved(address from, address to, uint256 value, uint256 fromBefore, uint256 toBefore) external;
}

/// A plain coin: fixed supply, all of it minted once to its market. No owner, no mint, no freeze, no
/// wallet limit. It tells its market about every move, so that the holders' rewards follow the coins.
contract ClassicCoin is ERC20 {
    address public immutable market;

    constructor(string memory name_, string memory symbol_, address market_, uint256 supply) ERC20(name_, symbol_) {
        market = market_;
        _mint(market_, supply);
    }

    function _update(address from, address to, uint256 value) internal override {
        uint256 fromBefore = from == address(0) ? 0 : balanceOf(from);
        uint256 toBefore = to == address(0) ? 0 : balanceOf(to);
        super._update(from, to, value);
        if (from != address(0)) IClassicMarketHook(market).moved(from, to, value, fromBefore, toBefore);
    }
}

/// @title ClassicMarket: the classic curve option (the pump.fun way). No floor.
/// @notice One curve from the first coin: a constant product with a virtual reserve, so the price starts
///         low and rises with every buy and falls with every sell. Nothing backs the price: it can fall
///         to nearly zero. When the price reaches the graduation price the virtual reserve is dropped and
///         the same contract goes on as an open pool of the money actually paid in and the coins left,
///         with no cap. The price is the same just before and just after graduation.
///
///         Fee on every trade, taken in the reserve token: the platform's share is paid out at once; the
///         creator's share is split by the plan set at launch between up to five wallets and the coin's
///         holders (see FeeBook); the rest stays in the reserve, which deepens the pool for whoever holds.
///
///         Nobody has any power over this contract: no owner, no pause, no upgrade, no fee switch.
contract ClassicMarket is ReentrancyGuard, FeeBook {
    using SafeERC20 for IERC20;

    uint256 public constant SUPPLY = 1_000_000_000e18;
    uint256 public constant VIRTUAL_COINS = 73_000_000e18; // coins that exist only in the curve's arithmetic
    uint256 public constant BPS = 10_000;
    uint256 public constant MAX_FEE_BPS = 200; // 2%

    IERC20 public immutable stable;
    ClassicCoin public immutable coin;
    address public immutable creator;
    address public immutable platform;
    uint256 public immutable virtualStable; // the virtual reserve the curve starts with
    uint256 public immutable feeBps;
    uint256 public immutable creatorBps;
    uint256 public immutable platformBps;

    /// The two sides of the constant product. Before graduation they include the virtual parts.
    uint256 public stableSide;
    uint256 public coinSide;
    bool public graduated;
    /// The creator's part of the fees still held here: owed to the fee wallets and to holders. Not part of the pool.
    uint256 public feesHeld;

    event Bought(address indexed buyer, uint256 stablePaid, uint256 coinsOut);
    event Sold(address indexed seller, uint256 coinsIn, uint256 stableOut);
    event Graduated(uint256 stableInPool, uint256 coinsInPool);

    error Expired();
    error Slippage();
    error ZeroAmount();
    error BadFees();
    error OnlyCoin();

    constructor(
        IERC20 stable_,
        string memory name_,
        string memory symbol_,
        address creator_,
        address platform_,
        ClassicTerms memory t,
        FeePlan memory plan
    ) {
        if (t.feeBps > MAX_FEE_BPS || t.creatorBps + t.platformBps > t.feeBps || t.virtualStable == 0) revert BadFees();
        stable = stable_;
        creator = creator_;
        platform = platform_;
        virtualStable = t.virtualStable;
        feeBps = t.feeBps;
        creatorBps = t.creatorBps;
        platformBps = t.platformBps;
        coin = new ClassicCoin(name_, symbol_, address(this), SUPPLY);
        stableSide = t.virtualStable;
        coinSide = SUPPLY + VIRTUAL_COINS;
        _setFeePlan(plan);
    }

    // ------------------------------------------------------------------ fees and rewards

    /// @notice Called by the coin on every move of coins: the holders' rewards follow the coins.
    function moved(address from, address to, uint256 value, uint256 fromBefore, uint256 toBefore) external {
        if (msg.sender != address(coin)) revert OnlyCoin();
        _coinMoved(from, to, value, fromBefore, toBefore);
    }

    /// @notice Claim your share of the fees that go to holders, in the reserve token.
    function claimRewards() external nonReentrant returns (uint256) {
        return _claimRewards(msg.sender);
    }

    /// @notice Pay every fee wallet what it is still owed. Anyone may call; the money goes to those wallets.
    function payFees() external nonReentrant returns (uint256) {
        return _paySlots(true);
    }

    function _feeToken() internal view override returns (IERC20) {
        return stable;
    }

    function _feeLeft(uint256 amount) internal override {
        feesHeld -= amount;
    }

    function _coinBalance(address holder) internal view override returns (uint256) {
        return coin.balanceOf(holder);
    }

    function _earns(address holder) internal view override returns (bool) {
        return holder != address(this) && holder != address(0);
    }

    // ------------------------------------------------------------------ reading

    /// @notice The price of one whole coin, in stablecoin units scaled by 1e18.
    function price() public view returns (uint256) {
        return Math.mulDiv(stableSide, 1e36, coinSide);
    }

    /// @notice The money this market really holds for its pool (the virtual part is not money).
    function realStable() public view returns (uint256) {
        return graduated ? stableSide : stableSide - virtualStable;
    }

    /// @notice Coins a buyer gets for `stableIn`, and how much of it is actually used. A buy that reaches
    ///         graduation stops there, so it may use less than was offered.
    function quoteBuy(uint256 stableIn) public view returns (uint256 coinsOut, uint256 used, bool reachesGraduation) {
        (coinsOut, used, , reachesGraduation) = _quoteBuy(stableIn);
    }

    /// @notice Stablecoin a seller gets for `coinsIn`, after the fee.
    function quoteSell(uint256 coinsIn) public view returns (uint256 stableOut) {
        (stableOut, , ) = _quoteSell(coinsIn);
    }

    // ------------------------------------------------------------------ trading

    /// @notice Buy with up to `stableIn` of the stablecoin. Only what is used is taken.
    function buy(uint256 stableIn, uint256 minCoinsOut, uint256 deadline) external nonReentrant returns (uint256 coinsOut) {
        if (block.timestamp > deadline) revert Expired();
        if (stableIn == 0) revert ZeroAmount();
        (uint256 out, uint256 used, , ) = _quoteBuy(stableIn);
        if (out == 0) revert ZeroAmount();
        if (out < minCoinsOut) revert Slippage();
        coinsOut = out;

        stable.safeTransferFrom(msg.sender, address(this), used);
        uint256 toCreator = (used * creatorBps) / BPS;
        uint256 toPlatform = (used * platformBps) / BPS;
        // the buyer's price was worked out on the amount after the fee; what is left of the fee after the
        // two payouts stays in the reserve
        stableSide += used - toCreator - toPlatform;
        coinSide -= out;
        _graduateIfReached();
        // booked before the buyer's coins arrive, so this fee goes to those who already hold
        feesHeld += toCreator;
        _bookFee(toCreator);

        IERC20(address(coin)).safeTransfer(msg.sender, out);
        _paySlots(false);
        if (toPlatform > 0) stable.safeTransfer(platform, toPlatform);
        emit Bought(msg.sender, used, out);
    }

    /// @notice Sell `coinsIn` coins back to the market.
    function sell(uint256 coinsIn, uint256 minStableOut, uint256 deadline) external nonReentrant returns (uint256 stableOut) {
        if (block.timestamp > deadline) revert Expired();
        if (coinsIn == 0) revert ZeroAmount();
        (uint256 out, uint256 gross, uint256 newStableSide) = _quoteSell(coinsIn);
        if (out < minStableOut) revert Slippage();
        stableOut = out;

        IERC20(address(coin)).safeTransferFrom(msg.sender, address(this), coinsIn);
        uint256 toCreator = (gross * creatorBps) / BPS;
        uint256 toPlatform = (gross * platformBps) / BPS;
        uint256 fee = (gross * feeBps) / BPS;
        stableSide = newStableSide + (fee - toCreator - toPlatform); // the pool's share of the fee stays
        coinSide += coinsIn;
        feesHeld += toCreator;
        _bookFee(toCreator);

        stable.safeTransfer(msg.sender, out);
        _paySlots(false);
        if (toPlatform > 0) stable.safeTransfer(platform, toPlatform);
        emit Sold(msg.sender, coinsIn, out);
    }

    // ------------------------------------------------------------------ internals

    /// Graduation price = virtualStable / VIRTUAL_COINS. It is reached when
    /// stableSide * VIRTUAL_COINS >= virtualStable * coinSide.
    function _atGraduation(uint256 s, uint256 c) private view returns (bool) {
        return s * VIRTUAL_COINS >= virtualStable * c;
    }

    function _quoteBuy(uint256 stableIn) private view returns (uint256 out, uint256 used, uint256 net, bool reaches) {
        used = stableIn;
        net = stableIn - (stableIn * feeBps) / BPS;
        uint256 k = stableSide * coinSide;
        if (!graduated) {
            // the stable side at which the price equals the graduation price: s^2 = k * virtualStable / VIRTUAL_COINS
            uint256 target = Math.sqrt(Math.mulDiv(k, virtualStable, VIRTUAL_COINS), Math.Rounding.Ceil);
            if (target > stableSide && stableSide + net >= target) {
                reaches = true;
                net = target - stableSide;
                uint256 gross = Math.mulDiv(net, BPS, BPS - feeBps, Math.Rounding.Ceil);
                if (gross < used) used = gross;
            }
        }
        // constant product, rounded against the buyer
        out = coinSide - Math.ceilDiv(k, stableSide + net);
    }

    function _quoteSell(uint256 coinsIn) private view returns (uint256 out, uint256 gross, uint256 newStableSide) {
        uint256 k = stableSide * coinSide;
        newStableSide = Math.ceilDiv(k, coinSide + coinsIn); // rounded against the seller
        gross = stableSide - newStableSide;
        out = gross - (gross * feeBps) / BPS;
    }

    function _graduateIfReached() private {
        if (graduated || !_atGraduation(stableSide, coinSide)) return;
        graduated = true;
        stableSide -= virtualStable; // from here on only money that was really paid in
        coinSide -= VIRTUAL_COINS; // and only coins that really exist
        emit Graduated(stableSide, coinSide);
    }
}
