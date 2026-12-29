#!/usr/bin/env bash
# Builds the pixelsound submodule to WebAssembly into public/pixelsound/.
# The output is committed, so Vercel serves it without needing Go.
# The pre-commit hook runs this when the submodule pointer changes.
set -euo pipefail

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
submodule="$root/pixelsound"

if [[ ! -f "$submodule/scripts/build.sh" ]]; then
  echo "pixelsound: submodule is not checked out; run: git submodule update --init" >&2
  exit 1
fi

# Git hooks and GUI clients may not load your shell profile.
if ! command -v go >/dev/null 2>&1 && [[ -x /usr/local/go/bin/go ]]; then
  export PATH="$PATH:/usr/local/go/bin"
fi

"$submodule/scripts/build.sh" "$root/public/pixelsound"
chmod a-x "$root/public/pixelsound/pixelsound.wasm"
