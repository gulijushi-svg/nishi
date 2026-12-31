#!/usr/bin/env bash
# Remote PWA deployment script. Invoked by GitHub Actions via:
#   ssh ... 'sudo bash -s -- <SHA> <BRANCH> <PKG>' < scripts/deploy-pwa-remote.sh
# Guarantees:
#   - Refuses to touch production if electricity code differs from what is live.
#   - Smoke-tests the new backend on an isolated port + temp data dir BEFORE touching production.
#   - Backs up server/, dist/, root JS modules, and package.json before swapping.
#   - Never touches .data/ or /etc/nishi-pwa-electricity.env.
#   - Automatically rolls back and restarts the old version if post-restart checks fail.
set -Eeuo pipefail

SHA="${1:?commit SHA required}"
BRANCH="${2:-unknown}"
PKG="${3:?package tarball path required}"
REMOTE=/opt/nishi/pwa
LIVE_URL=https://app.nishiapp.app
TS="$(date -u +%Y%m%d-%H%M%S)"
BK="/opt/nishi/pwa-backups/gha-${TS}-${SHA:0:7}"
STAGE="/tmp/nishi-pwa-release-${TS}-${SHA:0:7}"
SMOKE_DIR="/tmp/nishi-pwa-smoke-${TS}"
SMOKE_PORT=4199

stop_smoke() {
  if [ -n "${SMOKE_PID:-}" ] && kill -0 "$SMOKE_PID" 2>/dev/null; then
    kill "$SMOKE_PID" 2>/dev/null || true
    for _ in $(seq 1 20); do
      kill -0 "$SMOKE_PID" 2>/dev/null || break
      sleep 0.2
    done
    kill -9 "$SMOKE_PID" 2>/dev/null || true
  fi
  # The subshell that spawned node may also be cleaning up; ensure port 4199 is free before rm
  if command -v fuser >/dev/null 2>&1; then fuser -k "$SMOKE_PORT/tcp" 2>/dev/null || true; fi
  sleep 0.3
  unset SMOKE_PID
}

cleanup_stage() {
  set +e
  stop_smoke
  for _ in 1 2 3 4 5; do
    rm -rf "$STAGE" "$SMOKE_DIR" "${PKG:-}" 2>/dev/null && break
    sleep 0.4
  done
}

rollback() {
  local code=$?
  trap - ERR
  set +e
  if [ "$SWITCH_STARTED" != "1" ]; then
    echo "Pre-switch verification failed (exit $code). Production untouched." >&2
    cleanup_stage
    exit "$code"
  fi
  echo "!! Deployment failed after switching files (exit $code). Rolling back to $BK ..." >&2
  systemctl stop nishi-pwa
  if [ -d "$BK/server" ]; then
    rm -rf "$REMOTE/server"
    cp -a "$BK/server" "$REMOTE/server"
  fi
  mkdir -p "$REMOTE/dist"
  cp -a "$BK/dist/." "$REMOTE/dist/"
  for f in package.json pickup.js import.js calendar.js grades.js data.js; do
    if [ -f "$BK/$f" ]; then cp -a "$BK/$f" "$REMOTE/$f"; fi
  done
  systemctl restart nishi-pwa
  sleep 2
  systemctl is-active nishi-pwa
  if curl -fsS -m 10 "$LIVE_URL/api/status" >/dev/null; then
    echo "Rollback health check OK."
  else
    echo "Rollback health check FAILED — manual intervention required!" >&2
  fi
  cleanup_stage
  exit "$code"
}
trap rollback ERR

echo "==> [1/7] Unpacking $SHA ($BRANCH) into isolated staging dir"
SWITCH_STARTED=0
mkdir -p "$STAGE"
tar -xzf "$PKG" -C "$STAGE"
for required in server/index.mjs server/store.mjs server/services.mjs server/sessions.mjs server/teaching.mjs server/xuexitong.mjs server/pickup.mjs server/sf.mjs server/pdd.mjs server/pddAnti.mjs package.json pickup.js import.js calendar.js grades.js data.js dist/index.html dist/sw.js; do
  test -f "$STAGE/$required" || { echo "Missing required file in package: $required" >&2; false; }
done

echo "==> [2/7] Electricity freeze guard: comparing against currently running production"
node --input-type=module -e '
import fs from "node:fs";
function extractBlock(src, name) {
  const re = new RegExp("^(?:export\\s+)?(?:async\\s+)?(?:function|class)\\s+" + name + "\\b", "m");
  const m = src.match(re);
  if (!m) throw new Error("Missing symbol " + name);
  const b = src.indexOf("{", m.index);
  let depth = 0;
  for (let i = b; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return src.slice(m.index, i + 1);
  }
  throw new Error("Unbalanced braces for " + name);
}
const liveS = fs.readFileSync(process.argv[1] + "/server/services.mjs", "utf8");
const newS = fs.readFileSync(process.argv[2] + "/server/services.mjs", "utf8");
for (const sym of ["unwrapJsonLayers", "parseAreas", "parseElectricityRooms", "ElectricityClient"]) {
  if (extractBlock(liveS, sym) !== extractBlock(newS, sym)) {
    throw new Error("Electricity symbol changed in " + sym + " — deploy refused");
  }
}
for (const kw of ["electric", "Electric", "NISHI_ELEC", "functionUrl", "functionToken"]) {
  const a = liveS.split(/\r?\n/).filter(l => l.includes(kw)).join("\n");
  const b = newS.split(/\r?\n/).filter(l => l.includes(kw)).join("\n");
  if (a !== b) throw new Error("Electricity line drift on keyword " + kw + " — deploy refused");
}
const liveI = fs.readFileSync(process.argv[1] + "/server/index.mjs", "utf8");
const newI = fs.readFileSync(process.argv[2] + "/server/index.mjs", "utf8");
const lines = s => s.split(/\r?\n/).filter(l => l.toLowerCase().includes("electric") || l.includes("elecClient")).join("\n");
if (lines(liveI) !== lines(newI)) throw new Error("index.mjs electricity routes changed — deploy refused");
console.log("    Electricity code identical to live production.");
' "$REMOTE" "$STAGE"

echo "==> [3/7] Syntax check + isolated smoke test on port $SMOKE_PORT"
for f in "$STAGE"/server/*.mjs "$STAGE"/*.js; do node --check "$f"; done
mkdir -p "$SMOKE_DIR/data"
PID_CUR="$(systemctl show nishi-pwa -p MainPID --value)"
# Inherit electricity credentials from the running service's environment without printing them
(
  set -a
  eval "$(tr '\0' '\n' < "/proc/$PID_CUR/environ" | grep -E '^NISHI_ELEC_' || true)"
  set +a
  cd "$STAGE"
  HOST=127.0.0.1 PORT="$SMOKE_PORT" NISHI_DATA_DIR="$SMOKE_DIR/data" node server/index.mjs > "$SMOKE_DIR/server.log" 2>&1 &
  echo $! > "$SMOKE_DIR/pid"
)
SMOKE_PID="$(cat "$SMOKE_DIR/pid")"
for i in $(seq 1 30); do
  if curl -fsS -m 3 "http://127.0.0.1:$SMOKE_PORT/api/status" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
curl -fsS -m 5 "http://127.0.0.1:$SMOKE_PORT/api/status" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const j=JSON.parse(s);if(!j.ok)process.exit(1);console.log("    Smoke /api/status ok=true")})'
curl -fsS -m 5 "http://127.0.0.1:$SMOKE_PORT/" > "$SMOKE_DIR/index.html"
cmp -s "$SMOKE_DIR/index.html" "$STAGE/dist/index.html"
stop_smoke
rm -rf "$SMOKE_DIR"
echo "    Smoke test passed."

echo "==> [4/7] Backing up live code (NOT touching .data/ or electricity env) to $BK"
mkdir -p "$BK"
chmod 700 "$BK"
cp -a "$REMOTE/server" "$BK/server"
cp -a "$REMOTE/dist" "$BK/dist"
for f in package.json pickup.js import.js calendar.js grades.js data.js; do
  [ -f "$REMOTE/$f" ] && cp -a "$REMOTE/$f" "$BK/$f" || true
done
KEY_SHA_BEFORE="$(sha256sum "$REMOTE/.data/master.key" | awk '{print $1}')"
TOK_SHA_BEFORE="$(sha256sum "$REMOTE/.data/admin.token" | awk '{print $1}')"
ELEC_PERM_BEFORE="$(stat -c '%U:%G %a' /etc/nishi-pwa-electricity.env)"

echo "==> [5/7] Switching production files and restarting nishi-pwa"
SWITCH_STARTED=1
# Atomic server/ directory swap (no partial module mix, no stale leftover files)
rm -rf "$REMOTE/server.new"
cp -a "$STAGE/server" "$REMOTE/server.new"
mv "$REMOTE/server" "$REMOTE/server.ghatmp"
mv "$REMOTE/server.new" "$REMOTE/server"
rm -rf "$REMOTE/server.ghatmp"

# Atomic root JS/package.json updates
for f in package.json pickup.js import.js calendar.js grades.js data.js; do
  cp "$STAGE/$f" "$REMOTE/.$f.ghatmp"
  chmod 644 "$REMOTE/.$f.ghatmp"
  mv -f "$REMOTE/.$f.ghatmp" "$REMOTE/$f"
done

# Sync dist: keep old hashed assets so already-open pages do not 404, overwrite html/sw last
mkdir -p "$REMOTE/dist/assets"
for f in "$STAGE"/dist/assets/*; do
  [ -e "$f" ] || continue
  cp "$f" "$REMOTE/dist/assets/$(basename "$f")"
done
for f in "$STAGE"/dist/*; do
  base="$(basename "$f")"
  if [ -f "$f" ] && [ "$base" != "index.html" ] && [ "$base" != "sw.js" ] && [ "$base" != "admin.html" ]; then
    cp "$f" "$REMOTE/dist/$base"
  fi
done
[ -f "$STAGE/dist/admin.html" ] && cp "$STAGE/dist/admin.html" "$REMOTE/dist/admin.html"
cp "$STAGE/dist/sw.js" "$REMOTE/dist/sw.js"
cp "$STAGE/dist/index.html" "$REMOTE/dist/index.html"
chmod -R a+rX "$REMOTE/dist" "$REMOTE/server"
chmod a+r "$REMOTE/package.json" "$REMOTE"/*.js

systemctl restart nishi-pwa
for i in $(seq 1 20); do
  if [ "$(systemctl is-active nishi-pwa)" = "active" ]; then break; fi
  sleep 0.5
done
test "$(systemctl is-active nishi-pwa)" = "active"
sleep 2

echo "==> [6/7] Verifying session keys, .data permissions and electricity env untouched"
test "$(sha256sum "$REMOTE/.data/master.key" | awk '{print $1}')" = "$KEY_SHA_BEFORE"
test "$(sha256sum "$REMOTE/.data/admin.token" | awk '{print $1}')" = "$TOK_SHA_BEFORE"
test "$(stat -c '%U:%G %a' /etc/nishi-pwa-electricity.env)" = "$ELEC_PERM_BEFORE"
echo "    master.key & admin.token unchanged; electricity env untouched ($ELEC_PERM_BEFORE)."

echo "==> [7/7] Verifying live public HTTPS https://app.nishiapp.app"
curl -fsS -m 20 "$LIVE_URL/api/status" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{if(!JSON.parse(s).ok)process.exit(1)})'
curl -fsS -m 20 "$LIVE_URL/" > "$STAGE/live-index.html"
cmp -s "$STAGE/live-index.html" "$STAGE/dist/index.html"
MAIN_JS="$(grep -oE 'assets/main-[A-Za-z0-9_-]+\.js' "$STAGE/dist/index.html" | head -n1)"
MAIN_CSS="$(grep -oE 'assets/main-[A-Za-z0-9_-]+\.css' "$STAGE/dist/index.html" | head -n1)"
test -n "$MAIN_JS" && curl -fsS -m 20 "$LIVE_URL/$MAIN_JS" -o /dev/null
test -n "$MAIN_CSS" && curl -fsS -m 20 "$LIVE_URL/$MAIN_CSS" -o /dev/null
curl -fsS -m 25 -X POST -H 'Content-Type: application/json' -d '{}' "$LIVE_URL/api/electricity/zones" -o "$STAGE/zones.json"
node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")); if(!j.ok || !Array.isArray(j.items) || j.items.length===0) throw new Error("electricity zones items empty"); console.log("    Live electricity /api/electricity/zones OK, campuses=" + j.items.length)' "$STAGE/zones.json"

# Record deployed revision in a dotfile (serveStatic returns 404 for dotfiles) — safe & non-public
printf '%s %s %s\n' "$SHA" "$BRANCH" "$(date -u +%Y-%m-%dT%H:%M:%SZ)" > "$REMOTE/.deployed-sha"
chmod 600 "$REMOTE/.deployed-sha"

SWITCH_STARTED=0
trap - ERR
cleanup_stage
echo "DEPLOY SUCCESS: $SHA ($BRANCH), backup: $BK, assets: $MAIN_JS"
