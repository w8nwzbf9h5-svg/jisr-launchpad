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
interface IClassicPlatform {
    function platformWallet() external view returns (address);
}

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
    /// Who names the platform wallet: the factory that made this market (asked each time, so the wallet
    /// can be changed there), or, for a market deployed on its own, the wallet itself.
    address public immutable platformSource;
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
    /// The platform's part of the fees that could not be paid yet. Not part of the pool.
    uint256 public platformOwed;

    event Bought(address indexed buyer, uint256 stablePaid, uint256 coinsOut);
    event Sold(address indexed seller, uint256 coinsIn, uint256 stableOut);
    event Graduated(uint256 stableInPool, uint256 coinsInPool);
    event PlatformFeesSwept(address indexed wallet, uint256 amount);

    error Expired();
    error Slippage();
    error ZeroAmount();
    error BadFees();
    error OnlyCoin();
    error ShortPayment();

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
        platformSource = platform_;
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
        return _claimRewards(msg.sender, msg.sender);
    }

    /// @notice The same, paid to another address: for a holder whose own address the token refuses to pay.
    function claimRewardsTo(address to) external nonReentrant returns (uint256) {
        return _claimRewards(msg.sender, to);
    }

    /// @notice The wallet that receives the platform's part of the fee now. Zero if it cannot be read.
    function platform() public view returns (address) {
        if (platformSource.code.length == 0) return platformSource;
        // a factory answers with the wallet; any other contract (a multi-signature wallet, say) is the wallet itself
        (bool ok, bytes memory ret) = platformSource.staticcall{gas: 50_000}(abi.encodeCall(IClassicPlatform.platformWallet, ()));
        if (ok && ret.length == 32) {
            uint256 word = abi.decode(ret, (uint256));
            if (word != 0 && word <= type(uint160).max) return address(uint160(word));
        }
        return platformSource;
    }

    /// @notice Pay the platform wallet what it is still owed. Anyone may call; the money goes to that wallet.
    function sweepPlatformFees() external nonReentrant returns (uint256 amount) {
        amount = platformOwed;
        _payPlatform(true);
        amount -= platformOwed;
    }

    /// The platform's part is paid with every trade. If the wallet cannot be paid (the token refuses it,
    /// or it cannot be read) the amount stays owed here and the trade goes through (review finding H-3).
    /// `asked`: a payout somebody asked for, outside a trade; it gets all the gas that is left.
    function _payPlatform(bool asked) private {
        uint256 amount = platformOwed;
        if (amount == 0) return;
        address wallet = platform();
        platformOwed = 0;
        if (asked ? _trySendAll(wallet, amount) : _trySend(wallet, amount)) emit PlatformFeesSwept(wallet, amount);
        else platformOwed = amount;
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
        (coinsOut, used, , reachesGraduation, ) = _quoteBuy(stableIn);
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
        (uint256 out, uint256 used, , , bool early) = _quoteBuy(stableIn);
        if (out == 0) revert ZeroAmount();
        if (out < minCoinsOut) revert Slippage();
        coinsOut = out;
        if (early) _graduate();

        uint256 before = stable.balanceOf(address(this));
        stable.safeTransferFrom(msg.sender, address(this), used);
        if (stable.balanceOf(address(this)) - before < used) revert ShortPayment();
        uint256 toCreator = (used * creatorBps) / BPS;
        uint256 toPlatform = (used * platformBps) / BPS;
        // the buyer's price was worked out on the amount after the fee; what is left of the fee after the
        // two payouts stays in the reserve
        stableSide += used - toCreator - toPlatform;
        coinSide -= out;
        _graduateIfReached();
        feesHeld += toCreator;

        IERC20(address(coin)).safeTransfer(msg.sender, out);
        // Booked after the buyer's coins arrive: the buyer shares in the holders' part of this fee like
        // every other holder, so a wallet holding a speck of dust cannot collect the holders' part of
        // somebody else's large buy (review finding O1). Buying and selling at once still gains nothing:
        // the fee paid is always more than the share that comes back.
        _bookFee(toCreator);
        _paySlots(false);
        platformOwed += toPlatform;
        _payPlatform(false);
        emit Bought(msg.sender, used, out);
    }

    /// @notice Sell `coinsIn` coins back to the market.
    function sell(uint256 coinsIn, uint256 minStableOut, uint256 deadline) external nonReentrant returns (uint256 stableOut) {
        if (block.timestamp > deadline) revert Expired();
        if (coinsIn == 0) revert ZeroAmount();
        (uint256 out, uint256 gross, uint256 newStableSide) = _quoteSell(coinsIn);
        if (out < minStableOut) revert Slippage();
        stableOut = out;

        uint256 toCreator = (gross * creatorBps) / BPS;
        uint256 toPlatform = (gross * platformBps) / BPS;
        uint256 fee = (gross * feeBps) / BPS;
        // booked before the seller's coins leave, for the same reason as on a buy
        feesHeld += toCreator;
        _bookFee(toCreator);
        IERC20(address(coin)).safeTransferFrom(msg.sender, address(this), coinsIn);
        stableSide = newStableSide + (fee - toCreator - toPlatform); // the pool's share of the fee stays
        coinSide += coinsIn;

        stable.safeTransfer(msg.sender, out);
        _paySlots(false);
        platformOwed += toPlatform;
        _payPlatform(false);
        emit Sold(msg.sender, coinsIn, out);
    }

    // ------------------------------------------------------------------ internals

    /// Graduation price = virtualStable / VIRTUAL_COINS. It is reached when
    /// stableSide * VIRTUAL_COINS >= virtualStable * coinSide.
    function _atGraduation(uint256 s, uint256 c) private view returns (bool) {
        return s * VIRTUAL_COINS >= virtualStable * c;
    }

    /// A buy on the market as it stands. `early`: the curve was left a few of the smallest units short of
    /// its end, where a buy capped at those units would get no coins and every buy would be refused. Such
    /// a buy takes the curve as complete and trades on the pool (review finding O2).
    function _quoteBuy(uint256 stableIn) private view returns (uint256 out, uint256 used, uint256 net, bool reaches, bool early) {
        (out, used, net, reaches) = _quoteOn(stableIn, stableSide, coinSide, graduated);
        if (out == 0 && reaches) {
            early = true;
            (out, used, net, reaches) = _quoteOn(stableIn, stableSide - virtualStable, coinSide - VIRTUAL_COINS, true);
        }
    }

    function _quoteOn(uint256 stableIn, uint256 stableSide_, uint256 coinSide_, bool graduated_) private view returns (uint256 out, uint256 used, uint256 net, bool reaches) {
        used = stableIn;
        net = stableIn - (stableIn * feeBps) / BPS;
        uint256 k = stableSide_ * coinSide_;
        if (!graduated_) {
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
        _graduate();
    }

    function _graduate() private {
        graduated = true;
        stableSide -= virtualStable; // from here on only money that was really paid in
        coinSide -= VIRTUAL_COINS; // and only coins that really exist
        emit Graduated(stableSide, coinSide);
    }
}
