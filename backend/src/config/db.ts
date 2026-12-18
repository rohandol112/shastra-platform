import knex from 'knex';
import { env } from './env';

// Single shared pool. Uses env.ts (which loads dotenv first) so DATABASE_URL
// is always resolved regardless of import order.
const db = knex({
  client: 'pg',
  connection: {
    connectionString: env.databaseUrl,
    // Hardcoded off: this deployment's Postgres has TLS disabled server-side,
    // so any attempt to negotiate it fails with "The server does not support
    // SSL connections". The entrypoint runs migrations under `set -e`, so that
    // is a container boot loop, not a warning — DB_SSL=true took production
    // down. It is deliberately NOT env-driven so a stray variable cannot do
    // that again. Secure this link at the network layer (internal Docker
    // network or a firewall on the Postgres port) rather than here.
    ssl: false,
  },
  // Sized for exam load, not idle browsing. Every authenticated request may take
  // a connection, and the client polls a running submission every 1.2s, so a
  // 10-connection ceiling starves under a few hundred concurrent students.
  // Postgres max_connections is 100; keep (API + worker replicas) x max under
  // that with headroom for migrations and psql.
  // No acquire timeout on purpose: during a burst a request should wait for a
  // connection rather than be failed, and long code execution must never be cut
  // short. idleTimeoutMillis only recycles connections sitting unused in the
  // pool — it cannot interrupt an in-flight query or a running submission.
  pool: {
    min: env.dbPoolMin,
    max: env.dbPoolMax,
    idleTimeoutMillis: 30_000,
  },
});

export default db;
