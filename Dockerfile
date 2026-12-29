FROM oven/bun:1-alpine

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY . ./

# Railway mounts volumes at runtime, not build time.
# The /app/data directory will be mounted as a volume in Railway.
RUN mkdir -p /app/data

ENTRYPOINT ["bun", "run", "src/index.ts"]
