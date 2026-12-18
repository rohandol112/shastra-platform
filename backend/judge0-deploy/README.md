# Judge0 Deployment (standalone microservice)

Judge0 is the sandboxed code-execution engine used by the coding platform backend.
It deploys as its **own Docker Compose stack**, separate from the backend.

- Compose file: [docker-compose.yml](docker-compose.yml)
- Full instructions (Coolify, host prerequisites, env vars): see [../DEPLOYMENT.md](../DEPLOYMENT.md)

## Quick start (local)

```bash
docker network create judge0-shared        # once
cp ../.env.example ../.env                 # fill JUDGE0_* values
docker compose --env-file ../.env up -d
curl -H "X-Auth-Token: $JUDGE0_AUTH_TOKEN" http://localhost:2358/languages
```

## Important

- **Ubuntu 24.04 hosts need cgroup v1** (`systemd.unified_cgroup_hierarchy=0` kernel arg + reboot) or every submission fails — see DEPLOYMENT.md Step 0.
- Never expose this service publicly; the backend reaches it over the internal `judge0-shared` network and authenticates with `JUDGE0_AUTH_TOKEN`.
- Scale sandbox parallelism with `JUDGE0_WORKER_COUNT` (default 4).
