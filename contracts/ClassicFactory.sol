// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {Ownable, Ownable2Step} from "@openzeppelin/contracts/access/Ownable2Step.sol";
import {ClassicMarket, ClassicTerms} from "./ClassicMarket.sol";
import {FeePlan} from "./FeeBook.sol";

/// @title ClassicFactory: launches coins on the classic curve option (the pump.fun way, no floor).
/// @notice Every coin gets its own ClassicMarket. The fee is fixed here for good: 1.25% (0.30% the creator's
///         part, 0.50% to the platform wallet, the rest stays in the coin's own pool).
///
///         A coin is paired with one asset, chosen by its creator at launch from the listed assets: a dollar
///         stablecoin, a tokenized stock, another coin. It is priced, traded and paid in that asset. The
///         creator also sets how the creator's part of the fee is split between up to five wallets and the
///         coin's holders.
///
///         The owner of this factory can do one thing: list an asset coins can be paired with, with the
///         virtual reserve its curves start from, and open or close it for new launches. The owner cannot
///         touch any coin, market, pool or fee. The markets themselves have no owner at all.
contract ClassicFactory is Ownable2Step {
    string public constant KIND = "classic";
    uint256 public constant FEE_BPS = 125;
    uint256 public constant CREATOR_BPS = 30;
    uint256 public constant PLATFORM_BPS = 50;
    /// The largest virtual reserve a market's arithmetic can carry (review finding L-2).
    uint256 public constant MAX_VIRTUAL = 1e36;

    /// The first listed asset: the one `createCoin` uses.
    address public immutable stable;
    /// Receives the platform's part of the fee of every classic market. Markets ask for it at each trade.
    address public platformWallet;
    /// The virtual reserve of the first asset, in its base units (4,500 dollars with a dollar stablecoin).
    uint256 public immutable virtualStable;

    struct Pair {
        uint256 virtualReserve; // the virtual reserve every curve in this asset starts with, in its base units
        bool listed;
        bool open; // new coins may be launched with it
    }

    mapping(address token => Pair) public pairs;
    address[] public pairList;
    mapping(address token => address[]) public coinsOfPair;

    address[] public coins;
    mapping(address coin => address market) public marketOf;
    /// A coin's picture, description and links, as a data: or https: address. Kept here: the coin itself is a plain token.
    mapping(address coin => string) public metadataURI;

    event CoinCreated(address indexed creator, address indexed coin, address indexed market, string name, string symbol, string metadataURI);
    event PairListed(address indexed token, uint256 virtualReserve);
    event PairOpened(address indexed token, bool open);
    event PlatformWalletChanged(address indexed wallet);

    error ZeroAddress();
    error BadName();
    error BadStart();
    error BadPair();

    constructor(address stable_, address platformWallet_, uint256 virtualStable_, address owner_) Ownable(owner_) {
        if (stable_ == address(0) || platformWallet_ == address(0)) revert ZeroAddress();
        if (virtualStable_ < 1e3 || virtualStable_ > MAX_VIRTUAL) revert BadStart();
        IERC20Metadata(stable_).decimals(); // reverts if this is not a token
        stable = stable_;
        platformWallet = platformWallet_;
        virtualStable = virtualStable_;
        pairs[stable_] = Pair(virtualStable_, true, true);
        pairList.push(stable_);
        emit PairListed(stable_, virtualStable_);
    }

    /// @notice Change the wallet that receives the platform's part of the fee, on every classic market.
    function setPlatformWallet(address wallet) external onlyOwner {
        if (wallet == address(0)) revert ZeroAddress();
        platformWallet = wallet;
        emit PlatformWalletChanged(wallet);
    }

    /// @notice List an asset coins can be paired with. `virtualReserve` sets where its curves start: a new
    ///         coin is worth about virtualReserve / 1.073 and its curve ends near virtualReserve / 0.073.
    ///         Only plain tokens belong here: no fee on transfer, no changing balances.
    function addPair(address token, uint256 virtualReserve) external onlyOwner {
        if (token == address(0) || pairs[token].listed) revert BadPair();
        if (virtualReserve < 1e3 || virtualReserve > MAX_VIRTUAL) revert BadStart();
        IERC20Metadata(token).decimals();
        pairs[token] = Pair(virtualReserve, true, true);
        pairList.push(token);
        emit PairListed(token, virtualReserve);
    }

    /// @notice Open or close a listed asset for new launches. Coins already launched are not touched.
    function setPairOpen(address token, bool open) external onlyOwner {
        if (!pairs[token].listed) revert BadPair();
        pairs[token].open = open;
        emit PairOpened(token, open);
    }

    /// @notice Launch a coin on the classic curve, paired with the first asset. The caller becomes its creator
    ///         and receives the creator's part of every fee. The creator gets no coins and no special rights.
    function createCoin(string calldata name, string calldata symbol, string calldata metadataURI_)
        external
        returns (address coin, address market)
    {
        FeePlan memory plan = FeePlan(new address[](1), new uint16[](1), 0);
        plan.wallets[0] = msg.sender;
        plan.shares[0] = 10_000;
        return _create(name, symbol, metadataURI_, stable, plan);
    }

    /// @notice Launch a coin paired with a listed asset, with a plan for the creator's part of the fee: up to
    ///         five wallets (the creator, a charity, a team) and the coin's holders, in shares that add up to
    ///         100% (10,000). Holders claim their part in the pair asset.
    function createCoinWith(
        string calldata name,
        string calldata symbol,
        string calldata metadataURI_,
        address pair,
        FeePlan calldata plan
    ) external returns (address coin, address market) {
        return _create(name, symbol, metadataURI_, pair, plan);
    }

    function _create(
        string calldata name,
        string calldata symbol,
        string calldata metadataURI_,
        address pair,
        FeePlan memory plan
    ) private returns (address coin, address market) {
        if (!pairs[pair].open) revert BadPair();
        _checkName(name, symbol, metadataURI_);
        market = address(
            new ClassicMarket(
                IERC20(pair), name, symbol, msg.sender, address(this), ClassicTerms(pairs[pair].virtualReserve, FEE_BPS, CREATOR_BPS, PLATFORM_BPS), plan
            )
        );
        coin = address(ClassicMarket(market).coin());

        coins.push(coin);
        coinsOfPair[pair].push(coin);
        marketOf[coin] = market;
        metadataURI[coin] = metadataURI_;
        emit CoinCreated(msg.sender, coin, market, name, symbol, metadataURI_);
    }

    function _checkName(string calldata name, string calldata symbol, string calldata metadataURI_) private pure {
        uint256 n = bytes(name).length;
        uint256 s = bytes(symbol).length;
        if (n < 2 || n > 32 || s < 2 || s > 10 || bytes(metadataURI_).length > 16_384) revert BadName();
    }

    function coinCount() external view returns (uint256) {
        return coins.length;
    }

    function coinCountOf(address token) external view returns (uint256) {
        return coinsOfPair[token].length;
    }

    function pairCount() external view returns (uint256) {
        return pairList.length;
    }
}
