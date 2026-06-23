#!/usr/bin/env bash
set -euo pipefail

DEST_ROOT=".agents"
INSTALL_EXTRAS=1

while [[ $# -gt 0 ]]; do
  case "$1" in
    --claude)
      DEST_ROOT=".claude"
      shift
      ;;
    --agents)
      DEST_ROOT=".agents"
      shift
      ;;
    --path)
      DEST_ROOT="$2"
      shift 2
      ;;
    --no-extras)
      INSTALL_EXTRAS=0
      shift
      ;;
    -h|--help)
      echo "Usage: ./install.sh [--agents|--claude|--path DIR] [--no-extras]"
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

mkdir -p "$DEST_ROOT/skills/solana-position-manager"
cp -R skill/. "$DEST_ROOT/skills/solana-position-manager/"

if [[ -f package-lock.json ]]; then
  cp package-lock.json "$DEST_ROOT/skills/solana-position-manager/package-lock.json"
fi

if [[ "$INSTALL_EXTRAS" -eq 1 ]]; then
  mkdir -p "$DEST_ROOT/commands" "$DEST_ROOT/agents" "$DEST_ROOT/rules"
  cp -R commands/. "$DEST_ROOT/commands/"
  cp -R agents/. "$DEST_ROOT/agents/"
  cp -R rules/. "$DEST_ROOT/rules/"
fi

echo "Installed solana-position-manager into $DEST_ROOT"
