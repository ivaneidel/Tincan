# One image for every role in the simulated internet: phone, carrier NAT, relay/STUN.
FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    chromium iptables iproute2 conntrack iputils-ping procps && rm -rf /var/lib/apt/lists/*
WORKDIR /lab
RUN npm init -y >/dev/null && npm i --silent playwright-core@1.66.1 ws@8
ENV NODE_PATH=/lab/node_modules
CMD ["sleep","infinity"]
