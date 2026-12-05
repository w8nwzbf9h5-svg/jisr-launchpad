// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {IERC20Metadata} from "@openzeppelin/contracts/token/ERC20/extensions/IERC20Metadata.sol";
import {ClassicMarket} from "./ClassicMarket.sol";

/// @title ClassicFactory: launches coins on the classic curve option (the pump.fun way, no floor).
/// @notice Every coin gets its own ClassicMarket with the same terms, fixed here for good: the reserve token,
///         the virtual reserve the curve starts with, and the fee (1.25%: 0.30% to the creator, 0.50% to
///         the platform wallet, the rest stays in the coin's own pool).
///         Nobody has any power over this factory or its markets: no owner, no pause, no upgrade, no fee switch.
contract ClassicFactory {
    string public constant KIND = "classic";
    uint256 public constant FEE_BPS = 125;
    uint256 public constant CREATOR_BPS = 30;
    uint256 public constant PLATFORM_BPS = 50;

    address public immutable stable;
    address public immutable platformWallet;
    /// The virtual reserve every curve starts with, in reserve-token base units (4,500 dollars with a dollar stablecoin).
    uint256 public immutable virtualStable;

    address[] public coins;
    mapping(address coin => address market) public marketOf;
    /// A coin's picture, description and links, as a data: or https: address. Kept here: the coin itself is a plain token.
    mapping(address coin => string) public metadataURI;

    event CoinCreated(address indexed creator, address indexed coin, address indexed market, string name, string symbol, string metadataURI);

    error ZeroAddress();
    error BadName();
    error BadStart();

    constructor(address stable_, address platformWallet_, uint256 virtualStable_) {
        if (stable_ == address(0) || platformWallet_ == address(0)) revert ZeroAddress();
        if (virtualStable_ < 1e3 || virtualStable_ > 1e40) revert BadStart();
        IERC20Metadata(stable_).decimals(); // reverts if this is not a token
        stable = stable_;
        platformWallet = platformWallet_;
        virtualStable = virtualStable_;
    }

    /// @notice Launch a coin on the classic curve. The caller becomes its creator and receives 0.30% of every trade.
    ///         The creator gets no coins and no special rights.
    function createCoin(string calldata name, string calldata symbol, string calldata metadataURI_)
        external
        returns (address coin, address market)
    {
        uint256 n = bytes(name).length;
        uint256 s = bytes(symbol).length;
        if (n < 2 || n > 32 || s < 2 || s > 10 || bytes(metadataURI_).length > 16_384) revert BadName();

        ClassicMarket m = new ClassicMarket(IERC20(stable), name, symbol, msg.sender, platformWallet, virtualStable, FEE_BPS, CREATOR_BPS, PLATFORM_BPS);
        market = address(m);
        coin = address(m.coin());

        coins.push(coin);
        marketOf[coin] = market;
        metadataURI[coin] = metadataURI_;
        emit CoinCreated(msg.sender, coin, market, name, symbol, metadataURI_);
    }

    function coinCount() external view returns (uint256) {
        return coins.length;
    }
}
