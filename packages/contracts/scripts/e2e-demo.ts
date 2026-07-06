import { ethers } from "hardhat";

/**
 * End-to-end demo of the full escrow happy path, runnable against the in-process
 * Hardhat network with `hardhat run scripts/e2e-demo.ts`. It exercises exactly
 * the flow the storefront drives from the browser:
 *
 *   1. buyer funds an order (createOrder + value)
 *   2. the OrderCreated event yields the on-chain order id
 *   3. buyer confirms receipt, releasing funds to the seller minus the fee
 *
 * Prints a compact receipt so it doubles as a smoke test in CI.
 */
async function main() {
  const [deployer, arbiter, buyer, seller] = await ethers.getSigners();
  const feeBps = 250;

  const Escrow = await ethers.getContractFactory("Escrow");
  const escrow = await Escrow.deploy(arbiter.address, feeBps);
  await escrow.waitForDeployment();
  const address = await escrow.getAddress();
  console.log(`Escrow deployed at ${address}`);

  const amount = ethers.parseEther("0.037"); // e.g. a couple of items

  const createTx = await escrow
    .connect(buyer)
    .createOrder(seller.address, 60 * 60 * 24 * 7, { value: amount });
  const createReceipt = await createTx.wait();

  // Decode OrderCreated to get the id, exactly like the frontend does.
  let orderId = 0n;
  for (const log of createReceipt!.logs) {
    try {
      const parsed = escrow.interface.parseLog(log);
      if (parsed?.name === "OrderCreated") {
        orderId = parsed.args.orderId;
        break;
      }
    } catch {
      /* not our event */
    }
  }
  console.log(`Buyer funded order #${orderId} with ${ethers.formatEther(amount)} ETH`);

  const sellerBefore = await ethers.provider.getBalance(seller.address);
  const confirmTx = await escrow.connect(buyer).confirmReceived(orderId);
  await confirmTx.wait();
  const sellerAfter = await ethers.provider.getBalance(seller.address);

  const fee = (amount * BigInt(feeBps)) / 10_000n;
  const expectedPayout = amount - fee;
  const actualDelta = sellerAfter - sellerBefore;

  console.log(`Seller received ${ethers.formatEther(actualDelta)} ETH`);
  console.log(`Platform fee accrued: ${ethers.formatEther(await escrow.accruedFees())} ETH`);

  if (actualDelta !== expectedPayout) {
    throw new Error(
      `Payout mismatch: expected ${expectedPayout}, got ${actualDelta}`,
    );
  }

  const order = await escrow.getOrder(orderId);
  const stateNames = ["AWAITING_PAYMENT", "FUNDED", "COMPLETE", "REFUNDED", "DISPUTED"];
  console.log(`Final order state: ${stateNames[Number(order.state)]}`);
  console.log("E2E demo OK ✅");
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
