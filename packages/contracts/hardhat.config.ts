import { HardhatUserConfig } from "hardhat/config";
import "@nomicfoundation/hardhat-toolbox";

/**
 * ChainCart Hardhat configuration.
 *
 * The default network is the built-in in-process Hardhat Network — a FREE
 * local EVM devnet with no faucet and no real gas cost. `localhost` points at
 * a standalone `hardhat node` (see `npm run node`) so the storefront and API
 * can talk to a persistent JSON-RPC endpoint at http://127.0.0.1:8545.
 */
const config: HardhatUserConfig = {
  solidity: {
    version: "0.8.24",
    settings: {
      optimizer: {
        enabled: true,
        runs: 200,
      },
    },
  },
  networks: {
    hardhat: {
      chainId: 31337,
    },
    localhost: {
      url: "http://127.0.0.1:8545",
      chainId: 31337,
    },
  },
  gasReporter: {
    enabled: process.env.REPORT_GAS === "true",
    currency: "USD",
  },
  typechain: {
    outDir: "typechain-types",
    target: "ethers-v6",
  },
};

export default config;
