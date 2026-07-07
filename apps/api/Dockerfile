# syntax=docker/dockerfile:1
# ChainCart API (NestJS). Built from the monorepo root so npm workspaces resolve.
#   docker build -f apps/api/Dockerfile -t chaincart-api .
FROM node:20-alpine AS build
WORKDIR /app

# Install all workspace deps (root lockfile drives the whole monorepo).
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci

# Build only the API.
COPY tsconfig*.json ./
COPY apps/api apps/api
RUN npm run build --workspace @chaincart/api

# ---- runtime ----
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci --omit=dev --workspace @chaincart/api

COPY --from=build /app/apps/api/dist apps/api/dist

# The escrow deployment manifest is mounted/copied at run time (compose shares
# it from the contracts service via a volume); RPC_URL points at the chain.
ENV PORT=4000
ENV RPC_URL=http://chain:8545
ENV ESCROW_DEPLOYMENT=/deployments/localhost.json
EXPOSE 4000

# Simple healthcheck against the liveness route.
HEALTHCHECK --interval=10s --timeout=3s --retries=10 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "apps/api/dist/main.js"]
