FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY public ./public
RUN mkdir -p /app/data

# Karaokê (roda com: node karaoke/server.js)
COPY karaoke/package.json karaoke/package-lock.json* ./karaoke/
RUN cd karaoke && npm install --omit=dev
COPY karaoke ./karaoke
RUN mkdir -p /app/karaoke/data

EXPOSE 3000
CMD ["node", "server.js"]
