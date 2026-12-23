# Laboura server image.
# One image runs both the web server and the worker; the host's start
# command chooses which one (PROCESS_ROLE=web / PROCESS_ROLE=worker).
#
# The build is the same one Render runs: `npm run build` makes the API (dist/),
# the staff web app (web/dist) and the Laboura Field web app (field/dist).
# The server finds web/dist and field/dist from the working directory (/app).
FROM node:24.21.0-bookworm-slim

# openssl: Prisma needs it. ca-certificates: calls to WhatsApp, Supabase, TeleCMI.
RUN apt-get update \
    && apt-get install -y --no-install-recommends openssl ca-certificates \
    && rm -rf /var/lib/apt/lists/*

WORKDIR /app

# Install first (cached while the package files do not change).
COPY package.json package-lock.json ./
COPY prisma ./prisma
RUN npm ci --include=dev --no-audit --no-fund

COPY . .
RUN npx prisma generate && npm run build \
    && test -f dist/main.js && test -f dist/worker.js

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

# Overridden per process by the host's start command.
CMD ["npm", "run", "start:prod"]
