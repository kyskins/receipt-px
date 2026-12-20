FROM node:24-bookworm-slim AS base
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /web
ENV NEXT_TELEMETRY_DISABLED=1
FROM base AS deps
COPY package*.json .npmrc ./
COPY prisma ./prisma
RUN npm ci
FROM deps AS migrate
COPY lib ./lib
COPY tsconfig.json ./
USER node
CMD ["sh","-c","npm run db:deploy && npm run db:seed"]
FROM deps AS build
COPY . .
RUN npm run build
FROM base AS runtime
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
COPY --from=build --chown=node:node /web/.next/standalone ./
COPY --from=build --chown=node:node /web/.next/static ./.next/static
COPY --from=build --chown=node:node /web/public ./public
USER node
EXPOSE 3000
CMD ["node","server.js"]
