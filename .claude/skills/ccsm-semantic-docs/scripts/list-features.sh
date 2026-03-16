#!/usr/bin/env bash
# List all documented CCSM features from the business index.
# Usage: list-features.sh

set -euo pipefail

DOCS_DIR="${DOCS_DIR:-$(dirname "$0")/../../../../docs/semantic}"
INDEX="$DOCS_DIR/00_BUSINESS_INDEX.md"

if [ ! -f "$INDEX" ]; then
  echo "Error: No business index found at $INDEX"
  echo "Run the ccsm-semantic-docs skill to generate it first."
  exit 1
fi

# Extract the Feature Registry table.
sed -n '/^## 2\. Feature Registry/,/^## [0-9]/p' "$INDEX" | head -n -1
