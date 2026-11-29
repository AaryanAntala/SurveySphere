# Build the web app
FROM node:24-slim AS web
WORKDIR /app/web
COPY web/package*.json ./
RUN npm ci
COPY web/ ./
RUN npm run build

# Build the server
FROM node:24-slim AS server
WORKDIR /app/server
COPY server/package*.json ./
RUN npm ci
COPY server/ ./
RUN npm run build && npm prune --omit=dev

# Runtime: one container serves the UI and /api on port 3000
FROM node:24-slim
# ffmpeg cuts each speaker's turn out of the interview recording for the after-interview transcript.
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production PORT=3000 DATA_DIR=/data
WORKDIR /app
COPY --from=server /app/server/dist ./server/dist
COPY --from=server /app/server/node_modules ./server/node_modules
COPY --from=server /app/server/package.json ./server/
COPY --from=web /app/web/dist ./web/dist
COPY survey ./survey
RUN mkdir -p /data
EXPOSE 3000
CMD ["node", "server/dist/index.js"]
