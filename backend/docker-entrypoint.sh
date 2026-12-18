#!/bin/sh
set -e

# Sync the database schema on startup when enabled.
# Set RUN_DB_PUSH=true on exactly ONE service (the API) to avoid races.
if [ "$RUN_DB_PUSH" = "true" ]; then
  echo "Running database migrations..."
  npm run migrate:latest
fi

exec "$@"
