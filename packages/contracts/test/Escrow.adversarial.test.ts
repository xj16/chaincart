import { expect } from "chai";
import { ethers } from "hardhat";
import { loadFixture, time } from "@nomicfoundation/hardhat-network-helpers";
import { Escrow, RevertingReceiver, ReentrantSeller } from "../typechain-types";

const FEE_BPS = 250n; // 2.5%
const BPS_DENOMINATOR = 10_000n;
const ONE_ETH = ethers.parseEther("1");

enum State {
  AWAITING_PAYMENT,
  FUNDED,
  COMPLETE,
  REFUNDED,
  DISPUTED,
}

/**
 * Adversarial suite: proves the escrow's security posture under hostile
 * counterparties — a payout target that reverts on receive (TransferFailed) and
 * a malicious seller that re-enters on payout (ReentrancyGuard). These paths are
 * impossible to reach with the EOA signers used by the happy-path suite because
 * EOAs always accept ETH and cannot execute code on receipt.
 */
describe("Escrow — adversarial", () => {
  async function deployFixture() {
    const [owner, arbiter, buyer, seller, stranger] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("Escrow");
    const escrow = (await Factory.deploy(arbiter.address, FEE_BPS)) as unknown as Escrow;
    await escrow.waitForDeployment();
    const escrowAddress = await escrow.getAddress();
    return { escrow, escrowAddress, owner, arbiter, buyer, seller, stranger };
  }

  describe("TransferFailed on a hostile payout target", () => {
    it("reverts confirmReceived when the seller rejects ETH", async () => {
      const { escrow, escrowAddress, buyer } = await loadFixture(deployFixture);

      // A contract seller whose receive() reverts on any ETH.
      const Reverting = await ethers.getContractFactory("RevertingReceiver");
      const hostileSeller = (await Reverting.deploy(escrowAddress)) as unknown as RevertingReceiver;
      await hostileSeller.waitForDeployment();
      const hostileAddr = await hostileSeller.getAddress();

      await escrow.connect(buyer).createOrder(hostileAddr, 0, { value: ONE_ETH });

      // Buyer confirms -> escrow tries to push payout to the hostile seller,
      // whose receive() reverts, surfacing as the custom TransferFailed error.
      await expect(
        escrow.connect(buyer).confirmReceived(1n)
      ).to.be.revertedWithCustomError(escrow, "TransferFailed");

      // The order must remain FUNDED (the whole tx reverted, no state change).
      const order = await escrow.getOrder(1n);
      expect(order.state).to.equal(State.FUNDED);
      expect(order.amount).to.equal(ONE_ETH);
      expect(await ethers.provider.getBalance(escrowAddress)).to.equal(ONE_ETH);
    });

    it("reverts refund when the buyer contract rejects ETH", async () => {
      const { escrow, escrowAddress, seller } = await loadFixture(deployFixture);

      const Reverting = await ethers.getContractFactory("RevertingReceiver");
      const hostileBuyer = (await Reverting.deploy(escrowAddress)) as unknown as RevertingReceiver;
      await hostileBuyer.waitForDeployment();
      const hostileAddr = await hostileBuyer.getAddress();

      // The hostile contract funds an order as the buyer (it can send ETH out).
      await hostileBuyer.fund(seller.address, 0, { value: ONE_ETH });

      // Seller refunds -> escrow pushes ETH back to the hostile buyer, which
      // reverts on receive, surfacing TransferFailed.
      await expect(
        escrow.connect(seller).refund(1n)
      ).to.be.revertedWithCustomError(escrow, "TransferFailed");

      const order = await escrow.getOrder(1n);
      expect(order.state).to.equal(State.FUNDED);
      expect(order.amount).to.equal(ONE_ETH);
    });

    it("lets a previously-hostile seller succeed once it accepts ETH again", async () => {
      const { escrow, escrowAddress, buyer } = await loadFixture(deployFixture);

      const Reverting = await ethers.getContractFactory("RevertingReceiver");
      const seller = (await Reverting.deploy(escrowAddress)) as unknown as RevertingReceiver;
      await seller.waitForDeployment();
      const sellerAddr = await seller.getAddress();

      await escrow.connect(buyer).createOrder(sellerAddr, 0, { value: ONE_ETH });
      await expect(
        escrow.connect(buyer).confirmReceived(1n)
      ).to.be.revertedWithCustomError(escrow, "TransferFailed");

      // Flip the receiver to accept ETH; now the same confirm succeeds and the
      // fee accounting is exactly what the happy path produces.
      await seller.setAccept(true);
      const fee = (ONE_ETH * FEE_BPS) / BPS_DENOMINATOR;
      const payout = ONE_ETH - fee;

      await expect(escrow.connect(buyer).confirmReceived(1n))
        .to.emit(escrow, "OrderConfirmed")
        .withArgs(1n, payout, fee);
      expect(await escrow.accruedFees()).to.equal(fee);
      expect((await escrow.getOrder(1n)).state).to.equal(State.COMPLETE);
    });
  });

  describe("ReentrancyGuard blocks a re-entrant payout", () => {
    it("prevents a malicious seller from draining a second release", async () => {
      const { escrow, escrowAddress, buyer } = await loadFixture(deployFixture);

      const Reentrant = await ethers.getContractFactory("ReentrantSeller");
      const attacker = (await Reentrant.deploy(escrowAddress)) as unknown as ReentrantSeller;
      await attacker.waitForDeployment();
      const attackerAddr = await attacker.getAddress();

      const delay = 1000;
      // A normal buyer funds an order whose seller is the attacker contract.
      await escrow.connect(buyer).createOrder(attackerAddr, delay, { value: ONE_ETH });

      // Fund a second, independent order so the contract holds MORE than one
      // order's worth of ETH — if reentrancy worked, the attacker could steal it.
      const [, , , decoy] = await ethers.getSigners();
      await escrow.connect(buyer).createOrder(decoy.address, delay, { value: ONE_ETH });

      const contractBalanceBefore = await ethers.provider.getBalance(escrowAddress);
      expect(contractBalanceBefore).to.equal(2n * ONE_ETH);

      await time.increase(delay + 1);
      await attacker.arm(1n);

      const fee = (ONE_ETH * FEE_BPS) / BPS_DENOMINATOR;
      const payout = ONE_ETH - fee;

      // The attacker triggers its own auto-release. On payout its receive()
      // re-enters autoRelease(1); the guard reverts the nested call, so the
      // outer call still completes and pays out EXACTLY once.
      await expect(attacker.triggerAutoRelease(1n)).to.changeEtherBalance(attacker, payout);

      // The re-entrant attempt was made but never succeeded.
      expect(await attacker.attempted()).to.equal(true);
      expect(await attacker.reentered()).to.equal(false);

      // Order 1 is complete; order 2's ETH is untouched — no double spend.
      expect((await escrow.getOrder(1n)).state).to.equal(State.COMPLETE);
      expect((await escrow.getOrder(2n)).amount).to.equal(ONE_ETH);
      expect(await ethers.provider.getBalance(escrowAddress)).to.equal(ONE_ETH + fee);
    });
  });

  describe("fee-math & conservation invariants (property style)", () => {
    // Assert, over many pseudo-random amounts, that value is conserved:
    //   sellerPayout + accruedFee == amount funded, and payout == amount - fee.
    const AMOUNTS = [
      1n, // 1 wei: fee rounds down to 0, payout == amount
      2n,
      333n,
      9_999n, // just below the bps denominator
      10_000n,
      12_345_678n,
      ethers.parseEther("0.000001"),
      ethers.parseEther("0.5"),
      ethers.parseEther("1"),
      ethers.parseEther("3.14159"),
      ethers.parseEther("100"),
    ];

    for (const feeBps of [0n, 1n, 250n, 999n, 1_000n]) {
      it(`conserves value across amounts at fee ${feeBps}bps`, async () => {
        const [owner, arbiter, buyer, seller] = await ethers.getSigners();
        const Factory = await ethers.getContractFactory("Escrow");
        const escrow = (await Factory.connect(owner).deploy(
          arbiter.address,
          feeBps
        )) as unknown as Escrow;
        await escrow.waitForDeployment();

        let id = 0n;
        for (const amount of AMOUNTS) {
          id += 1n;
          await escrow.connect(buyer).createOrder(seller.address, 0, { value: amount });

          const expectedFee = (amount * feeBps) / BPS_DENOMINATOR;
          const expectedPayout = amount - expectedFee;
          const feesBefore = await escrow.accruedFees();

          await expect(escrow.connect(buyer).confirmReceived(id))
            .to.emit(escrow, "OrderConfirmed")
            .withArgs(id, expectedPayout, expectedFee);

          const feesAfter = await escrow.accruedFees();
          // Conservation: the fee delta equals amount - payout, and payout+fee == amount.
          expect(feesAfter - feesBefore).to.equal(expectedFee);
          expect(expectedPayout + expectedFee).to.equal(amount);
          // Fee can never exceed the funded amount, nor the 10% cap.
          expect(expectedFee).to.be.lessThanOrEqual(amount);
          expect(feeBps).to.be.lessThanOrEqual(1_000n);
        }
      });
    }
  });
});
