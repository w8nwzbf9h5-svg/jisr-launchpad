// SPDX-License-Identifier: UNLICENSED
// Copyright (c) 2026 Jisr Launchpad. All rights reserved. See the LICENSE file.
pragma solidity 0.8.26;

import {IERC20} from "@openzeppelin/contracts/token/ERC20/IERC20.sol";
import {Math} from "@openzeppelin/contracts/utils/math/Math.sol";

/// The plan for the creator's part of the fee: who is paid, in shares that add up to 10,000 (100%).
struct FeePlan {
    address[] wallets; // up to five
    uint16[] shares; // one for each wallet, in hundredths of a percent
    uint16 holdersShare; // the coin's holders, claimed in the pair asset
}

/// @title FeeBook: who receives the creator's part of the trading fee, and what each has been paid.
/// @notice Used by both market kinds. The creator's part of every fee is split by a plan set at launch:
///         up to five wallets (the creator, a charity, a team) and the coin's holders, in shares that add
///         up to 100%.
///
///         Wallets are paid as the last step of every trade. A payout that cannot be made at that moment
///         stays recorded as owed and is paid by the next trade, or when anyone calls for it. For each
///         wallet the contract keeps what it has been paid and what it is still owed, for anyone to read.
///
///         A wallet may hand its right to another wallet (moveFeeRight), or give part of its share to
///         another wallet or to the holders (giveFeeShare). Nobody can take a share from somebody else.
///
///         The holders' part is shared between the coins held in wallets at the moment a fee comes in,
///         and is claimed by each holder (claimRewards), in the market's reserve token: the asset the
///         coin is paired with. Coins held by the market itself earn nothing.
abstract contract FeeBook {
    uint256 public constant MAX_FEE_SLOTS = 5;
    uint256 private constant FULL = 10_000;
    uint256 private constant ACC = 1e30;
    /// Rewards wait until at least one whole coin is held by wallets, so a speck of dust cannot take them.
    uint256 private constant MIN_REWARD_COINS = 1e18;
    /// Gas given to each fee payout made as part of a trade. A plain token transfer needs far less.
    uint256 private constant PAYOUT_GAS = 200_000;

    struct FeeSlot {
        address wallet; // who is paid
        uint16 share; // of the creator's part of the fee, in hundredths of a percent
        uint256 owed; // recorded and not yet paid
        uint256 paid; // paid to this slot so far
    }

    FeeSlot[] public feeSlots;
    /// The holders' share of the creator's part of the fee, in hundredths of a percent.
    uint16 public holdersShare;

    uint256 public rewardPerCoin; // scaled by 1e30
    uint256 public rewardCoins; // coins held by wallets: the coins that earn
    uint256 public rewardsParked; // came in while no wallet held a coin; shared with the next fee
    uint256 public rewardsEarned; // everything ever given to holders
    uint256 public rewardsClaimed;
    mapping(address holder => uint256) public rewardDebt;
    mapping(address holder => uint256) public rewardOwed;
    mapping(address holder => uint256) public rewardPaid;

    event FeePaid(uint256 indexed slot, address indexed wallet, uint256 amount);
    event FeeRightMoved(uint256 indexed slot, address indexed from, address indexed to);
    event FeeShareGiven(uint256 indexed slot, address indexed to, uint256 share);
    event RewardPaid(address indexed holder, uint256 amount);

    error BadFeePlan();
    error NotFeeOwner();
    error PayoutFailed();

    // ------------------------------------------------------------------ what a market provides

    /// The token fees are paid in: the market's reserve token.
    function _feeToken() internal view virtual returns (IERC20);

    /// Called after `amount` of the fee token has left this contract as a fee or a reward.
    function _feeLeft(uint256 amount) internal virtual;

    function _coinBalance(address holder) internal view virtual returns (uint256);

    /// False for the market itself and any address whose coins are not in a holder's hands.
    function _earns(address holder) internal view virtual returns (bool);

    // ------------------------------------------------------------------ reading

    function feeSlotCount() external view returns (uint256) {
        return feeSlots.length;
    }

    /// @notice What `holder` could claim now.
    function rewardsOf(address holder) public view returns (uint256) {
        if (!_earns(holder)) return rewardOwed[holder];
        return rewardOwed[holder] + Math.mulDiv(_coinBalance(holder), rewardPerCoin, ACC) - rewardDebt[holder];
    }

    // ------------------------------------------------------------------ the owners of a share

    /// @notice Hand the right to a slot's fees, with anything it is still owed, to another wallet.
    function moveFeeRight(uint256 slot, address to) external {
        FeeSlot storage s = feeSlots[slot];
        if (msg.sender != s.wallet) revert NotFeeOwner();
        if (to == address(0)) revert BadFeePlan();
        emit FeeRightMoved(slot, s.wallet, to);
        s.wallet = to;
    }

    /// @notice Give `share` of a slot's share away for good: to another wallet, or to the holders when
    ///         `to` is the zero address. It cannot be taken back.
    function giveFeeShare(uint256 slot, address to, uint16 share) external {
        FeeSlot storage s = feeSlots[slot];
        if (msg.sender != s.wallet) revert NotFeeOwner();
        if (share == 0 || share > s.share || to == s.wallet) revert BadFeePlan();
        s.share -= share;
        if (to == address(0)) {
            holdersShare += share;
        } else {
            uint256 n = feeSlots.length;
            uint256 i;
            for (; i < n; i++) if (feeSlots[i].wallet == to) break;
            if (i < n) feeSlots[i].share += share;
            else if (n < MAX_FEE_SLOTS) feeSlots.push(FeeSlot(to, share, 0, 0));
            else revert BadFeePlan();
        }
        emit FeeShareGiven(slot, to, share);
    }

    // ------------------------------------------------------------------ internals

    function _setFeePlan(FeePlan memory plan) internal {
        uint256 n = plan.wallets.length;
        if (n != plan.shares.length || n > MAX_FEE_SLOTS) revert BadFeePlan();
        uint256 sum = plan.holdersShare;
        for (uint256 i; i < n; i++) {
            if (plan.wallets[i] == address(0) || plan.shares[i] == 0) revert BadFeePlan();
            for (uint256 j; j < i; j++) if (plan.wallets[j] == plan.wallets[i]) revert BadFeePlan();
            sum += plan.shares[i];
            feeSlots.push(FeeSlot(plan.wallets[i], plan.shares[i], 0, 0));
        }
        if (sum != FULL) revert BadFeePlan();
        holdersShare = plan.holdersShare;
    }

    /// Split `amount` of the creator's part of a fee by the plan. The amount is already in this contract.
    function _bookFee(uint256 amount) internal {
        if (amount == 0) return;
        uint256 n = feeSlots.length;
        uint256 toHolders = n == 0 ? amount : (amount * holdersShare) / FULL;
        uint256 left = amount - toHolders;
        for (uint256 i; i < n && left != 0; i++) {
            FeeSlot storage s = feeSlots[i];
            uint256 part = (amount * s.share) / FULL;
            if (part > left) part = left;
            s.owed += part;
            left -= part;
        }
        // what rounding leaves, at most a few of the smallest units, goes with the holders' part
        _addRewards(toHolders + left);
    }

    function _addRewards(uint256 amount) private {
        if (amount == 0) return;
        rewardsEarned += amount;
        amount += rewardsParked;
        if (rewardCoins < MIN_REWARD_COINS) {
            rewardsParked = amount;
            return;
        }
        rewardsParked = 0;
        rewardPerCoin += (amount * ACC) / rewardCoins;
    }

    /// Called for every move of coins, with the two balances before it.
    function _coinMoved(address from, address to, uint256 value, uint256 fromBefore, uint256 toBefore) internal {
        if (from == to || value == 0) return;
        uint256 rpc = rewardPerCoin;
        if (_earns(from)) {
            rewardOwed[from] += Math.mulDiv(fromBefore, rpc, ACC) - rewardDebt[from];
            rewardDebt[from] = Math.mulDiv(fromBefore - value, rpc, ACC);
            rewardCoins -= value;
        }
        if (_earns(to)) {
            rewardOwed[to] += Math.mulDiv(toBefore, rpc, ACC) - rewardDebt[to];
            rewardDebt[to] = Math.mulDiv(toBefore + value, rpc, ACC);
            rewardCoins += value;
        }
    }

    function _claimRewards(address holder) internal returns (uint256 amount) {
        if (_earns(holder)) {
            uint256 now_ = Math.mulDiv(_coinBalance(holder), rewardPerCoin, ACC);
            rewardOwed[holder] += now_ - rewardDebt[holder];
            rewardDebt[holder] = now_;
        }
        amount = rewardOwed[holder];
        if (amount == 0) return 0;
        rewardOwed[holder] = 0;
        rewardPaid[holder] += amount;
        rewardsClaimed += amount;
        _feeLeft(amount);
        _sendStrict(holder, amount);
        emit RewardPaid(holder, amount);
    }

    /// Pay every slot what it is owed. With `strict` a payout that fails reverts; without it, it stays owed.
    function _paySlots(bool strict) internal returns (uint256 total) {
        uint256 n = feeSlots.length;
        for (uint256 i; i < n; i++) {
            FeeSlot storage s = feeSlots[i];
            uint256 amount = s.owed;
            if (amount == 0) continue;
            s.owed = 0;
            if (strict) _sendStrict(s.wallet, amount);
            else if (!_trySend(s.wallet, amount)) {
                s.owed = amount;
                continue;
            }
            s.paid += amount;
            total += amount;
            _feeLeft(amount);
            emit FeePaid(i, s.wallet, amount);
        }
    }

    function _sendStrict(address to, uint256 amount) private {
        if (!_trySendGas(to, amount, gasleft())) revert PayoutFailed();
    }

    /// Transfer the fee token without ever reverting. True only if the token reported success: it did
    /// not revert, and it returned either nothing (as USDT does) or `true`.
    function _trySend(address to, uint256 amount) internal returns (bool) {
        return _trySendGas(to, amount, PAYOUT_GAS);
    }

    function _trySendGas(address to, uint256 amount, uint256 gas_) private returns (bool) {
        (bool ok, bytes memory ret) = address(_feeToken()).call{gas: gas_}(abi.encodeCall(IERC20.transfer, (to, amount)));
        if (!ok) return false;
        if (ret.length == 0) return true;
        return ret.length >= 32 && abi.decode(ret, (uint256)) == 1;
    }
}
