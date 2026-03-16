#!/usr/bin/env bash
# Find a CCSM Logic ID in semantic docs.
# Usage: find-logic-id.sh WTCH-L1

set -euo pipefail

LOGIC_ID="${1:?Usage: find-logic-id.sh <LOGIC_ID>}"
DOCS_DIR="${DOCS_DIR:-$(dirname "$0")/../../../../docs/semantic}"

if [ ! -d "$DOCS_DIR/tech" ]; then
  echo "Error: No semantic docs found at $DOCS_DIR/tech"
  echo "Run the ccsm-semantic-docs skill to generate them first."
  exit 1
fi

grep -rn "\[$LOGIC_ID\]" "$DOCS_DIR/tech/" 2>/dev/null || \
  echo "Logic ID $LOGIC_ID not found in $DOCS_DIR/tech/"
