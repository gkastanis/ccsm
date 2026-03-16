#!/usr/bin/env bash
# Display the full tech spec for a CCSM feature.
# Usage: find-feature.sh WTCH

set -euo pipefail

FEATURE="${1:?Usage: find-feature.sh <FEATURE_CODE>}"
DOCS_DIR="${DOCS_DIR:-$(dirname "$0")/../../../../docs/semantic}"

SPEC=$(find "$DOCS_DIR/tech/" -name "${FEATURE}_*.md" 2>/dev/null | head -1)

if [ -z "$SPEC" ]; then
  echo "Feature $FEATURE not found in $DOCS_DIR/tech/"
  echo "Available features:"
  ls "$DOCS_DIR/tech/"*.md 2>/dev/null | sed 's/.*\//  /' | sed 's/_.*$//' | sort -u
  exit 1
fi

cat "$SPEC"
