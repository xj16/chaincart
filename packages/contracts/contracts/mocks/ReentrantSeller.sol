// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IReentrantEscrow {
    function createOrder(address payable seller, uint64 autoReleaseDelay)
        external
        payable
        returns (uint256 orderId);

    function autoRelease(uint256 orderId) external;

    function refund(uint256 orderId) external;
}

/**
 * @title ReentrantSeller
 * @notice A malicious SELLER that, upon receiving its escrow payout, attempts to
 *         re-enter a fund-moving method on the escrow to drain the contract a
 *         second time.
 *
 * @dev In this escrow the seller is the party that receives ETH on release, so a
 *      reentrancy attack must originate from the seller's {receive} hook. When
 *      the buyer confirms (or the seller triggers {autoRelease}), the escrow
 *      pushes the payout here; we then re-enter {autoRelease} for the same order.
 *
 *      Two independent defenses must hold:
 *        1. OpenZeppelin {ReentrancyGuard} reverts the nested call, AND
 *        2. checks-effects-interactions already set the order to COMPLETE and
 *           zeroed its amount before the transfer, so even without the guard the
 *           re-entrant call would hit {WrongState}.
 *
 *      `reentered` is set to true only if a nested call somehow succeeds, which
 *      would indicate a real vulnerability and must fail the test.
 */
contract ReentrantSeller {
    IReentrantEscrow public immutable escrow;

    uint256 public targetOrderId;
    bool public attempted;
    bool public reentered;

    constructor(address escrowAddress) {
        escrow = IReentrantEscrow(escrowAddress);
    }

    /// @notice Remember which order to attack when the payout arrives.
    function arm(uint256 orderId) external {
        targetOrderId = orderId;
    }

    /// @notice Trigger the payout as the seller once the auto-release window has
    ///         elapsed. The re-entrancy is attempted from {receive}.
    function triggerAutoRelease(uint256 orderId) external {
        escrow.autoRelease(orderId);
    }

    receive() external payable {
        if (targetOrderId != 0 && !attempted) {
            attempted = true;
            try escrow.autoRelease(targetOrderId) {
                reentered = true; // must never happen
            } catch {
                // Expected: guarded / wrong-state revert on the nested call.
            }
        }
    }
}
