# Ultraviolet 3.2.10 (latest) - all in one image
# Railway only uses this if railway.json asks for DOCKERFILE; the default here
# is Nixpacks. Kept as a deterministic fallback (e.g. if bufferutil fails to
# build under Nixpacks).
FROM node:24-alpine

LABEL summary="Ultraviolet 3.2.10 proxy image (wisp-js + EpoxyTransport)"

ENV NODE_ENV=production
WORKDIR /app

# bufferutil (a wisp-js dependency) is a native module with no musl prebuilds,
# so Alpine needs a toolchain to compile it.
RUN apk add --no-cache python3 make g++

COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY . .

EXPOSE 8080

CMD ["node", "src/index.js"]
