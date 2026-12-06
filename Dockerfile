FROM node:22-alpine
WORKDIR /app
COPY package.json ./
COPY server ./server
COPY public ./public
COPY scripts ./scripts
ENV NODE_ENV=production PORT=8080 DATA_DIR=/data
VOLUME ["/data"]
EXPOSE 8080
HEALTHCHECK CMD wget -qO- http://localhost:8080/api/health || exit 1
CMD ["sh", "-c", "export PUBLIC_URL=\"${PUBLIC_URL:-$RENDER_EXTERNAL_URL}\"; exec node --no-warnings server/index.js"]
