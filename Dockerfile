FROM node:22-bookworm-slim

RUN apt-get update && apt-get install -y --no-install-recommends \
    g++ \
    clang \
    python3 \
    openjdk-17-jdk-headless \
    tini \
    && rm -rf /var/lib/apt/lists/*

# Pre-compile <bits/stdc++.h> so C++ submissions compile faster
RUN STD_PATH=$(find /usr/include -name "stdc++.h" | head -n 1) && \
    clang++ -x c++-header "$STD_PATH" -o /usr/include/stdc++.h.pch -O0

# Unprivileged user that every submission runs as (see server/services/codeRunner.js).
# The server keeps its secrets in its own environment, which this user cannot read.
RUN groupadd --system --gid 10001 sandbox && \
    useradd --system --uid 10001 --gid sandbox --no-create-home --shell /usr/sbin/nologin sandbox

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

COPY server ./server

ENV NODE_ENV=production
EXPOSE 5000

# tini runs as PID 1 and reaps orphaned processes. Without it, children of finished
# submissions become zombies under Node (PID 1) and use up the sandbox process limit.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "server/index.js"]
