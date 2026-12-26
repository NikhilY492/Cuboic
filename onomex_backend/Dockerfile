# Build stage
FROM node:22-alpine AS builder

WORKDIR /app

# Copy shared workspace package first so file:../packages/shared resolves
COPY packages/shared ./packages/shared
COPY onomex_backend/package*.json ./onomex_backend/
COPY onomex_backend/prisma ./onomex_backend/prisma/

WORKDIR /app/onomex_backend
RUN npm install

# Build @onomex/shared (dist/ is gitignored)
RUN ./node_modules/.bin/tsc -p /app/packages/shared/tsconfig.json

# Copy backend source and build
COPY onomex_backend ./
RUN npx prisma generate
RUN npm run build

# Production stage
FROM node:22-alpine

WORKDIR /app

# Keep packages/shared alongside onomex_backend so the file: symlink resolves
COPY --from=builder /app/packages/shared ./packages/shared
COPY --from=builder /app/onomex_backend/node_modules ./onomex_backend/node_modules
COPY --from=builder /app/onomex_backend/dist ./onomex_backend/dist
COPY --from=builder /app/onomex_backend/package*.json ./onomex_backend/
COPY --from=builder /app/onomex_backend/prisma ./onomex_backend/prisma

WORKDIR /app/onomex_backend

# Expose the port the app runs on
EXPOSE 3000

# Command to run the application
CMD ["npm", "run", "start:prod"]
