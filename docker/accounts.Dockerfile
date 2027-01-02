# Sign-in and its database (scripts/accounts-server.ts), for a console on Vercel.
# Mount a volume at /data, or every deploy deletes the accounts.
FROM node:24-bookworm-slim AS build
WORKDIR /app
COPY --from=oven/bun:1.3.13 /usr/local/bin/bun /usr/local/bin/bun
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --ignore-scripts
COPY . .
RUN NODE_ENV=production bun build scripts/accounts-server.ts --target=node --outfile=server.mjs

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=build /app/server.mjs ./
ENV NODE_ENV=production \
    BOT_ACCOUNTS=on \
    BOT_DATABASE=/data/chibu.sqlite
CMD ["node", "--disable-warning=ExperimentalWarning", "server.mjs"]
