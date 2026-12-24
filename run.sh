cd "$(dirname "$0")"; node test.js | tail -1 & for i in 1 2 3 4; do (timeout 50 node ui.test.js $i || echo "FAIL part $i") & done; wait
