#!/bin/bash
# Starts a mock Space with the given env, runs the adapter test, prints what the server received.
cd "$(dirname "$0")"
export "$@"
PORT=7861 python3 mock_space.py > mock.log 2>&1 &
SRV=$!
for i in $(seq 1 30); do curl -s localhost:7861/gradio_api/info >/dev/null && break; sleep 1; done
LOG=$(grep -o '/tmp/[^ ]*calls.jsonl' mock.log)
SPACE_URL=http://127.0.0.1:7861 timeout 90 npx tsx test.mts > out.txt 2>&1; echo "exit=$?"; grep -E "^(OK|ERR)" out.txt; echo "noise lines: $(grep -vcE "^(OK|ERR)" out.txt)"
echo "server saw:"; [ -f "$LOG" ] && cat "$LOG" || echo "(nothing)"
kill $SRV 2>/dev/null; wait $SRV 2>/dev/null
