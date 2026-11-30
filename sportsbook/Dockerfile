# תמונה אחת לשני השירותים: ה-API ושירות הקליטה (הפקודה נקבעת ב-Task Definition)
FROM node:22-alpine
WORKDIR /app
ENV NODE_ENV=production
# חבילת תעודות ה-CA של Amazon RDS — לחיבור TLS מאומת למסד
ADD https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /etc/ssl/certs/rds-global-bundle.pem
ENV NODE_EXTRA_CA_CERTS=/etc/ssl/certs/rds-global-bundle.pem
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force
COPY src ./src
COPY public ./public
COPY scripts ./scripts
USER node
EXPOSE 8080 8090
CMD ["node", "src/api/server.js"]
