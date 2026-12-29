# INChat on AWS: what runs now, what it costs, how it grows

INChat 1.8.0 runs on one EC2 server with Docker Compose. It is sized for about 20 people.
Each row below is one box from the big chat-system picture: what INChat runs today, the AWS choice that is free or cheap, and the next step for 1 million users.
Prices are approximate (ap-south-1, Mumbai). Check the AWS pricing pages before relying on them.
The step-by-step setup is in [DEPLOY-AWS.md](DEPLOY-AWS.md).

## The boxes

| Box in the picture | INChat runs now | AWS choice for about 20 people | Upgrade path for 1 million users |
| --- | --- | --- | --- |
| CDN | Caddy compresses (zstd, gzip) and serves the app. Files from S3 come with a link that the browser keeps for 7 days. | Nothing extra. CloudFront has a free tier (check its current size). | CloudFront in front of Caddy for the app, and in front of the private S3 bucket (Origin Access Control) for media. |
| DNS (Route 53) | `<ip>.sslip.io` (free, for example `13-233-10-20.sslip.io`), or your own domain on Cloudflare DNS (free). | Skip Route 53: a hosted zone costs $0.50 a month plus queries. | Route 53 with health checks and latency routing when there are servers in two regions. |
| Load balancer | Caddy, one app container, HTTPS from Let's Encrypt (renewed by Caddy). | Skip the ALB: about $16 to $20 a month, more than the server. | ALB over 2 availability zones and 2 or more app containers. Chat data is in Postgres and Supabase, but check the in-memory rate limits and caches before adding a second copy. |
| API gateway and auth | `server.mjs` (Express) checks the Supabase sign-in token on every call and limits requests per IP in memory. Sign-in: email, Google, Microsoft. | Keep Supabase Auth (free plan, check its monthly-user limit). | API Gateway or ALB with AWS WAF for limits at the edge. Cognito or own token keys if Supabase is dropped. |
| WebSocket layer | Supabase Realtime broadcast carries live messages, typing and call signals (hosted mode). Local runs use Socket.IO inside the same Node process. | Same as now. No extra cost. | Own WebSocket servers (Node, Socket.IO with the Redis adapter) behind the ALB, 10,000 to 50,000 connections each. Fan-out over Valkey pub/sub or the broker. |
| Message broker (Kafka) | `server/queue.mjs`: publish and subscribe inside one process. **Not wired to any route yet.** A message goes straight to Postgres and out through Realtime. | None. | Valkey Streams first (the container already runs), then Amazon MSK (Kafka) when messages must be replayed or many services read them. MSK costs hundreds of dollars a month. |
| Message persistence (Cassandra) | Postgres 16 in a container (384 MB limit, data on the EBS disk). SQLite for local runs. | Same container, 20 GB gp3 disk (about $2 a month), nightly `pg_dump` to S3 with `scripts/backup-db.sh`. | RDS or Aurora Postgres with a read replica and monthly partitions of the messages table. Then ScyllaDB (or Amazon Keyspaces) when one Postgres writer is not enough (order of 10,000 writes a second). |
| Presence and cache (Redis) | Presence is a Postgres table (hosted) or memory (local). Valkey (Redis-compatible, 64 MB cap, nothing written to disk) runs in Compose but **the app does not use it yet**: the presence code reads synchronously and Redis calls are asynchronous. | Valkey container, inside the same 2 GB. | Move presence (keys that expire after 60 seconds) and the profile cache to Valkey. Then ElastiCache for Valkey with 2 nodes once several app copies share it. |
| Search (Elasticsearch) | No search server. People are found by exact email (`/api/people/by-email`) or phone match (`/api/people/from-contacts`). Lists are filtered in the app. | Postgres. For fuzzy names add the `pg_trgm` extension and a GIN index (left out of 1.8.0: no server-side text search route exists yet). | Amazon OpenSearch (smallest node about $25 to $30 a month), fed from Postgres or the broker. |
| TURN, STUN and media service | coturn (host network, UDP and TCP 3478, TLS on TCP 5349, UDP 49152-65535). `GET /api/turn` gives each signed-in user a password that expires after 1 hour. Calls are WebRTC: audio and video go device to device, and TURN relays only when no direct path exists. | coturn on the same server. The first 100 GB a month of traffic out of AWS is free (check). | One coturn per region with Route 53 latency routing. An SFU (LiveKit or mediasoup) for group calls and recording. |
| Object storage (S3) | `server/media-store.mjs` S3 driver: private bucket, 15-minute upload link, 2-hour read link, 7-day browser cache, 100 MB limit. Files still in Vercel Blob are read from there. | S3 Standard: about $0.025 per GB a month. Twenty people use a few GB: cents. | CloudFront in front of the bucket. Lifecycle rule to Intelligent-Tiering after 30 days. Photo resizing in a Lambda. Multipart upload above 100 MB. |
| Monitoring, logs, alerts (Prometheus, Grafana) | `/api/health` (deep check with `INCHAT_HEALTH_TOKEN`), container health checks, Caddy access logs as JSON (`docker compose logs caddy`). | CloudWatch basic EC2 metrics (CPU, network, status checks) with an email alarm, a free uptime monitor on `/api/health`, the $5 budget alarm. | CloudWatch agent for memory and disk. Then Prometheus and Grafana (self-hosted, or the managed AWS services). Alerts through SNS. |
| CI/CD (Jenkins) | GitHub Actions `deploy-aws.yml`, started by hand: build, start-and-health check, then SSH to the server for `git pull` and `docker compose up -d --build`. | Same. GitHub free minutes. | Build the image in Actions, push to ECR, deploy a tagged image (rollback is the previous tag). Blue/green on ECS. Jenkins only if a team already runs it. |
| Containers (EKS) | Docker Compose on one EC2 server: 5 services, memory limits add up to 1216 MB. | Compose. EKS alone costs $0.10 an hour (about $73 a month) before any server. | ECS on Fargate or EC2 (no control plane fee). EKS only with 10 or more services and a team to run it. |

## What the 2 GB server holds

| Service | Image | Memory limit |
| --- | --- | --- |
| app | built from this repo (Node 22) | 512 MB |
| postgres | postgres:16 | 384 MB |
| valkey | valkey/valkey:8-alpine | 96 MB |
| coturn | coturn/coturn:4.6 | 128 MB |
| caddy | caddy:2-alpine | 96 MB |
| Total | | 1216 MB of 2048 MB (t3.small) |

All five images also run on ARM (t4g.small, about 20% cheaper).

## What is not built yet

1. Valkey runs but nothing reads or writes it.
2. The queue is an interface with an in-process version. No route uses it.
3. No fuzzy search. No OpenSearch.
4. One app copy, one availability zone, one disk. A restart is about a minute of downtime. Data is protected by the nightly dump only.
5. A file over 6 MB goes up in parts of 5 MB, four at once, and a lost connection resumes with the missing parts only. This needs a bucket key that may list and abort uploads (DEPLOY-AWS.md step 8 and the policy); without it the server falls back to one PUT up to 100 MB, retried up to 3 times. A video over 6 MB is first shrunk to 720p on the device.
6. The 1 million column is a plan. No load test at that size has been run.
7. The server is in Sydney (ap-southeast-2) and the Neon database is in Singapore (ap-southeast-1). One query takes about 94 ms there and back, and `server/pg.mjs` blocks the Node thread until each answer arrives, so a `/api/bootstrap` with about 60 queries holds the server for about 6 seconds and other requests wait. Put the server and the database in the same region (a new Neon project in Sydney, or the EC2 server in Singapore) to bring a query to about 2 ms.

## Order of upgrades

1. 20 to 200 people: nothing changes. Watch memory with `docker stats`.
2. 200 to 2,000: t3.medium (4 GB), CloudFront for media, Valkey for presence.
3. 2,000 to 20,000: RDS Postgres, ALB with 2 app containers, ECS instead of Compose.
4. 20,000 to 200,000: own WebSocket tier, Valkey Streams as the broker, OpenSearch for search, coturn in 2 regions.
5. Past 200,000: MSK, ScyllaDB for messages, an SFU for group calls, Prometheus and Grafana.
