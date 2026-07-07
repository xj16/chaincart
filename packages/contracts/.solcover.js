/**
 * solidity-coverage configuration.
 *
 * The `mocks/` contracts are adversarial test doubles (a reverting ETH receiver
 * and a re-entrant seller). They exist only to exercise the real Escrow's
 * failure paths, so we exclude them from the coverage report — otherwise their
 * intentionally-unreached branches would understate the coverage of the actual
 * production contract.
 */
module.exports = {
  skipFiles: ["mocks/RevertingReceiver.sol", "mocks/ReentrantSeller.sol"],
};
