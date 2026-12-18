#!/usr/bin/env bash
set -euo pipefail

log() {
  printf '[entrypoint] %s\n' "$*" >&2
}

snapshot_path="${SNAPSHOT_PATH:-data/catalog/books.json}"
db_path="${LANCEDB_PATH:-.data/lancedb}"

if [[ -z "${OPENCODE_API_KEY:-}" || -z "${OPENCODE_API_KEY//[[:space:]]/}" ]]; then
  log "ERROR: OPENCODE_API_KEY is required to start the API (query embeddings and index builds use it). Set it in the server environment or .env file."
  exit 1
fi

if [[ ! -d "$db_path/books.lance" ]]; then
  if [[ ! -f "$snapshot_path" ]]; then
    log "ERROR: Catalog snapshot not found at $snapshot_path; cannot build the LanceDB index."
    exit 1
  fi
  log "LanceDB index not found at $db_path; building from $snapshot_path..."
  bun scripts/embed.ts --snapshot "$snapshot_path" --db-path "$db_path"
else
  log "Reusing existing LanceDB index at $db_path."
fi

exec bun apps/api/src/index.ts
