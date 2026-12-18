#!/bin/sh
set -eu
curl -sS -D /tmp/chat-headers.txt -o /tmp/chat-body.json \
  -X POST 'http://127.0.0.1:3099/api/concierge/chat' \
  -H 'content-type: application/json' \
  -H 'origin: http://127.0.0.1:3099' \
  --data-binary '{"message":"hola tengo una fuga"}'
echo '---HEADERS---'
cat /tmp/chat-headers.txt
echo '---BODY---'
head -c 800 /tmp/chat-body.json; echo
docker logs homestead_web_candidate_eef0bfb 2>&1 | tail -40
