# Deployment Guide — Coolify on a single VPS

Target: Hostinger KVM 8 (8 vCPU / 32 GB RAM / Ubuntu 24.04 with Coolify), ~2,000 users.

## Architecture

Two independent Coolify resources (microservices), joined by one shared Docker network:

```
                        ┌────────────────────────────────────────┐
 Internet ── Coolify ──►│ coding-platform stack                  │
 (traefik proxy)        │  api (Express)  worker x2 (judge jobs) │
                        │  postgres  redis  rabbitmq             │
                        └───────────────┬────────────────────────┘
                                        │ judge0-shared network (internal)
                        ┌───────────────▼────────────────────────┐
                        │ judge0 stack (NOT exposed publicly)    │
                        │  judge0-server  judge0-workers (x4)    │
                        │  judge0-db  judge0-redis               │
                        └────────────────────────────────────────┘
```

- `docker-compose.yml` (repo root) — backend stack
- `judge0-deploy/docker-compose.yml` — Judge0 stack
- `.env.example` — the single env file both stacks read

## Is KVM 8 enough for 2k users?

**Yes, comfortably.** Sizing built into the compose files:

| Service | CPU limit | Memory limit |
|---|---|---|
| API | 2 | 1.5 GB |
| Judge workers (x2) | 1 each | 512 MB each |
| PostgreSQL | 2 | 4 GB |
| Redis + RabbitMQ | 1.5 | 1.8 GB |
| Judge0 (server + 4 sandboxes + db + redis) | ~6 peak | ~6.5 GB |

2k registered users ≈ 100–300 concurrent during a contest — trivial for one Node process. The real bottleneck is **judging throughput**: 4 parallel Judge0 sandboxes ≈ 4–8 submissions/sec for typical problems. For a big simultaneous contest, raise `JUDGE0_WORKER_COUNT` to 6 and `WORKER_REPLICAS` to 4 in `.env` and redeploy — the queue absorbs bursts either way (submissions just judge a few seconds later).

---

## Filling in .env (do this first)

```bash
cp .env.example .env
```

Generate all six required secrets in one shot and paste them in:

```bash
echo "JWT_SECRET=$(openssl rand -hex 32)"
echo "POSTGRES_PASSWORD=$(openssl rand -hex 16)"
echo "REDIS_PASSWORD=$(openssl rand -hex 16)"
echo "RABBITMQ_PASSWORD=$(openssl rand -hex 16)"
echo "JUDGE0_AUTH_TOKEN=$(openssl rand -hex 32)"
echo "JUDGE0_SECRET_KEY_BASE=$(openssl rand -hex 64)"
echo "JUDGE0_POSTGRES_PASSWORD=$(openssl rand -hex 16)"
echo "JUDGE0_REDIS_PASSWORD=$(openssl rand -hex 16)"
```

Then set your domains: `FRONTEND_URL` and `CORS_ORIGINS` to your frontend's URL.
Everything under the OPTIONAL sections (Google OAuth, Twilio, SMTP, Kafka) can stay
empty — those login methods simply stay disabled until you fill them.

⚠️ `JUDGE0_AUTH_TOKEN` must be the **same value** in both Coolify resources (backend stack and Judge0 stack).

## Step 0 — Host prerequisite for Judge0 (one-time, needs reboot)

Judge0 1.13.1 requires **cgroup v1**; Ubuntu 24.04 defaults to cgroup v2. SSH into the VPS (`root@195.35.7.46`) and run:

```bash
sed -i 's/GRUB_CMDLINE_LINUX="/GRUB_CMDLINE_LINUX="systemd.unified_cgroup_hierarchy=0 /' /etc/default/grub
update-grub
reboot
```

Verify after reboot: `stat -fc %T /sys/fs/cgroup/` should print `tmpfs` (v1), not `cgroup2fs`.

> Skipping this makes every submission fail with "Internal Error" inside Judge0.

## Step 1 — Create the shared network (one-time)

```bash
docker network create judge0-shared
```

## Step 2 — Deploy the Judge0 stack

1. Coolify → **+ New Resource** → **Docker Compose** → point it at this Git repository.
2. Set **Base Directory** to `/judge0-deploy` (Coolify will use its `docker-compose.yml`).
3. In the resource's **Environment Variables**, set (values from your `.env`):
   - `JUDGE0_SECRET_KEY_BASE` (`openssl rand -hex 64`)
   - `JUDGE0_AUTH_TOKEN` (`openssl rand -hex 32`) — the backend uses this same value
   - `JUDGE0_POSTGRES_PASSWORD`, `JUDGE0_REDIS_PASSWORD`
   - `JUDGE0_WORKER_COUNT=4`
4. **Do not assign a public domain** — the backend reaches it internally via `http://judge0-server:2358`.
5. Deploy, then verify from the VPS:

```bash
docker run --rm --network judge0-shared curlimages/curl \
  -H "X-Auth-Token: <JUDGE0_AUTH_TOKEN>" http://judge0-server:2358/languages
```

## Step 3 — Deploy the backend stack

1. Coolify → **+ New Resource** → **Docker Compose** → same repository, Base Directory `/` (root `docker-compose.yml`).
2. Environment variables (from `.env.example`): set at minimum
   - `JWT_SECRET`, `POSTGRES_PASSWORD`, `REDIS_PASSWORD`, `RABBITMQ_PASSWORD`
   - `JUDGE0_AUTH_TOKEN` (same value as the Judge0 stack)
   - `CORS_ORIGINS=https://your-frontend-domain.com`
3. Assign your API **domain** to the `api` service (e.g. `api.yourdomain.com`) — Coolify provisions HTTPS automatically. If you use the domain routing, you can remove the `ports:` mapping from the `api` service.
4. Deploy. The API runs `prisma db push` automatically on start (`RUN_DB_PUSH=true`), creating all tables on first boot.

## Step 4 — Smoke test

```bash
curl https://api.yourdomain.com/health          # {"status":"OK"}
curl https://api.yourdomain.com/health/ready    # {"status":"OK","database":"connected"}
```

Then end-to-end: register a user → create a problem + test cases (admin) → `POST /api/portal/submissions` → poll the submission until `ACCEPTED`.

To create the first admin: register normally, then on the VPS:

```bash
docker exec -it <postgres-container> psql -U platform -d coding_platform \
  -c "UPDATE users SET role='ADMIN' WHERE email='you@example.com';"
```

## Updating

Push to the Git branch Coolify watches — it rebuilds and redeploys. Schema changes are applied by `prisma db push` on API start.

## Backups

- Enable Coolify's scheduled backups for the two Postgres volumes (`postgres-data`, `judge0-db-data`), or keep the Hostinger weekly VPS snapshot as a minimum.
- Redis and RabbitMQ hold only transient data (cache/queues) — no backup needed.

## Operational notes

- **Logs:** Coolify → resource → Logs (or `docker logs -f <container>`).
- **Scaling for a contest:** set `WORKER_REPLICAS=4`, `JUDGE0_WORKER_COUNT=6`, redeploy both stacks. Revert after.
- **Kafka is optional and off by default** (`KAFKA_ENABLED=false`). Without it, clients poll submission status; websocket push events require adding a Kafka broker, which is unnecessary at this scale.
- **Judge0 must never be exposed publicly** — it executes arbitrary code. It is protected both by the internal-only network and by `JUDGE0_AUTH_TOKEN`.
- RabbitMQ's management UI is not exposed; if needed, temporarily add `- "15672:15672"` to its ports, and remove after use.
