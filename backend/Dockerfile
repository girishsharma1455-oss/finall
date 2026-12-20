FROM node:22-alpine AS base
WORKDIR /app

COPY package.json package-lock.json* ./
RUN npm ci --omit=dev

COPY prisma/ prisma/
RUN npx prisma generate

COPY tsconfig.json ./
COPY src/ src/

RUN mkdir -p data

ENV NODE_ENV=production PORT=4000
EXPOSE 4000
USER node
CMD ["npx", "tsx", "src/index.ts"]
