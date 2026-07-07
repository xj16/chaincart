# syntax=docker/dockerfile:1
# ChainCart devnet: a Hardhat node that deploys + seeds the escrow on boot and
# publishes the deployment manifest to a shared volume for the API to read.
#   docker build -f packages/contracts/Dockerfile -t chaincart-chain .
FROM node:20-alpine
WORKDIR /app

RUN apk add --no-cache bash

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci

COPY packages/contracts packages/contracts
RUN npm run compile --workspace @chaincart/contracts

COPY packages/contracts/docker-entrypoint.sh /usr/local/bin/entrypoint.sh
RUN chmod +x /usr/local/bin/entrypoint.sh

EXPOSE 8545
ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
