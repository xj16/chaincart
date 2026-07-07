// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

interface IEscrow {
    function createOrder(address payable seller, uint64 autoReleaseDelay)
        external
        payable
        returns (uint256 orderId);

    function confirmReceived(uint256 orderId) external;

    function refund(uint256 orderId) external;
}

/**
 * @title RevertingReceiver
 * @notice A contract that rejects every incoming ETH transfer. Used in tests to
 *         prove that {Escrow._sendValue} surfaces a failed push transfer as the
 *         custom {TransferFailed} error instead of silently swallowing it.
 *
 * @dev The contract can act as either a seller (payout target) or a buyer
 *      (refund target). Because its {receive} always reverts, any attempt by the
 *      escrow to push ETH to it must fail loudly — a property the happy-path
 *      tests can never exercise because EOAs always accept ETH.
 */
contract RevertingReceiver {
    IEscrow public immutable escrow;
    bool public acceptEth;

    error Nope();

    constructor(address escrowAddress) {
        escrow = IEscrow(escrowAddress);
    }

    /// @notice Toggle whether the contract accepts ETH (default: rejects).
    function setAccept(bool value) external {
        acceptEth = value;
    }

    /// @notice Fund an escrow order with this contract as the buyer.
    function fund(address payable seller, uint64 delay)
        external
        payable
        returns (uint256)
    {
        return escrow.createOrder{value: msg.value}(seller, delay);
    }

    /// @notice Confirm receipt (buyer action) on the given order.
    function confirm(uint256 orderId) external {
        escrow.confirmReceived(orderId);
    }

    /// @notice Refund the buyer (seller action) on the given order.
    function refund(uint256 orderId) external {
        escrow.refund(orderId);
    }

    receive() external payable {
        if (!acceptEth) revert Nope();
    }
}
