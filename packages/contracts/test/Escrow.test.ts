import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { Escrow } from "../typechain-types";

const FEE_BPS = 250n; // 2.5%
const BPS_DENOMINATOR = 10_000n;
const ONE_ETH = ethers.parseEther("1");

// State enum mirror (see Escrow.sol).
enum State {
  AWAITING_PAYMENT,
  FUNDED,
  COMPLETE,
  REFUNDED,
  DISPUTED,
}

describe("Escrow", () => {
  async function deployFixture() {
    const [owner, arbiter, buyer, seller, stranger] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("Escrow");
    const escrow = (await Factory.deploy(arbiter.address, FEE_BPS)) as unknown as Escrow;
    await escrow.waitForDeployment();
    return { escrow, owner, arbiter, buyer, seller, stranger };
  }

  async function fundOrder(
    escrow: Escrow,
    buyer: any,
    seller: any,
    amount = ONE_ETH,
    autoReleaseDelay = 0
  ) {
    const tx = await escrow
      .connect(buyer)
      .createOrder(seller.address, autoReleaseDelay, { value: amount });
    await tx.wait();
    // First order id is 1.
    return 1n;
  }

  describe("deployment", () => {
    it("sets arbiter, fee, and owner", async () => {
      const { escrow, owner, arbiter } = await loadFixture(deployFixture);
      expect(await escrow.arbiter()).to.equal(arbiter.address);
      expect(await escrow.feeBps()).to.equal(FEE_BPS);
      expect(await escrow.owner()).to.equal(owner.address);
      expect(await escrow.orderCount()).to.equal(0n);
      expect(await escrow.nextOrderId()).to.equal(1n);
    });

    it("reverts when the initial fee exceeds the cap", async () => {
      const [, arbiter] = await ethers.getSigners();
      const Factory = await ethers.getContractFactory("Escrow");
      await expect(Factory.deploy(arbiter.address, 1_001)).to.be.revertedWithCustomError(
        Factory,
        "FeeTooHigh"
      );
    });
  });

  describe("createOrder", () => {
    it("creates and funds an order, emitting OrderCreated", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await expect(
        escrow.connect(buyer).createOrder(seller.address, 0, { value: ONE_ETH })
      )
        .to.emit(escrow, "OrderCreated")
        .withArgs(1n, buyer.address, seller.address, ONE_ETH, 0n);

      const order = await escrow.getOrder(1n);
      expect(order.buyer).to.equal(buyer.address);
      expect(order.seller).to.equal(seller.address);
      expect(order.amount).to.equal(ONE_ETH);
      expect(order.state).to.equal(State.FUNDED);
      expect(await escrow.orderCount()).to.equal(1n);
    });

    it("locks the ETH inside the contract", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      expect(await ethers.provider.getBalance(await escrow.getAddress())).to.equal(ONE_ETH);
    });

    it("reverts on zero amount", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await expect(
        escrow.connect(buyer).createOrder(seller.address, 0, { value: 0 })
      ).to.be.revertedWithCustomError(escrow, "ZeroAmount");
    });

    it("reverts when seller is zero address", async () => {
      const { escrow, buyer } = await loadFixture(deployFixture);
      await expect(
        escrow.connect(buyer).createOrder(ethers.ZeroAddress, 0, { value: ONE_ETH })
      ).to.be.revertedWithCustomError(escrow, "InvalidSeller");
    });

    it("reverts when buyer and seller are the same", async () => {
      const { escrow, buyer } = await loadFixture(deployFixture);
      await expect(
        escrow.connect(buyer).createOrder(buyer.address, 0, { value: ONE_ETH })
      ).to.be.revertedWithCustomError(escrow, "InvalidSeller");
    });

    it("increments order ids", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await escrow.connect(buyer).createOrder(seller.address, 0, { value: ONE_ETH });
      await escrow.connect(buyer).createOrder(seller.address, 0, { value: ONE_ETH });
      expect(await escrow.orderCount()).to.equal(2n);
      const order2 = await escrow.getOrder(2n);
      expect(order2.amount).to.equal(ONE_ETH);
    });
  });

  describe("confirmReceived (happy path)", () => {
    it("pays the seller minus fee and accrues the fee", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);

      const fee = (ONE_ETH * FEE_BPS) / BPS_DENOMINATOR;
      const payout = ONE_ETH - fee;

      await expect(escrow.connect(buyer).confirmReceived(1n))
        .to.emit(escrow, "OrderConfirmed")
        .withArgs(1n, payout, fee);

      // Confirming an already-completed order reverts (no double release).
      await expect(
        escrow.connect(buyer).confirmReceived(1n)
      ).to.be.revertedWithCustomError(escrow, "WrongState");

      expect(await escrow.accruedFees()).to.equal(fee);
      const order = await escrow.getOrder(1n);
      expect(order.state).to.equal(State.COMPLETE);
      expect(order.amount).to.equal(0n);
    });

    it("actually transfers ETH to the seller", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      const fee = (ONE_ETH * FEE_BPS) / BPS_DENOMINATOR;
      const payout = ONE_ETH - fee;

      await expect(escrow.connect(buyer).confirmReceived(1n)).to.changeEtherBalance(
        seller,
        payout
      );
    });

    it("reverts when a non-buyer confirms", async () => {
      const { escrow, buyer, seller, stranger } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      await expect(
        escrow.connect(stranger).confirmReceived(1n)
      ).to.be.revertedWithCustomError(escrow, "NotBuyer");
    });

    it("reverts for an unknown order", async () => {
      const { escrow, buyer } = await loadFixture(deployFixture);
      await expect(
        escrow.connect(buyer).confirmReceived(999n)
      ).to.be.revertedWithCustomError(escrow, "OrderNotFound");
    });
  });

  describe("refund", () => {
    it("returns full amount to the buyer", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);

      await expect(escrow.connect(seller).refund(1n))
        .to.emit(escrow, "OrderRefunded")
        .withArgs(1n, ONE_ETH);

      const order = await escrow.getOrder(1n);
      expect(order.state).to.equal(State.REFUNDED);
      expect(await escrow.accruedFees()).to.equal(0n);
    });

    it("transfers ETH back to the buyer", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      await expect(escrow.connect(seller).refund(1n)).to.changeEtherBalance(buyer, ONE_ETH);
    });

    it("reverts when a non-seller refunds", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      await expect(escrow.connect(buyer).refund(1n)).to.be.revertedWithCustomError(
        escrow,
        "NotSeller"
      );
    });
  });

  describe("autoRelease", () => {
    it("lets the seller claim after the deadline", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      const delay = 60 * 60 * 24 * 7; // 7 days
      await fundOrder(escrow, buyer, seller, ONE_ETH, delay);

      await time.increase(delay + 1);

      const fee = (ONE_ETH * FEE_BPS) / BPS_DENOMINATOR;
      const payout = ONE_ETH - fee;
      await expect(escrow.connect(seller).autoRelease(1n)).to.changeEtherBalance(
        seller,
        payout
      );
    });

    it("reverts before the deadline", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      const delay = 60 * 60 * 24 * 7;
      await fundOrder(escrow, buyer, seller, ONE_ETH, delay);
      await expect(
        escrow.connect(seller).autoRelease(1n)
      ).to.be.revertedWithCustomError(escrow, "AutoReleaseNotReached");
    });

    it("reverts when auto-release is disabled (delay 0)", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller, ONE_ETH, 0);
      await expect(
        escrow.connect(seller).autoRelease(1n)
      ).to.be.revertedWithCustomError(escrow, "AutoReleaseNotReached");
    });

    it("reverts when a non-seller calls it", async () => {
      const { escrow, buyer, seller, stranger } = await loadFixture(deployFixture);
      const delay = 100;
      await fundOrder(escrow, buyer, seller, ONE_ETH, delay);
      await time.increase(delay + 1);
      await expect(
        escrow.connect(stranger).autoRelease(1n)
      ).to.be.revertedWithCustomError(escrow, "NotSeller");
    });
  });

  describe("disputes", () => {
    it("buyer can raise a dispute and arbiter can refund", async () => {
      const { escrow, buyer, seller, arbiter } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);

      await expect(escrow.connect(buyer).raiseDispute(1n))
        .to.emit(escrow, "OrderDisputed")
        .withArgs(1n, buyer.address);
      expect((await escrow.getOrder(1n)).state).to.equal(State.DISPUTED);

      const resolveTx = escrow.connect(arbiter).resolveDispute(1n, false);
      await expect(resolveTx).to.changeEtherBalance(buyer, ONE_ETH);
      await expect(resolveTx).to.emit(escrow, "DisputeResolved").withArgs(1n, false);
      expect((await escrow.getOrder(1n)).state).to.equal(State.REFUNDED);
    });

    it("seller can raise a dispute and arbiter can release to seller", async () => {
      const { escrow, buyer, seller, arbiter } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);

      await escrow.connect(seller).raiseDispute(1n);
      const fee = (ONE_ETH * FEE_BPS) / BPS_DENOMINATOR;
      const payout = ONE_ETH - fee;

      await expect(escrow.connect(arbiter).resolveDispute(1n, true)).to.changeEtherBalance(
        seller,
        payout
      );
      expect(await escrow.accruedFees()).to.equal(fee);
      expect((await escrow.getOrder(1n)).state).to.equal(State.COMPLETE);
    });

    it("reverts when a stranger raises a dispute", async () => {
      const { escrow, buyer, seller, stranger } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      await expect(
        escrow.connect(stranger).raiseDispute(1n)
      ).to.be.revertedWithCustomError(escrow, "NotParticipant");
    });

    it("reverts when a non-arbiter resolves", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      await escrow.connect(buyer).raiseDispute(1n);
      await expect(
        escrow.connect(seller).resolveDispute(1n, true)
      ).to.be.revertedWithCustomError(escrow, "NotArbiter");
    });

    it("cannot confirm an order once disputed (wrong state)", async () => {
      const { escrow, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      await escrow.connect(buyer).raiseDispute(1n);
      await expect(
        escrow.connect(buyer).confirmReceived(1n)
      ).to.be.revertedWithCustomError(escrow, "WrongState");
    });
  });

  describe("admin", () => {
    it("owner can update the fee within the cap", async () => {
      const { escrow } = await loadFixture(deployFixture);
      await expect(escrow.setFeeBps(500)).to.emit(escrow, "FeeUpdated").withArgs(FEE_BPS, 500);
      expect(await escrow.feeBps()).to.equal(500n);
    });

    it("owner cannot exceed the fee cap", async () => {
      const { escrow } = await loadFixture(deployFixture);
      await expect(escrow.setFeeBps(1_001)).to.be.revertedWithCustomError(
        escrow,
        "FeeTooHigh"
      );
    });

    it("non-owner cannot update the fee", async () => {
      const { escrow, stranger } = await loadFixture(deployFixture);
      await expect(escrow.connect(stranger).setFeeBps(100)).to.be.revertedWithCustomError(
        escrow,
        "OwnableUnauthorizedAccount"
      );
    });

    it("owner can change the arbiter", async () => {
      const { escrow, stranger, arbiter } = await loadFixture(deployFixture);
      await expect(escrow.setArbiter(stranger.address))
        .to.emit(escrow, "ArbiterUpdated")
        .withArgs(arbiter.address, stranger.address);
      expect(await escrow.arbiter()).to.equal(stranger.address);
    });

    it("owner can withdraw accrued fees", async () => {
      const { escrow, owner, buyer, seller } = await loadFixture(deployFixture);
      await fundOrder(escrow, buyer, seller);
      await escrow.connect(buyer).confirmReceived(1n);
      const fee = (ONE_ETH * FEE_BPS) / BPS_DENOMINATOR;

      await expect(escrow.withdrawFees(owner.address)).to.changeEtherBalance(owner, fee);
      expect(await escrow.accruedFees()).to.equal(0n);
    });

    it("reverts withdrawing when there are no fees", async () => {
      const { escrow, owner } = await loadFixture(deployFixture);
      await expect(escrow.withdrawFees(owner.address)).to.be.revertedWithCustomError(
        escrow,
        "NothingToWithdraw"
      );
    });
  });
});
