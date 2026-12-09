# SCHEMACKOZO E-Commerce Manager — dashboard image (static files served by Nginx,
# which also proxies /api, /uploads and /socket.io to the API container).
# Build:  docker build -t schemackozo/ecommerce-manager-web -f admin-dashboard/Dockerfile .

# ---- build: Vite production bundle ---------------------------------------------
FROM node:22-alpine AS build
WORKDIR /app
COPY admin-dashboard/package.json admin-dashboard/package-lock.json ./
RUN npm ci --ignore-scripts
COPY admin-dashboard/ ./
RUN npm run build

# ---- runtime: unprivileged Nginx (listens on 8080, runs as a non-root user) -----
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY deploy/nginx/default.conf.template /etc/nginx/templates/default.conf.template
COPY deploy/nginx/security-headers.conf /etc/nginx/snippets/security-headers.conf
COPY --from=build /app/dist /usr/share/nginx/html

# Defaults for the template; docker-compose.yml sets them from .env.
ENV API_UPSTREAM=api:5000 \
    NGINX_REAL_IP_FROM=127.0.0.1 \
    CLIENT_MAX_BODY_SIZE=6m

EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8080/healthz || exit 1
