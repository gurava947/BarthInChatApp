# INChat on one small server: see docs/DEPLOY-AWS.md. Node 22. The first stage builds the web app with Vite,
# the second stage runs server.mjs, which also serves the built pages.
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY . .
# Public client values only; Vite bakes them into the bundle at build time.
ARG VITE_SUPABASE_URL
ARG VITE_SUPABASE_PUBLISHABLE_KEY
ARG VITE_CHAT_BACKEND=sqlite
# A small server has little memory to spare for the build.
ENV NODE_OPTIONS=--max-old-space-size=1024
RUN npm run build

FROM node:22-alpine
WORKDIR /app
# Makes the lighter copies of videos for slow networks (server/renditions.mjs).
RUN apk add --no-cache ffmpeg
ENV NODE_ENV=production INCHAT_PORT=3005 HOST=0.0.0.0
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY server.mjs account.mjs features.mjs groups.mjs ./
COPY server ./server
COPY --from=build /app/dist ./dist
# Without Postgres (INCHAT_HOSTED unset) the database and uploads live here; mount a volume on it to keep them.
RUN mkdir -p data && chown node:node data
USER node
EXPOSE 3005
CMD ["node", "server.mjs"]
