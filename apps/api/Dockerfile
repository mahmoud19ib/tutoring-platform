FROM node:24-alpine
WORKDIR /app
COPY apps/api/package.json ./apps/api/package.json
COPY apps/api/src ./apps/api/src
COPY packages/shared ./packages/shared
WORKDIR /app/apps/api
ENV NODE_ENV=production DATABASE_PATH=/data/tutoring.db PORT=4000
VOLUME ["/data"]
EXPOSE 4000
CMD ["node", "src/server.ts"]
