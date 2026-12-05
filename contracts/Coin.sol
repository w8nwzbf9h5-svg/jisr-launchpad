// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {ERC20Upgradeable} from "@openzeppelin/contracts-upgradeable/token/ERC20/ERC20Upgradeable.sol";

/// The market answers how many coins a wallet bought with protection (plan 2): those are not counted
/// against the 2.5% limit. It is told when a wallet moves coins to another wallet.
interface IProtectedCap {
    function uncappedOf(address holder) external view returns (uint256);
    function moved(address from, address to, uint256 value, uint256 fromBefore, uint256 toBefore) external;
    function creator() external view returns (address);
    function creatorFreeAt() external view returns (uint256);
}

/// The factory that launches the coin names its batch lane.
/// @title Coin
/// @notice Fixed-supply launchpad coin. The whole supply is minted once to its market.
///         There is no owner, no further minting, no pause, no blacklist and no fee switch.
///         One wallet can hold at most 2.5% of supply, plus whatever it bought with protection (plan 2);
///         the market is the only other exception.
///         Launch rules for the creator's wallet: at most 5% of supply, and no coins moved to another
///         wallet until day 64 after launch (selling back to the market is limited by the market:
///         nothing for 30 days, then 3% of what was bought each day, all of it on day 64).
/// @dev Deployed as an EIP-1167 minimal proxy of one template. A minimal proxy cannot be upgraded.
contract Coin is ERC20Upgradeable {
    uint256 public constant TOTAL_SUPPLY = 1_000_000_000e18;
    uint256 public constant MAX_WALLET = 25_000_000e18; // 2.5% of supply
    uint256 public constant CREATOR_MAX = 50_000_000e18; // 5% of supply, the creator's wallet

    address public market;
    string public metadataURI;
    address public creator;
    uint256 public creatorFreeAt; // from then on the creator's wallet may move coins to another wallet
    mapping(address => uint256) public boughtInBlock; // the block of each wallet's latest buy from the market
    address public lane; // the factory's batch lane: it holds a batch's coins for a moment, so the wallet limit does not apply to it

    error WalletLimit();
    error CreatorCap();
    error CreatorLocked();
    error SameBlock();

    constructor() {
        _disableInitializers();
    }

    function initialize(
        string calldata name_,
        string calldata symbol_,
        string calldata metadataURI_,
        address market_,
        address lane_
    ) external initializer {
        __ERC20_init(name_, symbol_);
        market = market_;
        metadataURI = metadataURI_;
        creator = IProtectedCap(market_).creator();
        creatorFreeAt = IProtectedCap(market_).creatorFreeAt();
        lane = lane_;
        _mint(market_, TOTAL_SUPPLY);
    }

    function _update(address from, address to, uint256 value) internal override {
        if (from == creator && to != market && block.timestamp < creatorFreeAt) revert CreatorLocked();
        // a wallet sells or sends nothing in the block it bought in (the back leg of a sandwich, R-20)
        if (from == market) { if (to != address(0)) boughtInBlock[to] = block.number; }
        else if (from != address(0) && boughtInBlock[from] == block.number) revert SameBlock();
        uint256 before = from == address(0) ? 0 : balanceOf(from);
        uint256 toBefore = to == address(0) ? 0 : balanceOf(to);
        super._update(from, to, value);
        // the market follows every move: coins sent from one wallet to another no longer count as bought
        // with protection, and the holders' rewards follow the coins
        if (from != address(0)) IProtectedCap(market).moved(from, to, value, before, toBefore);
        if (to == creator && balanceOf(to) > CREATOR_MAX) revert CreatorCap();
        if (to != market && to != lane && to != address(0) && balanceOf(to) > MAX_WALLET && balanceOf(to) > MAX_WALLET + IProtectedCap(market).uncappedOf(to)) revert WalletLimit();
    }
}
