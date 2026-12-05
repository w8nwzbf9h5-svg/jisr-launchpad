// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {SafeERC20} from "@openzeppelin/contracts/token/ERC20/utils/SafeERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";
import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Initializable} from "@openzeppelin/contracts/proxy/utils/Initializable.sol";
import {FeeBook, FeePlan} from "./FeeBook.sol";

interface ISwapRouter {
    function swapETHForExactTokens(uint256 amountOut, address[] calldata path, address to, uint256 deadline)
        external
        payable
        returns (uint256[] memory amounts);

    function swapExactTokensForETH(
        uint256 amountIn,
        uint256 amountOutMin,
        address[] calldata path,
        address to,
        uint256 deadline
    ) external returns (uint256[] memory amounts);
}

interface IPlatformWallet {
    function platformWallet() external view returns (address);
}

/// The trading fee in force, set on the factory that made this market: the creator's, the launchpad's and the
/// floor reserve's parts, in basis points. The factory never lets their sum pass 2%.
interface IFeeSource {
    function currentFees() external view returns (uint256 creatorBps, uint256 platformBps, uint256 reserveBps);
}

/// @title CoinMarket
/// @notice The only place a launchpad coin is sold and bought back. It holds the coin's reserve.
///         "Stablecoin" below means the factory's reserve token: normally a dollar stablecoin, possibly
///         another plain ERC-20 such as a tokenized stock.
///
///         Pricing is one line over "coins outstanding":
///           - the first 800M coins cost the floor price each (this is the fixed-price sale);
///           - the last 200M cost the floor price plus a premium that grows as they sell out.
///         Every coin that leaves the market puts one floor price into the floor reserve, so the reserve
///         can always buy back every outstanding coin at the floor price. Once the sale has sold out
///         ("graduated") the community fee makes the reserve larger than it needs to be, and the floor
///         price is raised to match. It is never lowered.
///
///         Nobody controls this contract. There is no owner, no upgrade, no pause and no withdrawal.
///         Stablecoins leave only (a) to a seller, by the formula, (b) to the coin's creator, as the
///         1% fee, (c) to the launchpad's platform wallet, as the 2% fee. The two fees are paid out
///         by every trade, as its last step.
/// @dev Deployed as an EIP-1167 minimal proxy of one template. A minimal proxy cannot be upgraded.
contract CoinMarket is Initializable, ReentrancyGuard, FeeBook {
    using SafeERC20 for IERC20;

    uint256 public constant SALE_SUPPLY = 800_000_000e18; // sold at the floor price
    uint256 public constant CURVE_SUPPLY = 200_000_000e18; // sold above the floor price
    uint256 public constant CURVE_MAX = 197_000_000e18; // the curve stops here (about 1.1 million times the sale price)
    /// The curve has two phases (plan 3). Phase one: the first 100M curve coins rise fast, to about 1,009 times the
    /// sale price (a market cap near $100M at a $0.0001 sale price). Phase two: the last 100M coins trade like a
    /// constant-product pool whose depth at the start is about 100M coins times that price (about $10M), so the
    /// price moves slowly. CURVE_VERSION lets a page tell this curve from the earlier one-phase curve.
    uint256 public constant CURVE_VERSION = 3;
    uint256 public constant PHASE_ONE = 100_000_000e18; // curve coins in phase one
    uint256 private constant PHASE_ONE_VIRTUAL = 103_250_000e18; // phase one price: salePrice * (V / (V - s))^2
    uint256 private constant PHASE_ONE_GAP = PHASE_ONE_VIRTUAL - PHASE_ONE; // 3.25M: V - PHASE_ONE
    uint256 private constant PHASE_TWO = CURVE_SUPPLY - PHASE_ONE; // 100M coins, also the pool's virtual coin reserve

    uint256 public constant BPS = 10_000;
    // The fee is set on the factory (1.25% at launch: 0.30% creator, 0.50% launchpad, 0.45% floor reserve)
    // and can never pass 2% in total. These read the fee in force now.
    function FEE_BPS() public view returns (uint256) {
        (uint256 c, uint256 p, uint256 r) = IFeeSource(factory).currentFees();
        return c + p + r;
    }

    function CREATOR_BPS() public view returns (uint256 c) {
        (c,,) = IFeeSource(factory).currentFees();
    }

    function PLATFORM_BPS() public view returns (uint256 p) {
        (, p,) = IFeeSource(factory).currentFees();
    }

    /// Prices are stablecoin base units per whole coin (1e18 coin units), scaled by 1e18.
    uint256 private constant PRICE_SCALE = 1e36;

    IERC20 public stable;
    IERC20 public coin;
    ISwapRouter public router;
    address public wrappedNative;
    address public factory;
    address public creator;

    uint256 public salePrice; // the floor price at launch; fixed for the whole sale
    uint256 public floorPrice; // current floor price; never decreases
    uint256 public floorOut; // coins outstanding from the floor zone, 0..SALE_SUPPLY
    uint256 public curveOut; // coins outstanding from the curve, 0..CURVE_MAX
    uint256 public floorReserve; // backs every outstanding coin at the floor price
    uint256 public premiumReserve; // backs the premium paid on curve coins
    uint256 public creatorFees; // the creator's part of the fees still held here: owed to the fee wallets and to holders
    address public lane; // the factory's batch lane for this reserve token, if any: its coins earn no rewards
    uint256 public platformFees; // owed to the platform wallet
    bool public graduated; // the sale has sold out at least once

    // ---- optional protection (draft proposal, not live) ----
    // A buyer above the sale may set aside part of what they pay. That part buys no coins, does not
    // move the price and is not in either reserve: it is held here in the buyer's name and returned,
    // with no fee, when the buyer sells. Selling some of the coins returns the same share of it.
    uint256 public constant MAX_PROTECT_BPS = 7_000; // at most 70%
    mapping(address => uint256) public protectedOf; // stablecoin held in each wallet's name
    uint256 public protectedTotal; // the sum of protectedOf
    /// Coins each wallet bought with money set aside. They are outside the 2.5% wallet limit: a buyer who
    /// protects part of every buy may hold any number of coins. Selling or moving coins away lowers it.
    mapping(address => uint256) public uncappedOf;

    // ---- launch rules for the creator's own wallet ----
    // The creator's wallet holds 5% of supply at most, protected buys included. It sells nothing for the
    // first 30 days; from then on 3% of the coins it bought here unlocks with each full day, all of them on
    // day 64. Moving coins to another wallet stays blocked until day 64 (the coin enforces that, and the 5%).
    uint256 public constant CREATOR_MAX = 50_000_000e18; // 5% of supply
    uint256 public constant CREATOR_LOCK = 30 days;
    uint256 public constant CREATOR_DAILY_BPS = 300; // 3% a day after the lock
    uint256 public constant CREATOR_VEST = CREATOR_LOCK + 34 days; // 33 days reach 99%, the 34th the rest
    uint256 public launchedAt; // when the coin was launched
    uint256 public creatorBought; // coins the creator's wallet bought here
    uint256 public creatorSold; // and how many of them it has sold back

    struct BuyQuote {
        uint256 fromFloor;
        uint256 fromCurve;
        uint256 floorPart;
        uint256 premiumPart;
        uint256 total;
        uint256 creatorFee;
        uint256 platformFee;
        uint256 communityFee;
    }

    struct SellQuote {
        uint256 fromCurve;
        uint256 fromFloor;
        uint256 floorPart;
        uint256 premiumPart;
        uint256 gross;
        uint256 creatorFee;
        uint256 platformFee;
        uint256 communityFee;
        uint256 net;
    }

    event Bought(address indexed buyer, uint256 coins, uint256 stablePaid, bool paidInNative);
    event Sold(address indexed seller, address indexed to, uint256 coins, uint256 stableOut, bool paidInNative);
    event Graduated(uint256 floorReserve);
    event FloorRaised(uint256 floorPrice);
    event CreatorFeesClaimed(address indexed creator, uint256 amount);
    event PlatformFeesSwept(address indexed platformWallet, uint256 amount);
    event Reinforced(uint256 amount);
    event Protected(address indexed buyer, uint256 amount);
    event Reinjected(address indexed buyer, uint256 coins, uint256 protectedSpent);
    event ProtectionReturned(address indexed holder, address indexed to, uint256 amount);

    error ZeroAmount();
    error Expired();
    error Slippage();
    error SoldOut();
    error NotOutstanding();
    error ShortPayment();
    error RefundFailed();
    error OnlyRouter();
    error NativeNotSupported();
    error BadProtection();
    error NotEnoughProtected();
    error OnlyCoin();
    error CreatorLocked();

    constructor() {
        _disableInitializers();
    }

    function initialize(
        address coin_,
        address stable_,
        address router_,
        address wrappedNative_,
        address creator_,
        uint256 salePrice_,
        address lane_,
        FeePlan calldata plan
    ) external initializer {
        coin = IERC20(coin_);
        stable = IERC20(stable_);
        router = ISwapRouter(router_);
        wrappedNative = wrappedNative_;
        creator = creator_;
        factory = msg.sender;
        salePrice = salePrice_;
        floorPrice = salePrice_;
        launchedAt = block.timestamp;
        lane = lane_;
        _setFeePlan(plan);
    }

    // ------------------------------------------------------------------ buying

    /// @notice Buy exactly `coinsOut` coins with the stablecoin.
    /// @param maxStableIn the most the buyer agrees to pay, fees included
    function buy(uint256 coinsOut, uint256 maxStableIn, uint256 deadline)
        external
        nonReentrant
        returns (uint256 total)
    {
        if (block.timestamp > deadline) revert Expired();
        BuyQuote memory q = _quoteBuy(coinsOut);
        total = q.total;
        if (total > maxStableIn) revert Slippage();

        uint256 before = stable.balanceOf(address(this));
        stable.safeTransferFrom(msg.sender, address(this), total);
        uint256 received = stable.balanceOf(address(this)) - before;
        if (received < total) revert ShortPayment();

        _applyBuy(q, received - total);
        coin.safeTransfer(msg.sender, coinsOut);
        _bookFee(q.creatorFee); // the trader's own coins share in the holders' part of this fee (review finding O1)
        if (msg.sender == creator) creatorBought += coinsOut;
        emit Bought(msg.sender, coinsOut, total, false);
        _payFees();
    }

    /// @notice Re-inject: buy exactly `coinsOut` coins with money this wallet set aside earlier. It is a
    ///         normal buy at the current price, with the normal fee, paid from the wallet's set-aside
    ///         balance instead of a transfer. The coins bought this way are ordinary coins: they count
    ///         toward the wallet limit and carry no protection. What is left set aside stays in the
    ///         wallet's name and still comes back, with no fee, when the wallet sells.
    /// @param maxProtectedIn the most of the set-aside balance the buyer agrees to spend, fees included
    function reinject(uint256 coinsOut, uint256 maxProtectedIn, uint256 deadline)
        external
        nonReentrant
        returns (uint256 total)
    {
        if (block.timestamp > deadline) revert Expired();
        BuyQuote memory q = _quoteBuy(coinsOut);
        total = q.total;
        if (total > maxProtectedIn) revert Slippage();
        uint256 kept = protectedOf[msg.sender];
        if (total > kept) revert NotEnoughProtected();

        // the money is already held here in the wallet's name: it moves from the set-aside total to
        // the reserves and the fees, so what the contract holds still equals what it owes
        protectedOf[msg.sender] = kept - total;
        protectedTotal -= total;
        emit Reinjected(msg.sender, coinsOut, total);

        _applyBuy(q, 0);
        coin.safeTransfer(msg.sender, coinsOut);
        _bookFee(q.creatorFee); // the trader's own coins share in the holders' part of this fee (review finding O1)
        if (msg.sender == creator) creatorBought += coinsOut;
        emit Bought(msg.sender, coinsOut, total, false);
        _payFees();
    }

    /// @notice Buy exactly `coinsOut` coins and set aside `protectBps` of the money (0, 3000, 5000 or
    ///         7000) in the buyer's name. The set-aside part is (base * bps / (10000 - bps)), where base
    ///         is what the coins cost before fees; it buys nothing and comes back when the buyer sells.
    ///         On a buy that takes no coin from the curve there is nothing above the floor to protect,
    ///         so nothing is set aside.
    function buyProtected(uint256 coinsOut, uint256 protectBps, uint256 maxStableIn, uint256 deadline)
        external
        nonReentrant
        returns (uint256 total, uint256 protectedAmount)
    {
        if (block.timestamp > deadline) revert Expired();
        BuyQuote memory q = _quoteBuy(coinsOut);
        (total, protectedAmount) = _withProtection(q, protectBps);
        if (total > maxStableIn) revert Slippage();

        uint256 before = stable.balanceOf(address(this));
        stable.safeTransferFrom(msg.sender, address(this), total);
        uint256 received = stable.balanceOf(address(this)) - before;
        if (received < total) revert ShortPayment();

        if (protectedAmount > 0) {
            // the fees are taken on the whole amount paid, the set-aside part included
            q.total = total;
            (uint256 cb, uint256 pb,) = IFeeSource(factory).currentFees();
            q.creatorFee = (total * cb) / BPS;
            q.platformFee = (total * pb) / BPS;
            q.communityFee = total - q.floorPart - q.premiumPart - protectedAmount - q.creatorFee - q.platformFee;
            protectedOf[msg.sender] += protectedAmount;
            protectedTotal += protectedAmount;
            uncappedOf[msg.sender] += coinsOut;
            emit Protected(msg.sender, protectedAmount);
        }
        _applyBuy(q, received - total);
        coin.safeTransfer(msg.sender, coinsOut);
        _bookFee(q.creatorFee); // the trader's own coins share in the holders' part of this fee (review finding O1)
        if (msg.sender == creator) creatorBought += coinsOut;
        emit Bought(msg.sender, coinsOut, total, false);
        _payFees();
    }

    /// @notice Buy exactly `coinsOut` coins with the chain's native currency (ETH or BNB).
    ///         The native currency is swapped to the stablecoin on the way in; `msg.value` is the most
    ///         the buyer agrees to pay and whatever is not needed is sent straight back.
    function buyWithNative(uint256 coinsOut, uint256 deadline)
        external
        payable
        nonReentrant
        returns (uint256 total, uint256 nativeSpent)
    {
        if (address(router) == address(0)) revert NativeNotSupported();
        BuyQuote memory q = _quoteBuy(coinsOut);
        total = q.total;

        address[] memory path = new address[](2);
        path[0] = wrappedNative;
        path[1] = address(stable);

        uint256 nativeBefore = address(this).balance - msg.value;
        uint256 before = stable.balanceOf(address(this));
        router.swapETHForExactTokens{value: msg.value}(total, path, address(this), deadline);
        uint256 received = stable.balanceOf(address(this)) - before;
        if (received < total) revert ShortPayment();

        _applyBuy(q, received - total);
        coin.safeTransfer(msg.sender, coinsOut);
        _bookFee(q.creatorFee); // the trader's own coins share in the holders' part of this fee (review finding O1)
        if (msg.sender == creator) creatorBought += coinsOut;

        uint256 refund = address(this).balance - nativeBefore;
        nativeSpent = msg.value - refund;
        if (refund > 0) {
            (bool ok,) = msg.sender.call{value: refund}("");
            if (!ok) revert RefundFailed();
        }
        emit Bought(msg.sender, coinsOut, total, true);
        _payFees();
    }

    // ------------------------------------------------------------------ selling

    /// @notice Sell `coinsIn` coins for the stablecoin, paid to `to`.
    function sell(uint256 coinsIn, uint256 minStableOut, address to, uint256 deadline)
        external
        nonReentrant
        returns (uint256 net)
    {
        if (block.timestamp > deadline) revert Expired();
        SellQuote memory q = _quoteSell(coinsIn);
        _creatorSells(coinsIn);
        net = q.net;

        uint256 back = _releaseProtection(msg.sender, coinsIn, to);
        net += back;
        if (net < minStableOut) revert Slippage();
        _bookFee(q.creatorFee); // before the coins leave: the seller's coins share in the holders' part of this fee
        coin.safeTransferFrom(msg.sender, address(this), coinsIn);
        _applySell(q);
        stable.safeTransfer(to, net);
        emit Sold(msg.sender, to, coinsIn, net, false);
        _payFees();
    }

    /// @notice Sell `coinsIn` coins and receive the chain's native currency (ETH or BNB), paid to `to`.
    function sellForNative(uint256 coinsIn, uint256 minNativeOut, address to, uint256 deadline)
        external
        nonReentrant
        returns (uint256 nativeOut)
    {
        if (address(router) == address(0)) revert NativeNotSupported();
        SellQuote memory q = _quoteSell(coinsIn);
        _creatorSells(coinsIn);
        uint256 out = q.net + _releaseProtection(msg.sender, coinsIn, to);

        _bookFee(q.creatorFee); // before the coins leave: the seller's coins share in the holders' part of this fee
        coin.safeTransferFrom(msg.sender, address(this), coinsIn);
        _applySell(q);

        address[] memory path = new address[](2);
        path[0] = address(stable);
        path[1] = wrappedNative;
        stable.forceApprove(address(router), out);
        uint256[] memory amounts = router.swapExactTokensForETH(out, minNativeOut, path, to, deadline);
        stable.forceApprove(address(router), 0);
        nativeOut = amounts[amounts.length - 1];
        emit Sold(msg.sender, to, coinsIn, out, true);
        _payFees();
    }

    /// @notice Called by the coin on every move of coins, with the two balances before the move.
    ///         Coins a wallet sends to another wallet stop counting as bought with protection, and the
    ///         holders' rewards follow the coins.
    function moved(address from, address to, uint256 value, uint256 fromBefore, uint256 toBefore) external {
        if (msg.sender != address(coin)) revert OnlyCoin();
        if (from != address(this) && to != address(this)) _lowerUncapped(from, value, fromBefore);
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

    /// @notice Add `amount` of the reserve token to the creator's part of the fees. It is split by this
    ///         coin's fee plan (wallets and holders) exactly like the fee of a trade. The batch lane sends
    ///         the creator's part of the trades it matches through here; anyone else may give too.
    function addCreatorFees(uint256 amount) external nonReentrant {
        if (amount == 0) revert ZeroAmount();
        uint256 before = stable.balanceOf(address(this));
        stable.safeTransferFrom(msg.sender, address(this), amount);
        if (stable.balanceOf(address(this)) - before < amount) revert ShortPayment();
        creatorFees += amount;
        _bookFee(amount);
    }

    function _feeToken() internal view override returns (IERC20) {
        return stable;
    }

    function _feeLeft(uint256 amount) internal override {
        creatorFees -= amount;
    }

    function _coinBalance(address holder) internal view override returns (uint256) {
        return coin.balanceOf(holder);
    }

    function _earns(address holder) internal view override returns (bool) {
        return holder != address(this) && holder != lane && holder != address(0);
    }

    /// The share of a wallet's uncapped coins that leave it with `value` of its `held` coins.
    function _lowerUncapped(address holder, uint256 value, uint256 held) private {
        uint256 u = uncappedOf[holder];
        if (u == 0) return;
        uncappedOf[holder] = value >= held ? 0 : u - Math.mulDiv(u, value, held, Math.Rounding.Ceil);
    }

    /// @notice Take back everything set aside in your name once you hold no coins of this market,
    ///         for example after moving them to another wallet. Paid to `to`, with no fee.
    function reclaimProtection(address to) external nonReentrant returns (uint256 amount) {
        if (coin.balanceOf(msg.sender) != 0) revert NotOutstanding();
        amount = protectedOf[msg.sender];
        if (amount == 0) revert ZeroAmount();
        protectedOf[msg.sender] = 0;
        uncappedOf[msg.sender] = 0;
        protectedTotal -= amount;
        stable.safeTransfer(to, amount);
        emit ProtectionReturned(msg.sender, to, amount);
    }

    // ------------------------------------------------------------------ fees

    // Every trade pays the fees out as its last step (see _payFees). The two functions below are for a
    // payout that could not be made at that moment: once the cause is gone, anyone may send it.

    /// @notice Pay the creator the 1% fees still held here. Anyone may call; the money goes to the creator.
    function claimCreatorFees() external nonReentrant returns (uint256 amount) {
        amount = _paySlots(true);
    }

    /// @notice Pay the launchpad the 2% fees still held here. Anyone may call; the money goes to the
    ///         platform wallet set on the factory. This is the only wallet the launchpad team controls.
    function sweepPlatformFees() external nonReentrant returns (uint256 amount) {
        address wallet = IPlatformWallet(factory).platformWallet();
        amount = platformFees;
        platformFees = 0;
        stable.safeTransfer(wallet, amount);
        emit PlatformFeesSwept(wallet, amount);
    }

    /// @notice Add any stablecoin sent to this contract by mistake, or as a gift, to the floor reserve.
    ///         It can only make the reserve larger.
    function reinforce() external nonReentrant returns (uint256 amount) {
        uint256 accounted = floorReserve + premiumReserve + creatorFees + platformFees + protectedTotal;
        uint256 balance = stable.balanceOf(address(this));
        if (balance > accounted) {
            amount = balance - accounted;
            floorReserve += amount;
            _raiseFloor();
            emit Reinforced(amount);
        }
    }

    // ------------------------------------------------------------------ views

    function quoteBuy(uint256 coinsOut) external view returns (BuyQuote memory) {
        return _quoteBuy(coinsOut);
    }

    function quoteSell(uint256 coinsIn) external view returns (SellQuote memory) {
        return _quoteSell(coinsIn);
    }

    /// @notice What a protected buy of `coinsOut` costs in total, and how much of it is set aside.
    function quoteBuyProtected(uint256 coinsOut, uint256 protectBps) external view returns (uint256 total, uint256 protectedAmount) {
        return _withProtection(_quoteBuy(coinsOut), protectBps);
    }

    /// @notice What `holder` gets back from the set-aside money on selling `coinsIn` of their coins now.
    function protectionReturnFor(address holder, uint256 coinsIn) public view returns (uint256) {
        uint256 held = coin.balanceOf(holder);
        uint256 kept = protectedOf[holder];
        if (kept == 0 || held == 0) return 0;
        if (coinsIn >= held) return kept;
        return Math.mulDiv(kept, coinsIn, held);
    }

    /// @notice Coins held outside the market.
    function outstanding() public view returns (uint256) {
        return floorOut + curveOut;
    }

    /// @notice Price of the next coin, before fees.
    function currentPrice() external view returns (uint256) {
        if (curveOut == 0) return floorPrice;
        uint256 scaled;
        if (curveOut <= PHASE_ONE) {
            uint256 left = PHASE_ONE_VIRTUAL - curveOut;
            scaled = Math.mulDiv(Math.mulDiv(salePrice, PHASE_ONE_VIRTUAL, left), PHASE_ONE_VIRTUAL, left);
        } else {
            uint256 left = CURVE_SUPPLY - curveOut; // coins left in the phase-two pool
            uint256 start = Math.mulDiv(Math.mulDiv(salePrice, PHASE_ONE_VIRTUAL, PHASE_ONE_GAP), PHASE_ONE_VIRTUAL, PHASE_ONE_GAP);
            scaled = Math.mulDiv(Math.mulDiv(start, PHASE_TWO, left), PHASE_TWO, left);
        }
        return floorPrice + scaled - salePrice;
    }

    /// @notice Stablecoin needed to buy back every outstanding coin at the floor price.
    function floorLiability() public view returns (uint256) {
        return Math.mulDiv(outstanding(), floorPrice, PRICE_SCALE, Math.Rounding.Ceil);
    }

    // ------------------------------------------------------------------ internals

    function _withProtection(BuyQuote memory q, uint256 bps) private view returns (uint256 total, uint256 kept) {
        if (bps != 0 && bps != 3_000 && bps != 5_000 && bps != MAX_PROTECT_BPS) revert BadProtection();
        if (bps == 0 || q.fromCurve == 0) return (q.total, 0);
        uint256 base = q.floorPart + q.premiumPart;
        kept = Math.mulDiv(base, bps, BPS - bps);
        total = Math.mulDiv(base + kept, BPS, BPS - FEE_BPS(), Math.Rounding.Ceil);
    }

    /// @notice How many of the coins the creator bought may have been sold by now:
    ///         none in the first 30 days, then 3% more with each full day, and no limit from day 64 on.
    function creatorUnlocked() public view returns (uint256) {
        uint256 elapsed = block.timestamp - launchedAt;
        if (elapsed < CREATOR_LOCK) return 0;
        if (elapsed >= CREATOR_VEST) return type(uint256).max;
        uint256 bps = ((elapsed - CREATOR_LOCK) / 1 days) * CREATOR_DAILY_BPS;
        return Math.mulDiv(creatorBought, bps > BPS ? BPS : bps, BPS);
    }

    /// @notice When the creator's wallet may move coins to another wallet (day 64).
    function creatorFreeAt() external view returns (uint256) {
        return launchedAt + CREATOR_VEST;
    }

    function _creatorSells(uint256 coinsIn) private {
        if (msg.sender != creator) return;
        if (block.timestamp - launchedAt < CREATOR_VEST && creatorSold + coinsIn > creatorUnlocked()) revert CreatorLocked();
        creatorSold += coinsIn;
    }

    /// Hand back the seller's share of the money set aside in their name: the same share as the
    /// coins they sell out of the coins they hold. Selling everything returns all of it.
    function _releaseProtection(address holder, uint256 coinsIn, address to) private returns (uint256 back) {
        _lowerUncapped(holder, coinsIn, coin.balanceOf(holder));
        back = protectionReturnFor(holder, coinsIn);
        if (back == 0) return 0;
        protectedOf[holder] -= back;
        protectedTotal -= back;
        emit ProtectionReturned(holder, to, back);
    }

    function _floorValue(uint256 coins, Math.Rounding rounding) private view returns (uint256) {
        return Math.mulDiv(coins, floorPrice, PRICE_SCALE, rounding);
    }

    /// Total premium held when `s` curve coins are outstanding (the money paid above the sale price).
    /// Phase one: salePrice * s^2 / (V - s). Phase two, with t = s - PHASE_ONE coins out of the pool:
    /// premium(PHASE_ONE) + start * PHASE_TWO * t / (PHASE_TWO - t) - salePrice * t, where start is the price
    /// where phase one ends; the middle term is what a constant-product pool charges for t coins.
    function _premium(uint256 s, Math.Rounding rounding) private view returns (uint256) {
        if (s == 0) return 0;
        if (s <= PHASE_ONE) return Math.mulDiv(Math.mulDiv(s, s, PHASE_ONE_VIRTUAL - s, rounding), salePrice, PRICE_SCALE, rounding);
        uint256 t = s - PHASE_ONE;
        uint256 first = Math.mulDiv(Math.mulDiv(PHASE_ONE, PHASE_ONE, PHASE_ONE_GAP, rounding), salePrice, PRICE_SCALE, rounding);
        // start * PHASE_TWO * t / (PHASE_TWO - t), with start = salePrice * V^2 / GAP^2, kept in coins first for precision
        uint256 pool = Math.mulDiv(Math.mulDiv(Math.mulDiv(t, PHASE_TWO, PHASE_TWO - t, rounding), PHASE_ONE_VIRTUAL, PHASE_ONE_GAP, rounding), PHASE_ONE_VIRTUAL, PHASE_ONE_GAP, rounding);
        Math.Rounding other = rounding == Math.Rounding.Ceil ? Math.Rounding.Floor : Math.Rounding.Ceil;
        return first + Math.mulDiv(pool, salePrice, PRICE_SCALE, rounding) - Math.mulDiv(t, salePrice, PRICE_SCALE, other);
    }

    function _quoteBuy(uint256 coinsOut) private view returns (BuyQuote memory q) {
        if (coinsOut == 0) revert ZeroAmount();
        q.fromFloor = Math.min(coinsOut, SALE_SUPPLY - floorOut);
        q.fromCurve = coinsOut - q.fromFloor;
        if (curveOut + q.fromCurve > CURVE_MAX) revert SoldOut();

        // Every coin, sale or curve, pays one floor price into the floor reserve. Rounded up.
        q.floorPart = _floorValue(coinsOut, Math.Rounding.Ceil);
        if (q.fromCurve > 0) {
            q.premiumPart =
                _premium(curveOut + q.fromCurve, Math.Rounding.Ceil) - _premium(curveOut, Math.Rounding.Floor);
        }
        uint256 base = q.floorPart + q.premiumPart;
        (uint256 cb, uint256 pb, uint256 rb) = IFeeSource(factory).currentFees();
        q.total = Math.mulDiv(base, BPS, BPS - (cb + pb + rb), Math.Rounding.Ceil);
        q.creatorFee = (q.total * cb) / BPS;
        q.platformFee = (q.total * pb) / BPS;
        q.communityFee = q.total - base - q.creatorFee - q.platformFee;
    }

    function _quoteSell(uint256 coinsIn) private view returns (SellQuote memory q) {
        if (coinsIn == 0) revert ZeroAmount();
        q.fromCurve = Math.min(coinsIn, curveOut);
        q.fromFloor = coinsIn - q.fromCurve;
        if (q.fromFloor > floorOut) revert NotOutstanding();

        // Rounded down, so rounding always favours the reserve.
        q.floorPart = _floorValue(coinsIn, Math.Rounding.Floor);
        if (q.fromCurve > 0) {
            uint256 high = _premium(curveOut, Math.Rounding.Floor);
            uint256 low = _premium(curveOut - q.fromCurve, Math.Rounding.Ceil);
            q.premiumPart = high > low ? high - low : 0;
            if (q.premiumPart > premiumReserve) q.premiumPart = premiumReserve;
        }
        q.gross = q.floorPart + q.premiumPart;
        (uint256 cb, uint256 pb, uint256 rb) = IFeeSource(factory).currentFees();
        q.creatorFee = (q.gross * cb) / BPS;
        q.platformFee = (q.gross * pb) / BPS;
        q.communityFee = (q.gross * rb) / BPS;
        q.net = q.gross - q.creatorFee - q.platformFee - q.communityFee;
    }

    function _applyBuy(BuyQuote memory q, uint256 surplus) private {
        floorOut += q.fromFloor;
        curveOut += q.fromCurve;
        floorReserve += q.floorPart + q.communityFee + surplus;
        premiumReserve += q.premiumPart;
        creatorFees += q.creatorFee; // split by the fee plan once the buyer's coins have arrived (see _bookFee calls)
        platformFees += q.platformFee;
        if (!graduated && floorOut == SALE_SUPPLY) {
            graduated = true;
            emit Graduated(floorReserve);
        }
        _raiseFloor();
    }

    function _applySell(SellQuote memory q) private {
        curveOut -= q.fromCurve;
        floorOut -= q.fromFloor;
        floorReserve = floorReserve - q.floorPart + q.communityFee;
        premiumReserve -= q.premiumPart;
        creatorFees += q.creatorFee; // split by the fee plan before the seller's coins left (see _bookFee calls)
        platformFees += q.platformFee;
        _raiseFloor();
    }

    /// Pay out the fees collected so far, as the last step of every trade: the creator's 1% to the
    /// creator, the launchpad's 2% to the platform wallet. Nobody has to call anything.
    ///
    /// A payout that cannot be made never stops the trade. If the stablecoin refuses the transfer
    /// (for example because its issuer has blocked the receiving wallet) or uses more gas than
    /// PAYOUT_GAS, the amount stays recorded in this contract and is paid by the next trade, or by
    /// claimCreatorFees / sweepPlatformFees, which anyone may call.
    function _payFees() private {
        _paySlots(false);
        uint256 amount = platformFees;
        if (amount != 0) {
            address wallet = IPlatformWallet(factory).platformWallet();
            platformFees = 0;
            if (_trySend(wallet, amount)) emit PlatformFeesSwept(wallet, amount);
            else platformFees = amount;
        }
    }

    /// Raise the floor price to what the floor reserve can pay for every outstanding coin.
    /// While coins have been sold back (fewer than SALE_SUPPLY outstanding) the reserve is spread
    /// over the full SALE_SUPPLY, so a nearly empty market cannot produce a runaway floor.
    function _raiseFloor() private {
        if (!graduated) return;
        uint256 coins = floorOut + curveOut;
        if (coins < SALE_SUPPLY) coins = SALE_SUPPLY;
        uint256 price = Math.mulDiv(floorReserve, PRICE_SCALE, coins);
        if (price > floorPrice) {
            floorPrice = price;
            emit FloorRaised(price);
        }
    }

    /// Native currency is accepted only as a refund from the swap router.
    receive() external payable {
        if (msg.sender != address(router)) revert OnlyRouter();
    }
}
