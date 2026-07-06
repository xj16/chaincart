import { ethers, network } from "hardhat";
import { writeFileSync, mkdirSync, existsSync } from "fs";
import { join } from "path";

/**
 * Deploy the ChainCart Escrow contract to the selected network.
 *
 * On the free local devnet the deployer (account #0) is the owner, account #1
 * acts as the arbiter, and a 2.5% platform fee is configured. The resulting
 * address + ABI are written to `deployments/<network>.json` so the API and
 * storefront can pick them up automatically.
 */
async function main() {
  const [deployer, arbiter] = await ethers.getSigners();
  const feeBps = 250; // 2.5%

  console.log(`Deploying Escrow to network "${network.name}"`);
  console.log(`  deployer: ${deployer.address}`);
  console.log(`  arbiter:  ${arbiter ? arbiter.address : deployer.address}`);

  const Escrow = await ethers.getContractFactory("Escrow");
  const escrow = await Escrow.deploy(
    arbiter ? arbiter.address : deployer.address,
    feeBps
  );
  await escrow.waitForDeployment();

  const address = await escrow.getAddress();
  console.log(`  Escrow deployed at: ${address}`);

  const artifact = await ethers.getContractFactory("Escrow");
  const deployment = {
    network: network.name,
    chainId: Number((await ethers.provider.getNetwork()).chainId),
    address,
    arbiter: arbiter ? arbiter.address : deployer.address,
    feeBps,
    abi: JSON.parse(artifact.interface.formatJson()),
    deployedAt: new Date().toISOString(),
  };

  const outDir = join(__dirname, "..", "deployments");
  if (!existsSync(outDir)) mkdirSync(outDir, { recursive: true });
  const outFile = join(outDir, `${network.name}.json`);
  writeFileSync(outFile, JSON.stringify(deployment, null, 2));
  console.log(`  Wrote deployment manifest -> ${outFile}`);
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
