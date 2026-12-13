FROM node:24-bookworm-slim
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY tools/requirements.txt /tmp/requirements.txt
RUN apt-get update && apt-get install -y --no-install-recommends python3-venv ca-certificates \
 && python3 -m venv /opt/osm && /opt/osm/bin/pip install --no-cache-dir -r /tmp/requirements.txt \
 && rm -rf /var/lib/apt/lists/*
ENV PYTHON=/opt/osm/bin/python HOST=0.0.0.0 PLACES_DB=/data/catalog.sqlite
RUN mkdir /data && chown node:node /data
COPY src ./src
COPY web ./web
COPY examples ./examples
COPY tools ./tools
USER node
EXPOSE 3100
CMD ["node","src/cli.js","serve"]
