// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {Clones} from "@openzeppelin/contracts/proxy/Clones.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Coin} from "./Coin.sol";
import {CoinMarket} from "./CoinMarket.sol";
import {BatchLane} from "./periphery/BatchLane.sol";

interface IWrappedNativeSource {
    function WETH() external view returns (address);
}

/// @title LaunchpadFactory
/// @notice Launches coins. Every coin gets the same two contracts, a Coin and a CoinMarket, from fixed
///         templates. The reserve token, the swap router and the sale price are set once at deployment.
///
///         The reserve token (`stable`) is what coins are priced, bought and bought back in. It is normally
///         a dollar stablecoin. It can be any plain ERC-20, for example a tokenized stock; the floor is then
///         a number of those tokens, so its dollar value moves with them. Tokens that charge a fee on
///         transfer, rebase, or restrict who may hold them are not supported.
///
///         The swap router is optional. Without one, coins trade in the reserve token only and the
///         native-currency functions are switched off.
///
///         The owner of this factory can do two things: choose the platform wallet that receives the launchpad's
///         part of the fee, and set the trading fee (its creator, launchpad and floor-reserve parts), including a
///         time-limited promotional fee. The total fee can never pass MAX_FEE_BPS (2%). The owner cannot pause
///         or freeze anything, cannot touch any coin, market or reserve, and cannot change any contract's code:
///         a security fix ships as a new factory, and holders of the old one can always sell to its floor.
contract LaunchpadFactory is Ownable2Step {
    address public immutable coinTemplate;
    address public immutable batchLane; // the optional fair lane: trade any coin of this factory in batches
    address public immutable marketTemplate;
    address public immutable stable;
    address public immutable router;
    address public immutable wrappedNative;
    /// What the whole 1,000,000,000 supply is worth at the sale price, in reserve-token base units.
    /// For a dollar stablecoin with 6 decimals and a $100,000 market cap this is 100_000e6.
    uint256 public immutable saleMarketCap;
    /// Sale price of every coin, in the market's price format: saleMarketCap / 1e9 coins, scaled by 1e18.
    uint256 public immutable salePrice;

    address public platformWallet;

    /// The highest the total trading fee can ever be: 2%. Fixed in the code.
    uint256 public constant MAX_FEE_BPS = 200;
    /// The longest one promotion can run.
    uint256 public constant MAX_PROMOTION = 90 days;

    struct Fees {
        uint16 creatorBps;
        uint16 platformBps;
        uint16 reserveBps;
    }

    /// The fee outside promotions: 1.25% at launch, the same as pump.fun.
    Fees public baseFees = Fees(30, 50, 45);
    /// A promotional fee and the time it ends; used instead of baseFees until then.
    Fees public promotionFees;
    uint256 public promotionEnds;

    address[] public coins;
    mapping(address coin => address market) public marketOf;

    event CoinCreated(address indexed creator, address indexed coin, address indexed market, string name, string symbol, string metadataURI);
    event PlatformWalletChanged(address indexed previousWallet, address indexed newWallet);
    event FeesChanged(uint256 creatorBps, uint256 platformBps, uint256 reserveBps);
    event PromotionSet(uint256 creatorBps, uint256 platformBps, uint256 reserveBps, uint256 ends);

    error ZeroAddress();
    error BadName();
    error BadMarketCap();
    error FeeTooHigh();
    error BadPromotion();

    /// @param stable_ the reserve token
    /// @param router_ a Uniswap V2 style router with native/reserve-token liquidity, or address(0) for none
    /// @param platformWallet_ receives the launchpad's 2% fee
    /// @param owner_ may change the platform wallet and nothing else
    /// @param saleMarketCap_ value of the whole supply at the sale price, in reserve-token base units
    constructor(address stable_, address router_, address platformWallet_, address owner_, uint256 saleMarketCap_)
        Ownable(owner_)
    {
        if (stable_ == address(0) || platformWallet_ == address(0)) revert ZeroAddress();
        if (saleMarketCap_ < 1e6 || saleMarketCap_ > 1e40) revert BadMarketCap();
        IERC20Metadata(stable_).decimals(); // reverts if this is not a token
        stable = stable_;
        router = router_;
        wrappedNative = router_ == address(0) ? address(0) : IWrappedNativeSource(router_).WETH();
        saleMarketCap = saleMarketCap_;
        salePrice = saleMarketCap_ * 1e9;
        platformWallet = platformWallet_;
        coinTemplate = address(new Coin());
        marketTemplate = address(new CoinMarket());
        batchLane = address(new BatchLane(stable_));
    }

    /// @notice Launch a coin. The caller becomes its creator and receives the creator's part of the fee (0.30% at launch).
    ///         The creator gets no coins and no special rights.
    function createCoin(string calldata name, string calldata symbol, string calldata metadataURI)
        external
        returns (address coin, address market)
    {
        uint256 n = bytes(name).length;
        uint256 s = bytes(symbol).length;
        if (n < 2 || n > 32 || s < 2 || s > 10 || bytes(metadataURI).length > 16_384) revert BadName();

        coin = Clones.clone(coinTemplate);
        market = Clones.clone(marketTemplate);
        CoinMarket(payable(market)).initialize(coin, stable, router, wrappedNative, msg.sender, salePrice);
        Coin(coin).initialize(name, symbol, metadataURI, market);

        coins.push(coin);
        marketOf[coin] = market;
        emit CoinCreated(msg.sender, coin, market, name, symbol, metadataURI);
    }

    /// @notice Change the wallet that receives the launchpad's part of the fee.
    function setPlatformWallet(address newWallet) external onlyOwner {
        if (newWallet == address(0)) revert ZeroAddress();
        emit PlatformWalletChanged(platformWallet, newWallet);
        platformWallet = newWallet;
    }

    /// @notice Set the trading fee outside promotions. The total can never pass 2%.
    function setFees(uint16 creatorBps, uint16 platformBps, uint16 reserveBps) external onlyOwner {
        if (uint256(creatorBps) + platformBps + reserveBps > MAX_FEE_BPS) revert FeeTooHigh();
        baseFees = Fees(creatorBps, platformBps, reserveBps);
        emit FeesChanged(creatorBps, platformBps, reserveBps);
    }

    /// @notice Run a promotional fee until `ends` (at most 90 days from now). `ends` in the past ends it now.
    function setPromotion(uint16 creatorBps, uint16 platformBps, uint16 reserveBps, uint256 ends) external onlyOwner {
        if (uint256(creatorBps) + platformBps + reserveBps > MAX_FEE_BPS) revert FeeTooHigh();
        if (ends > block.timestamp + MAX_PROMOTION) revert BadPromotion();
        promotionFees = Fees(creatorBps, platformBps, reserveBps);
        promotionEnds = ends;
        emit PromotionSet(creatorBps, platformBps, reserveBps, ends);
    }

    /// @notice The fee in force now, read by every market of this factory on every trade.
    function currentFees() external view returns (uint256 creatorBps, uint256 platformBps, uint256 reserveBps) {
        Fees memory f = block.timestamp < promotionEnds ? promotionFees : baseFees;
        return (f.creatorBps, f.platformBps, f.reserveBps);
    }

    function coinCount() external view returns (uint256) {
        return coins.length;
    }
}
