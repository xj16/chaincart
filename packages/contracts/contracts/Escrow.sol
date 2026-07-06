// SPDX-License-Identifier: MIT
pragma solidity 0.8.24;

import {ReentrancyGuard} from "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import {Ownable} from "@openzeppelin/contracts/access/Ownable.sol";

/**
 * @title ChainCart Escrow
 * @author xj16
 * @notice A minimal, audited-style escrow for e-commerce checkout. A buyer
 *         funds an order in native ETH; the contract custodies the funds until
 *         either the buyer confirms delivery (releasing to the seller minus a
 *         platform fee), the seller refunds, an arbiter resolves a dispute, or
 *         an auto-release deadline passes.
 *
 * @dev Designed to run on a free local Hardhat devnet (chainId 31337) with no
 *      gas cost, but is written to be mainnet-safe: pull-free push transfers are
 *      guarded by {ReentrancyGuard} and every state transition is validated.
 *
 * Order lifecycle:
 *
 *   AWAITING_PAYMENT ─create─▶ FUNDED ─confirm──────▶ COMPLETE
 *                                 │ ├─refund────────▶ REFUNDED
 *                                 │ ├─raiseDispute─▶ DISPUTED ─resolve─▶ COMPLETE / REFUNDED
 *                                 └─autoRelease────▶ COMPLETE   (after deadline)
 */
contract Escrow is ReentrancyGuard, Ownable {
    // --------------------------------------------------------------------- //
    //                                Types                                  //
    // --------------------------------------------------------------------- //

    enum State {
        AWAITING_PAYMENT, // slot 0 is intentionally unused for created orders
        FUNDED,
        COMPLETE,
        REFUNDED,
        DISPUTED
    }

    struct Order {
        address buyer;
        address payable seller;
        uint256 amount; // total ETH held for this order, in wei
        uint64 createdAt;
        uint64 autoReleaseAt; // buyer-protection window; 0 = disabled
        State state;
    }

    // --------------------------------------------------------------------- //
    //                               Storage                                 //
    // --------------------------------------------------------------------- //

    /// @notice Platform fee taken from the seller's payout, in basis points.
    uint16 public feeBps;

    /// @notice Maximum fee the owner may ever set (10%). Immutable safety cap.
    uint16 public constant MAX_FEE_BPS = 1_000;

    /// @notice Account allowed to resolve disputed orders.
    address public arbiter;

    /// @notice Accumulated platform fees withdrawable by the owner.
    uint256 public accruedFees;

    /// @dev Auto-incrementing order id; id 0 is never used so 0 means "unset".
    uint256 private _nextOrderId;

    mapping(uint256 => Order) private _orders;

    // --------------------------------------------------------------------- //
    //                                Events                                 //
    // --------------------------------------------------------------------- //

    event OrderCreated(
        uint256 indexed orderId,
        address indexed buyer,
        address indexed seller,
        uint256 amount,
        uint64 autoReleaseAt
    );
    event OrderConfirmed(uint256 indexed orderId, uint256 sellerPayout, uint256 fee);
    event OrderRefunded(uint256 indexed orderId, uint256 amount);
    event OrderDisputed(uint256 indexed orderId, address indexed by);
    event DisputeResolved(uint256 indexed orderId, bool releasedToSeller);
    event ArbiterUpdated(address indexed previous, address indexed current);
    event FeeUpdated(uint16 previousBps, uint16 currentBps);
    event FeesWithdrawn(address indexed to, uint256 amount);

    // --------------------------------------------------------------------- //
    //                                Errors                                 //
    // --------------------------------------------------------------------- //

    error InvalidSeller();
    error ZeroAmount();
    error OrderNotFound();
    error WrongState(State expected, State actual);
    error NotBuyer();
    error NotSeller();
    error NotArbiter();
    error NotParticipant();
    error AutoReleaseNotReached();
    error FeeTooHigh();
    error NothingToWithdraw();
    error TransferFailed();

    // --------------------------------------------------------------------- //
    //                             Construction                              //
    // --------------------------------------------------------------------- //

    /**
     * @param initialArbiter Account permitted to resolve disputes.
     * @param initialFeeBps  Platform fee in basis points (<= MAX_FEE_BPS).
     */
    constructor(address initialArbiter, uint16 initialFeeBps) Ownable(msg.sender) {
        if (initialFeeBps > MAX_FEE_BPS) revert FeeTooHigh();
        arbiter = initialArbiter;
        feeBps = initialFeeBps;
    }

    // --------------------------------------------------------------------- //
    //                              Modifiers                                //
    // --------------------------------------------------------------------- //

    modifier onlyExisting(uint256 orderId) {
        if (_orders[orderId].buyer == address(0)) revert OrderNotFound();
        _;
    }

    modifier inState(uint256 orderId, State expected) {
        State actual = _orders[orderId].state;
        if (actual != expected) revert WrongState(expected, actual);
        _;
    }

    // --------------------------------------------------------------------- //
    //                            Core: funding                              //
    // --------------------------------------------------------------------- //

    /**
     * @notice Create and fund an order in a single transaction. The ETH sent
     *         with the call becomes the escrowed amount.
     * @param seller           Recipient of funds once the buyer confirms.
     * @param autoReleaseDelay Seconds after which the seller may pull payment
     *                         without buyer confirmation (0 disables it).
     * @return orderId The id of the newly created order.
     */
    function createOrder(address payable seller, uint64 autoReleaseDelay)
        external
        payable
        returns (uint256 orderId)
    {
        if (seller == address(0) || seller == msg.sender) revert InvalidSeller();
        if (msg.value == 0) revert ZeroAmount();

        orderId = ++_nextOrderId;

        uint64 autoReleaseAt =
            autoReleaseDelay == 0 ? 0 : uint64(block.timestamp) + autoReleaseDelay;

        _orders[orderId] = Order({
            buyer: msg.sender,
            seller: seller,
            amount: msg.value,
            createdAt: uint64(block.timestamp),
            autoReleaseAt: autoReleaseAt,
            state: State.FUNDED
        });

        emit OrderCreated(orderId, msg.sender, seller, msg.value, autoReleaseAt);
    }

    // --------------------------------------------------------------------- //
    //                        Core: happy-path release                       //
    // --------------------------------------------------------------------- //

    /**
     * @notice Buyer confirms delivery, releasing funds to the seller minus fee.
     */
    function confirmReceived(uint256 orderId)
        external
        nonReentrant
        onlyExisting(orderId)
        inState(orderId, State.FUNDED)
    {
        Order storage order = _orders[orderId];
        if (msg.sender != order.buyer) revert NotBuyer();
        _release(orderId, order);
    }

    /**
     * @notice After the auto-release window, the seller may claim payment even
     *         if the buyer never confirmed. Protects sellers from silent buyers.
     */
    function autoRelease(uint256 orderId)
        external
        nonReentrant
        onlyExisting(orderId)
        inState(orderId, State.FUNDED)
    {
        Order storage order = _orders[orderId];
        if (msg.sender != order.seller) revert NotSeller();
        if (order.autoReleaseAt == 0 || block.timestamp < order.autoReleaseAt) {
            revert AutoReleaseNotReached();
        }
        _release(orderId, order);
    }

    // --------------------------------------------------------------------- //
    //                            Core: refunds                              //
    // --------------------------------------------------------------------- //

    /**
     * @notice Seller refunds the buyer in full, cancelling the order.
     */
    function refund(uint256 orderId)
        external
        nonReentrant
        onlyExisting(orderId)
        inState(orderId, State.FUNDED)
    {
        Order storage order = _orders[orderId];
        if (msg.sender != order.seller) revert NotSeller();
        _refund(orderId, order);
    }

    // --------------------------------------------------------------------- //
    //                            Core: disputes                             //
    // --------------------------------------------------------------------- //

    /**
     * @notice Buyer or seller escalates a funded order to the arbiter.
     */
    function raiseDispute(uint256 orderId)
        external
        onlyExisting(orderId)
        inState(orderId, State.FUNDED)
    {
        Order storage order = _orders[orderId];
        if (msg.sender != order.buyer && msg.sender != order.seller) {
            revert NotParticipant();
        }
        order.state = State.DISPUTED;
        emit OrderDisputed(orderId, msg.sender);
    }

    /**
     * @notice Arbiter resolves a dispute, either releasing to the seller
     *         (fee applies) or refunding the buyer in full.
     * @param releaseToSeller true pays the seller, false refunds the buyer.
     */
    function resolveDispute(uint256 orderId, bool releaseToSeller)
        external
        nonReentrant
        onlyExisting(orderId)
        inState(orderId, State.DISPUTED)
    {
        if (msg.sender != arbiter) revert NotArbiter();
        Order storage order = _orders[orderId];
        emit DisputeResolved(orderId, releaseToSeller);
        if (releaseToSeller) {
            _release(orderId, order);
        } else {
            _refund(orderId, order);
        }
    }

    // --------------------------------------------------------------------- //
    //                           Internal transfers                          //
    // --------------------------------------------------------------------- //

    function _release(uint256 orderId, Order storage order) private {
        uint256 amount = order.amount;
        uint256 fee = (amount * feeBps) / 10_000;
        uint256 payout = amount - fee;

        // Effects before interaction.
        order.state = State.COMPLETE;
        order.amount = 0;
        accruedFees += fee;

        _sendValue(order.seller, payout);
        emit OrderConfirmed(orderId, payout, fee);
    }

    function _refund(uint256 orderId, Order storage order) private {
        uint256 amount = order.amount;

        order.state = State.REFUNDED;
        order.amount = 0;

        _sendValue(payable(order.buyer), amount);
        emit OrderRefunded(orderId, amount);
    }

    function _sendValue(address payable to, uint256 amount) private {
        if (amount == 0) return;
        (bool ok, ) = to.call{value: amount}("");
        if (!ok) revert TransferFailed();
    }

    // --------------------------------------------------------------------- //
    //                          Admin / governance                           //
    // --------------------------------------------------------------------- //

    function setArbiter(address newArbiter) external onlyOwner {
        emit ArbiterUpdated(arbiter, newArbiter);
        arbiter = newArbiter;
    }

    function setFeeBps(uint16 newFeeBps) external onlyOwner {
        if (newFeeBps > MAX_FEE_BPS) revert FeeTooHigh();
        emit FeeUpdated(feeBps, newFeeBps);
        feeBps = newFeeBps;
    }

    function withdrawFees(address payable to) external onlyOwner nonReentrant {
        uint256 amount = accruedFees;
        if (amount == 0) revert NothingToWithdraw();
        accruedFees = 0;
        _sendValue(to, amount);
        emit FeesWithdrawn(to, amount);
    }

    // --------------------------------------------------------------------- //
    //                               Views                                   //
    // --------------------------------------------------------------------- //

    /// @notice Return the full order struct for a given id.
    function getOrder(uint256 orderId)
        external
        view
        onlyExisting(orderId)
        returns (Order memory)
    {
        return _orders[orderId];
    }

    /// @notice The id that will be assigned to the next created order.
    function nextOrderId() external view returns (uint256) {
        return _nextOrderId + 1;
    }

    /// @notice Total number of orders ever created.
    function orderCount() external view returns (uint256) {
        return _nextOrderId;
    }
}
