# Zero-dependency Node.js image for 100% free Roblox Studio MCP Server
FROM node:22-alpine
WORKDIR /app
COPY package.json index.js setup.js smithery.json smithery.yaml ./
COPY lib ./lib
COPY plugin ./plugin
ENV ROBLOX_BRIDGE_PORT=38890
CMD ["node", "index.js"]
