# syntax=docker/dockerfile:1
# ChainCart storefront (Next.js). Built from the monorepo root.
#   docker build -f apps/storefront/Dockerfile -t chaincart-web .
FROM node:20-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/storefront/package.json apps/storefront/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci

COPY apps/storefront apps/storefront
# The browser talks to the API on the host-published port. Override with
# NEXT_PUBLIC_API_URL at build time for a different host.
ARG NEXT_PUBLIC_API_URL=http://localhost:4000/api
ENV NEXT_PUBLIC_API_URL=${NEXT_PUBLIC_API_URL}
RUN npm run build --workspace @chaincart/storefront

# ---- runtime ----
FROM node:20-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app

COPY package.json package-lock.json ./
COPY apps/storefront/package.json apps/storefront/package.json
COPY apps/api/package.json apps/api/package.json
COPY packages/contracts/package.json packages/contracts/package.json
RUN npm ci --omit=dev --workspace @chaincart/storefront

COPY --from=build /app/apps/storefront/.next apps/storefront/.next
COPY --from=build /app/apps/storefront/public apps/storefront/public
COPY --from=build /app/apps/storefront/next.config.mjs apps/storefront/next.config.mjs

ENV NEXT_PUBLIC_API_URL=http://localhost:4000/api
EXPOSE 3000
WORKDIR /app/apps/storefront
CMD ["npx", "next", "start", "-p", "3000"]
