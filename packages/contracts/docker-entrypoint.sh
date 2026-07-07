#!/usr/bin/env bash
# Boot a Hardhat devnet, deploy + seed the escrow, and publish the deployment
# manifest to the shared /deployments volume so the API can read it. The node
# then stays in the foreground as PID 1's child.
set -euo pipefail

cd /app/packages/contracts

echo "[chain] starting Hardhat node on 0.0.0.0:8545…"
npx hardhat node --hostname 0.0.0.0 --port 8545 &
NODE_PID=$!

echo "[chain] waiting for JSON-RPC…"
until node -e "fetch('http://127.0.0.1:8545',{method:'POST',headers:{'content-type':'application/json'},body:'{\"jsonrpc\":\"2.0\",\"id\":1,\"method\":\"eth_blockNumber\",\"params\":[]}'}).then(r=>r.ok?process.exit(0):process.exit(1)).catch(()=>process.exit(1))" 2>/dev/null; do
  sleep 1
done

echo "[chain] deploying escrow…"
npx hardhat run scripts/deploy.ts --network localhost

if [ "${SEED_ON_BOOT:-true}" = "true" ]; then
  echo "[chain] seeding demo orders…"
  npx hardhat run scripts/seed.ts --network localhost
fi

# Publish the manifest to the shared volume (if mounted at /deployments).
if [ -d /deployments ]; then
  cp deployments/localhost.json /deployments/localhost.json
  echo "[chain] published deployment manifest to /deployments/localhost.json"
fi

echo "[chain] devnet ready. Tailing node…"
wait "$NODE_PID"
