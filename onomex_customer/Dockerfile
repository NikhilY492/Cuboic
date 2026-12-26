# Build stage
FROM node:22-alpine AS builder

WORKDIR /app

# Copy shared workspace package first so file:../packages/shared resolves
COPY packages/shared ./packages/shared
COPY onomex_customer/package*.json ./onomex_customer/

WORKDIR /app/onomex_customer
RUN npm install

# Build @onomex/shared (dist/ is gitignored)
RUN ./node_modules/.bin/tsc -p /app/packages/shared/tsconfig.json

COPY onomex_customer ./
RUN npm run build

# Production stage
FROM nginx:alpine

COPY --from=builder /app/onomex_customer/dist /usr/share/nginx/html

EXPOSE 80

CMD ["nginx", "-g", "daemon off;"]
