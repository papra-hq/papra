# syntax = docker/dockerfile:1@sha256:572cebbc2b15e6f84c077742952674889cb63cd5e9b80abdffcbe587b6f19183

FROM node:26.15.1-slim@sha256:733cc443cf6497f7bbaa3e522c0367f36a806b53713eae68cbc28bfbc5e8849b AS base

LABEL fly_launch_runtime="Node.js"

ARG PNPM_VERSION=12.4.2
RUN npm install -g pnpm@${PNPM_VERSION}

WORKDIR /app

ENV NODE_ENV="production"

# -----------------

FROM base AS build

# Install packages needed by some node modules
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y build-essential node-gyp pkg-config python-is-python3

COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./

COPY packages/lecture/package.json ./packages/lecture/package.json
COPY packages/webhooks/package.json ./packages/webhooks/package.json
COPY packages/search-parser/package.json ./packages/search-parser/package.json
COPY packages/std/package.json ./packages/std/package.json
COPY apps/papra-server/package.json ./apps/papra-server/package.json

RUN pnpm install --frozen-lockfile --ignore-scripts

COPY packages/lecture ./packages/lecture
COPY packages/webhooks ./packages/webhooks
COPY packages/search-parser ./packages/search-parser
COPY packages/std ./packages/std
COPY apps/papra-server ./apps/papra-server

RUN pnpm --filter "@papra/app-server..." run build

RUN pnpm --filter @papra/app-server --prod deploy /app/production

# -----------------

FROM base
ENV NODE_ENV="production"
ENV PORT=1221

# Install Tesseract OCR
RUN apt-get update -qq && \
    apt-get install --no-install-recommends -y tesseract-ocr tesseract-ocr-all && \
    rm -rf /var/lib/apt/lists/*

COPY --from=build /app/production /app
COPY pnpm-workspace.yaml ./

EXPOSE 1221

# The command is overridden by Fly at runtime, see ./fly.toml
CMD [ "pnpm", "--silent", "start:with-migrations" ]
