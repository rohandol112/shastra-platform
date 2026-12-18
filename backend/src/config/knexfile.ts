import dotenv from 'dotenv';
import { fileURLToPath } from 'node:url';
import { dirname, resolve } from 'node:path';
import type { Knex } from 'knex';

// knex changes cwd to the knexfile directory, so load .env from the project root explicitly.
const here = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(here, '../../.env') });

// Hardcoded off, and must stay identical to config/db.ts. This Postgres has
// TLS disabled server-side, so negotiating it fails with "The server does not
// support SSL connections"; the entrypoint runs this under `set -e`, so that
// failure is a boot loop rather than a warning.
const connection = {
  connectionString: process.env.DATABASE_URL,
  ssl: false as const
};

const config: Record<string, Knex.Config> = {
  development: {
    client: 'pg',
    connection,
    pool: { min: 2, max: 10 },
    migrations: {
      directory: '../migrations',
      extension: 'ts',
    },
  },
  production: {
    client: 'pg',
    connection,
    pool: { min: 2, max: 10 },
    migrations: {
      directory: '../migrations',
      extension: 'js',
    },
  },
};

export default config;
