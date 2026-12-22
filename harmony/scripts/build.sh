#!/usr/bin/env bash
# Debug HAP only. Keep dependency registries, signing, and SDK paths local.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -n "${COMMANDLINE_TOOL_DIR:-}" ]]; then
  tools="${COMMANDLINE_TOOL_DIR%/}/command-line-tools"
  if [[ ! -d "$tools/bin" ]]; then
    tools="${COMMANDLINE_TOOL_DIR%/}"
  fi
  if [[ -d "$tools/sdk" && -z "${DEVECO_SDK_HOME:-}" ]]; then
    export DEVECO_SDK_HOME="$tools/sdk"
  fi
  export PATH="$tools/bin:$tools/tool/node/bin:$PATH"
fi
for tool in node ohpm hvigorw; do
  if ! command -v "$tool" >/dev/null; then
    echo "Missing $tool. Install the official HarmonyOS Command Line Tools and configure PATH (see harmony/BUILD.md)." >&2
    exit 127
  fi
done

if ! command -v unzip >/dev/null; then
  echo "Install unzip to validate the debug HAP." >&2
  exit 127
fi

if [[ -n "${DEVECO_SDK_HOME:-}" && ! -d "$DEVECO_SDK_HOME" ]]; then
  echo "DEVECO_SDK_HOME must point to the SDK directory bundled with the official Command Line Tools, not the tools bin directory." >&2
  exit 78
fi

ohpm install
(cd entry && ohpm install)
hvigorw assembleHap --mode module -p product=default -p module=entry@default -p buildMode=debug --no-daemon

shopt -s nullglob
packages=(entry/build/default/outputs/default/*.hap)
if (( ${#packages[@]} == 0 )); then
  echo "Hvigor completed without an entry HAP. Check the product and target output directory." >&2
  exit 1
fi
for hap in "${packages[@]}"; do
  unzip -tqq "$hap"
  listing="$(unzip -Z1 "$hap")"
  for part in module.json resources.index ets/modules.abc; do
    if ! grep -Fxq "$part" <<<"$listing"; then
      echo "$hap is missing $part" >&2
      exit 1
    fi
  done
  printf 'HAP contents checked (signature not verified): %s\n' "$hap"
done
