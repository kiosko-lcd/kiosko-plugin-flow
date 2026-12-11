#!/usr/bin/env bash
# End to end, with your real agent sessions, read only: this plugin and the
# agents plugin linked into a sandboxed Kiosko (docs/sandbox.md of Kiosko), two
# virtual 1920×462 bars, one with the flow, one with the week. The agents plugin reads the
# hook's folder and Claude Code's folders by absolute path (the sandbox has
# a home of its own), with `reap` off, so nothing is written there. Four
# phases, Kiosko restarted between them on the same sandbox folder (so the
# history in its cache folder lives on, and the restarts are gaps):
#
#   1. widget   the bar on a panel, for [minutes] (default 11): frames, CPU, memory;
#   2. hidden   no widget, the history's background switch on (a record without holes), 4 min;
#   3. nothing  no widget, no switch: what Kiosko costs without the plugin's work, 4 min;
#   4. reboot   the history in RAM deleted first (as a reboot would), the bars, 3 min:
#               the week's summary on disk carries on;
#   5. back     the bars again, 1 min: the gaps of phase 3 and the restarts drawn.
#
# It saves frames, the history file, the week's summary files, the sources'
# state and the CPU and memory of Kiosko and the plugin's process in $E2E_OUT
# (or the sandbox's out/). They hold your real project names: keep them private.
#
#   scripts/e2e-sandbox.sh <kiosko checkout> <port> [agents plugin checkout] [minutes, default 11]
#
# Run it under a memory cap:
#   systemd-run --user --scope -q -p MemoryMax=6G -p MemorySwapMax=0 scripts/e2e-sandbox.sh …
set -euo pipefail
[ $# -ge 2 ] || { sed -n '2,21p' "$0" | sed 's/^# \{0,1\}//'; exit 2; }
kiosko="$(cd "$1" && pwd)"; port="$2"
plugin="$(cd "$(dirname "$0")/.." && pwd)"
agents="$(cd "${3:-$plugin/../kiosko-plugin-agents}" && pwd)"; minutes="${4:-11}"
dir="$(mktemp -d "${TMPDIR:-/tmp}/flow-e2e-XXXXXX")"
out="${E2E_OUT:-$dir/out}"; mkdir -p "$out"
cli=(node --conditions=source "$kiosko/packages/server/src/cli.ts")
home="$HOME"

config() { # $1: with the widget (yes/no), $2: background switch (true/false)
  local tiles='[]' week='[]'
  [ "$1" = yes ] && tiles='[{ "id": "t1", "x": 0, "y": 0, "w": 1, "h": 1, "chrome": "card", "widgets": [{ "id": "flow", "type": "flow/timeline", "options": {} }] }]'
  [ "$1" = yes ] && week='[{ "id": "t2", "x": 0, "y": 0, "w": 1, "h": 1, "chrome": "card", "widgets": [{ "id": "week", "type": "flow/week", "options": {} }] }]'
  cat > "$dir/config.json" <<EOF
{
  "version": 1, "locale": "es", "theme": "midnight",
  "sources": {
    "agents/sessions": {
      "dir": "$home/.aimonitor/sessions", "reap": false, "zombieMs": 900000,
      "claudeDirs": ["$home/.claude-personal", "$home/.claude"],
      "agyDir": "$home/.gemini/antigravity-cli", "codexDir": "$home/.codex"
    },
    "flow/history": { "background": $2 }
  },
  "screens": [{
    "id": "bar", "name": "Bar", "enabled": true, "width": 1920, "height": 462, "device": { "driver": "virtual" }, "maxFps": 2,
    "pixelShift": { "enabled": false, "amplitude": 0, "periodMs": 480000 },
    "pages": [{ "id": "flow", "name": "Flow", "enabled": true, "grid": { "cols": 1, "rows": 1, "gap": 0, "padding": 8 }, "tiles": $tiles }]
  }, {
    "id": "week", "name": "Week", "enabled": true, "width": 1920, "height": 462, "device": { "driver": "virtual" }, "maxFps": 2,
    "pixelShift": { "enabled": false, "amplitude": 0, "periodMs": 480000 },
    "pages": [{ "id": "week", "name": "Week", "enabled": true, "grid": { "cols": 1, "rows": 1, "gap": 0, "padding": 8 }, "tiles": $week }]
  }]
}
EOF
}

tree() { local p; echo "$1"; for p in $(pgrep -P "$1" || true); do tree "$p"; done; }
cputicks() { local t=0 p; for p in $(tree "$1"); do t=$((t + $(awk '{ print $14 + $15 }' "/proc/$p/stat" 2>/dev/null || echo 0))); done; echo "$t"; }
rsskb() { local p; for p in $(tree "$1"); do printf '%s %s KB %s\n' "$p" "$(awk '/^VmRSS/ { print $2 }' "/proc/$p/status" 2>/dev/null || echo 0)" "$(tr '\0' ' ' < "/proc/$p/cmdline" 2>/dev/null | cut -c1-90)"; done; }

KIOSKO_SANDBOX="$dir" "${cli[@]}" plugins link "$plugin" >/dev/null
KIOSKO_SANDBOX="$dir" "${cli[@]}" plugins link "$agents" >/dev/null

phase() { # $1 name, $2 widget, $3 background, $4 minutes, $5 frames every n×10 s (0: none)
  config "$2" "$3"
  /datos/tmp/kiosko-sandbox.sh "$kiosko" "$port" "$dir" -- --config "$dir/config.json" > "$dir/kiosko-$1.log" 2>&1 &
  local pid=$!
  for _ in $(seq 90); do curl -fsS "http://127.0.0.1:$port/api/version" >/dev/null 2>&1 && break; sleep 1; done
  echo "$1: sandbox $dir (Kiosko pid $pid)"
  sleep 30 # settle: the plugins load, the first reads
  local t0 c0 t1 c1 end n=0
  t0=$(date +%s.%N); c0=$(cputicks "$pid")
  end=$(( $(date +%s) + $4 * 60 ))
  while [ "$(date +%s)" -lt "$end" ]; do
    n=$((n + 1))
    if [ "$5" -gt 0 ] && [ $((n % $5)) -eq 1 ]; then
      curl -fsS "http://127.0.0.1:$port/api/screens/bar/frame.png" -o "$out/$1-$n.png" || true
      curl -fsS "http://127.0.0.1:$port/api/screens/week/frame.png" -o "$out/$1-week-$n.png" || true
    fi
    [ $((n % 6)) -eq 1 ] && rsskb "$pid" > "$out/$1-rss-$n.txt"
    sleep 10
  done
  t1=$(date +%s.%N); c1=$(cputicks "$pid")
  echo "$1: $(echo "($c1 - $c0) / $(getconf CLK_TCK) / ($t1 - $t0) * 100" | bc -l | xargs printf '%.2f')% of one core over $(echo "$t1 - $t0" | bc | xargs printf '%.0f') s" | tee -a "$out/cpu.txt"
  rsskb "$pid" | tee "$out/$1-rss.txt"
  [ "$5" -gt 0 ] && curl -fsS "http://127.0.0.1:$port/api/screens/bar/frame.png" -o "$out/$1-last.png" || true
  [ "$5" -gt 0 ] && curl -fsS "http://127.0.0.1:$port/api/screens/week/frame.png" -o "$out/$1-week-last.png" || true
  curl -fsS "http://127.0.0.1:$port/api/state" -o "$out/$1-state.json" || true
  curl -fsS "http://127.0.0.1:$port/api/plugins" -o "$out/$1-plugins.json" || true
  find "$dir" -path '*kiosko-cache/flow/history.json' -exec cp {} "$out/$1-history.json" \; 2>/dev/null || true
  kill "$pid"; wait "$pid" 2>/dev/null || true
  sleep 3
  # The week's summary, as Kiosko left it on disk.
  find "$dir" -path '*/flow/week.json' -not -path '*kiosko-cache*' -exec cp {} "$out/$1-week.json" \; 2>/dev/null || true
  find "$dir" -path '*/flow/week-live.json' -not -path '*kiosko-cache*' -exec cp {} "$out/$1-week-live.json" \; 2>/dev/null || true
}

phase widget yes false "$minutes" 6
phase hidden no true 4 0
phase nothing no false 4 0
find "$dir" -path '*kiosko-cache/flow/history*.json' -delete 2>/dev/null || true
phase reboot yes false 3 3
phase back yes false 1 3
grep -iE "flow|agents" "$dir"/kiosko-*.log | grep -viE "^\s*$" | tail -60 > "$out/log.txt" || true
echo "frames, history, CPU and memory in $out; the sandbox folder $dir (rm -rf it when done)"
