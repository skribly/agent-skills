FROM node:26-slim

ARG AGENT_PACKAGE=@anthropic-ai/claude-code

RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git gpg \
  && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /usr/share/keyrings/githubcli-archive-keyring.gpg \
  && echo "deb [arch=$(dpkg --print-architecture) signed-by=/usr/share/keyrings/githubcli-archive-keyring.gpg] https://cli.github.com/packages stable main" > /etc/apt/sources.list.d/github-cli.list \
  && apt-get update \
  && apt-get install -y --no-install-recommends gh \
  && apt-get purge -y curl gpg \
  && apt-get autoremove -y \
  && rm -rf /var/lib/apt/lists/*

RUN npm install -g "$AGENT_PACKAGE" && npm cache clean --force

COPY run-agent.mjs server/poll-issues.mjs /opt/agent-ci/

USER node
WORKDIR /home/node
ENTRYPOINT ["node", "/opt/agent-ci/poll-issues.mjs"]
