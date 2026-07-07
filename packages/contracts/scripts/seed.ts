import { ethers, network } from "hardhat";
import { existsSync, readFileSync } from "fs";
import { join } from "path";

/**
 * Demo seed: populate the deployed escrow with a realistic spread of orders in
 * every lifecycle state, so the storefront Orders page and the on-chain
 * activity feed come up already full for a demo or portfolio walkthrough.
 *
 * Run against a live devnet AFTER deploy:
 *   npm run node                       # terminal A
 *   npm run deploy:local               # terminal B
 *   npm run seed --workspace @chaincart/contracts
 *
 * It reads the deployed address from deployments/<network>.json and drives the
 * signers exactly the way the storefront would: buyer funds, then buyer/seller/
 * arbiter move the order to its terminal (or leave it live).
 */
async function main() {
  const file = join(__dirname, "..", "deployments", `${network.name}.json`);
  if (!existsSync(file)) {
    throw new Error(
      `No deployment at ${file}. Run \`npm run deploy:local\` first (with the devnet running).`
    );
  }
  const deployment = JSON.parse(readFileSync(file, "utf8"));
  const escrow = await ethers.getContractAt("Escrow", deployment.address);

  // Map signers so the seed's sellers are exactly the catalog merchants:
  //   account #2 (0x3C44…) = chainThreads, account #3 (0x90F7…) = nodeGoods.
  // Buyers are separate accounts (#4, #5) so buyer != seller for every order.
  const signers = await ethers.getSigners();
  const deployer = signers[0];
  const arbiter = signers[1];
  const sellerA = signers[2]; // chainThreads merchant
  const sellerB = signers[3]; // nodeGoods merchant
  const buyerA = signers[4];
  const buyerB = signers[5];

  console.log(`Seeding escrow at ${deployment.address} on "${network.name}"`);

  const WEEK = 60 * 60 * 24 * 7;

  async function fund(buyer: any, seller: any, eth: string, delay = WEEK): Promise<bigint> {
    const tx = await escrow
      .connect(buyer)
      .createOrder(seller.address, delay, { value: ethers.parseEther(eth) });
    const receipt = await tx.wait();
    let id = 0n;
    for (const log of receipt!.logs) {
      try {
        const parsed = escrow.interface.parseLog(log);
        if (parsed?.name === "OrderCreated") {
          id = parsed.args.orderId;
          break;
        }
      } catch {
        /* not our event */
      }
    }
    return id;
  }

  // 1) A live FUNDED order (buyer can confirm / dispute in the UI).
  const live = await fund(buyerA, sellerA, "0.021");
  console.log(`  #${live} FUNDED  (0.021 ETH, buyerA → sellerA) — live`);

  // 2) A COMPLETE order (buyer confirmed receipt).
  const done = await fund(buyerB, sellerB, "0.013");
  await (await escrow.connect(buyerB).confirmReceived(done)).wait();
  console.log(`  #${done} COMPLETE (0.013 ETH, buyerB confirmed → sellerB paid)`);

  // 3) A REFUNDED order (seller refunded the buyer).
  const refunded = await fund(buyerA, sellerB, "0.008");
  await (await escrow.connect(sellerB).refund(refunded)).wait();
  console.log(`  #${refunded} REFUNDED (0.008 ETH, sellerB refunded buyerA)`);

  // 4) A DISPUTED order awaiting the arbiter (arbiter can resolve in the UI).
  const disputed = await fund(buyerB, sellerA, "0.017");
  await (await escrow.connect(buyerB).raiseDispute(disputed)).wait();
  console.log(`  #${disputed} DISPUTED (0.017 ETH, buyerB escalated → arbiter to resolve)`);

  const count = await escrow.orderCount();
  const balance = await ethers.provider.getBalance(deployment.address);
  const accrued = await escrow.accruedFees();
  console.log("");
  console.log(`Seeded ${count} orders. Escrow holds ${ethers.formatEther(balance)} ETH, ` +
    `accrued fees ${ethers.formatEther(accrued)} ETH.`);
  console.log("Demo accounts (import the private key printed by `npm run node`):");
  console.log(`  arbiter: ${arbiter.address}`);
  console.log(`  buyerA : ${buyerA.address}`);
  console.log(`  sellerA: ${sellerA.address}`);
  console.log(`  buyerB : ${buyerB.address}`);
  console.log(`  sellerB: ${sellerB.address}`);
  console.log(`  (deployer/owner: ${deployer.address})`);
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
