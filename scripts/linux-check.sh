#!/usr/bin/env bash
# The parts of the gate that run on Linux, each with its exit code and time: in a cloud session, a CI runner or a
# local container. Run it in a clone with the machine's own Node 24, never in a Windows checkout's folder.
#
#   scripts/linux-check.sh                    install, then every step
#   scripts/linux-check.sh -- <spec> ...      the same, then these e2e specs under xvfb (none named: all)
#
# As root, once: apt-get install -y xvfb xauth libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgbm1 \
#   libgtk-3-0 libasound2 libxss1 libxtst6 libnotify4 libsecret-1-0 procps lsof xclip
# (node-pty compiles in `npm ci`: python3, make and g++ must be there; node:24-bookworm has them.)
#
# In Docker, on a machine that also works (from a Git Bash; the clone lives in the container, not on a mount):
#   git bundle create <dir>/drey.bundle HEAD main
#   docker run -d --name drey-linux --init --cpuset-cpus 0-7 --memory 8g --shm-size 1g \
#     --security-opt seccomp=unconfined -v <dir>:/ship:ro node:24-bookworm sleep infinity
# `seccomp=unconfined` lets Electron's sandbox make its user namespace; run the script as the user `node`, not root.
set -uo pipefail
cd "$(dirname "$0")/.."

logs="${LINUX_CHECK_LOGS:-/tmp/drey-linux-check}"
mkdir -p "$logs"
failed=0

step() {
  local name="$1" start=$SECONDS code=0
  shift
  "$@" >"$logs/$name.log" 2>&1 || code=$?
  echo "$name: exit $code, $((SECONDS - start)) s ($logs/$name.log)"
  [ "$code" -eq 0 ] || failed=1
}

if [ "$(uname -s)" != Linux ]; then
  echo 'this script checks Drey on Linux; on Windows the gate is npm run test:all' >&2
  exit 2
fi

echo "$(nproc) CPUs, Node $(node --version)"
step install npm ci
step lint npm run lint
step typecheck npm run typecheck
step cycles npm run cycles
step drawio npm run fetch:drawio
step build npm run build
step test-app npm run test:app
step test-plugins npm run test:plugins
if [ "${1:-}" = -- ]; then
  shift
  step sample-plugins env DREY_BUILD_SAMPLE_PLUGINS=1 npm run build:plugins
  export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-$HOME/.cache/ms-playwright}" # a run has a HOME of its own
  step e2e xvfb-run -a npm run e2e:run -- "$@"
fi
exit "$failed"
