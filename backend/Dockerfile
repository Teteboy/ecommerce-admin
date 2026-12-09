# SCHEMACKOZO E-Commerce Manager — API image
# Build:  docker build -t schemackozo/ecommerce-manager-api backend

# ---- build: compile TypeScript ------------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY tsconfig.json tsconfig.build.json ./
COPY src ./src
RUN npm run build

# ---- runtime: production dependencies and compiled code only ------------------
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    PORT=5000 \
    UPLOAD_PATH=/app/uploads
WORKDIR /app

# tini forwards SIGTERM so the API shuts down cleanly (closes sockets and the DB pool).
RUN apk add --no-cache tini

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=build /app/dist ./dist
COPY docker-entrypoint.sh /usr/local/bin/docker-entrypoint.sh

# Runs as the unprivileged "node" user; uploads are the only writable path.
RUN chmod 0755 /usr/local/bin/docker-entrypoint.sh \
 && mkdir -p /app/uploads \
 && chown node:node /app/uploads
USER node

EXPOSE 5000
VOLUME ["/app/uploads"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||5000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

ENTRYPOINT ["/sbin/tini", "--", "docker-entrypoint.sh"]
CMD ["node", "dist/server.js"]
