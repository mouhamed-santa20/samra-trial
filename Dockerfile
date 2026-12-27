# SAMRA trial — Node 22 + SQLite. Build tools are installed only while npm compiles
# native modules (better-sqlite3, sharp) and removed afterwards.
FROM node:22-slim
WORKDIR /app
ENV NODE_ENV=production
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY package*.json ./
RUN npm install --omit=dev
RUN apt-get purge -y python3 make g++ && apt-get autoremove -y && rm -rf /root/.npm
COPY . .
ENV SAMRA_TRIAL=1
ENV SAMRA_DB=/tmp/samra/samra.db
EXPOSE 8080
CMD ["npm", "start"]
