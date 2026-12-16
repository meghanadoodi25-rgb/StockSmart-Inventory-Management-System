# StockSmart production operations

## Hosting contract

Build from the repository root with both lockfiles and the shared directory. Use a supported patched Node.js release meeting the backend engine requirement. The preferred deployment is a single web service behind a trusted TLS reverse proxy. Express serves the Vite bundle and API on the same HTTPS origin. This keeps production Strict cookies usable. Keep the application's HTTP listener private.

| Setting | Production requirement |
| --- | --- |
| NODE_ENV | Set to production in the service environment before the process starts. Production does not need a local environment file. |
| PORT | Host-assigned integer 1–65535, default 5000. |
| MONGO_URI | Secret containing an explicit database name on a transaction-capable replica set. Use verified TLS for remote connections, restricted network access and a dedicated application identity. |
| JWT_SECRET | Generate at least 32 random bytes in the host secret manager and encode them for storage. Startup requires 32 or more characters and at least eight distinct characters. Never reuse a development key. Rotation invalidates sessions. |
| CLIENT_ORIGINS | Exact comma-separated HTTPS frontend origins, no paths, wildcards or trailing slashes. |
| TRUSTED_PROXIES | Use actual last-hop proxy IPs or narrow CIDRs. The dedicated Render Free staging exception below requires explicit opt-in. |
| VITE_API_URL | Public build-time setting. Use /api for the bundled service. An HTTPS API on the same site is supported with explicit CORS configuration. Never include a secret. |

The proxy must redirect HTTP to HTTPS, replace untrusted incoming forwarding headers and provide the true client IP and original HTTPS protocol. Confirm its header policy and stable source ranges with the host. Restrict direct access to the backend. If the provider cannot guarantee this boundary, use a controlled proxy on a private network. Never enable blanket trust to make cookies work.

### Render Free public staging only

Set `TRUSTED_PROXIES=render-free-public` only on a single Free web service with the default public hostname. Set `CLIENT_ORIGINS` to the exact HTTPS origin for that hostname and keep `VITE_API_URL=/api`. Let Render provide RENDER, RENDER_SERVICE_TYPE and RENDER_EXTERNAL_HOSTNAME. Leave local settings unchanged.

This mode relies on [Free services excluding inbound private traffic](https://render.com/docs/private-network) and [Cloudflare validating public client addresses](https://render.com/articles/host-pocketbase-on-render). The app cannot detect billing tier or authenticate the edge from headers alone. Before enabling private ingress, upgrading, adding another proxy or changing domains, disable this mode and establish a verified proxy boundary. Never use database egress ranges for ingress trust.

Only public HTTPS requests with one valid CF-Connecting-IP are accepted for application routes. The middleware discards caller forwarding chains and rebuilds the Express IP and protocol from validated inputs. Internal GET and HEAD probes need no client identity. Confirm the real edge rejects caller-supplied client addresses, keeps rate limits consistent and forwards HTTPS correctly before opening staging access. A green readiness probe alone does not verify this. Stop on any discrepancy.

Build and test on an isolated runner before packaging. Include development dependencies during the build and tests. A runtime image only needs backend production dependencies, backend runtime code, shared validation and frontend/dist. Do not include development scripts, local environment files or database dumps in an image.

```sh
npm ci --include=dev --prefix backend
npm ci --include=dev --prefix frontend
npm run build --prefix frontend
npm test --prefix backend
npm audit --prefix backend
npm audit --prefix frontend
```

The production start command from the root is `npm start --prefix backend`. With backend as the working directory it is `npm start`. Keep the whole project as the build context. Use an isolated database and unique secrets in staging.

## Staging operator setup

Use a private interactive terminal at the repository root, with backend dependencies installed. Verify the Atlas project and cluster are both StockSmart-Staging and the project IP list allows your current operator IP. Never pass credentials as arguments. These commands ignore local environment files and accept only a StockSmart-Staging Atlas SRV hostname, the stocksmart_staging database and the stocksmart_staging_app identity. The Atlas authentication source is separate from database privileges. Use only the restricted staging identity.

```powershell
node backend/scripts/prepareStaging.js prepare
node backend/scripts/prepareStaging.js verify
node backend/scripts/prepareStaging.js admin
```

Run one command at a time. Stop on any error. Enter just the hostname from Atlas Drivers, then the raw database password at the hidden prompts. Prepare creates missing collections through their indexes. Verify checks the replica set and indexes without writes. A conflict requires review. Never drop an existing index automatically.

Run admin once before opening access. It rechecks indexes and creates staging-owner@example.invalid only in an empty users collection. Generate a separate application password of at least 16 characters and at most 72 UTF-8 bytes and confirm it privately. Keep it in a password manager. There is no password reset, promotion or overwrite in this procedure. Do not run the local promotion or seed scripts against Atlas.

## Release gates

1. Establish an approved production dataset and a verified owner account. Never promote demo data, temporary signups or test administrators automatically. Verify the owner can administer the service before retiring test access. The web UI cannot disable another Admin. Arrange an authorized, audited account change with a backup and explicit approval if necessary. Do not use the seed script to initialize production.
2. Replace development database users, JWT signing keys and test credentials. Store production secrets in the hosting secret manager. Review privileged access, active Staff and unverified legacy accounts. Restrict log access. Do not record request bodies, cookies, authorization headers, tokens or connection strings.
3. Use a dedicated database with the unique users.email and products.sku indexes, the standard stocktransactions._id index and descending history indexes on (timestamp, _id) and (productId, timestamp, _id). Production checks critical indexes and topology without creating indexes. Missing collections or indexes require a separately approved provisioning process. Never run automatic index synchronization against the live database. Keep stocktransactions unsharded unless global operation ID uniqueness is independently guaranteed.
4. Keep one service instance while rate limits are in memory. Before horizontal scaling, use a shared limiter or verified edge throttling. Monitor authentication failures, HTTP 429 and 5xx rates, database latency, failed transactions and backup freshness.
5. Configure the host readiness check at `/ready`. It returns 200 for a connected, responding database and 503 during loss of connectivity. Use `/health` for process liveness. No authentication or sensitive diagnostics are required for these probes. The listener starts after initialization. Allow at least 30 seconds for termination. SIGTERM and SIGINT drain requests, close MongoDB and enforce a 25-second deadline.
6. Validate the actual certificate, HTTPS forwarding, client IP handling, cookie behavior and backup restoration in staging. Keep the previous release available for rollback. A code rollback must not overwrite newer data.

## Backup and recovery

Use an [Atlas-managed snapshot or point-in-time backup](https://www.mongodb.com/docs/atlas/backup-restore-cluster/) when available. Agree on recovery time and acceptable data loss with the owner. A starting policy is daily encrypted snapshots retained for 30 days plus a snapshot before each migration or account cutover. Use continuous recovery for shorter loss windows. Restrict backup and restore roles separately, protect encryption keys and alert on missed backups.

For self-managed replica sets, use compatible [MongoDB Database Tools](https://www.mongodb.com/docs/database-tools/mongodump/) and a protected operator configuration outside the repository. Use a consistent full replica-set dump with oplog capture where supported. Never combine that mode with a single-database filter. If consistency cannot be guaranteed during writes, schedule a controlled write pause. Encrypt backups and record the time, database version, checksums and retention date in the backup system.

1. Restore a selected recovery point into a new, isolated, access-restricted cluster. Never restore over the source. For a full dump with oplog data, use the matching restore tool with oplog replay. Keep production credentials and traffic away from the recovery environment.
2. Check collection counts, expected unique and history indexes, account roles and statuses, nonnegative stock and sampled transaction balances against the backup manifest. Opening balances may predate the history ledger. Compare to the selected recovery point rather than today's totals.
3. Verify application readiness against that isolated restore using independent credentials. Record recovery time and discrepancies. Rehearse at least quarterly and before significant migrations.
4. Obtain owner approval before cutover. Pause writes, reconcile later movements, take a final safety backup and coordinate the endpoint change. Rotate the signing key so restored session versions cannot revive older sessions. Monitor errors and inventory reconciliation. Keep the old cluster isolated and intact until the recovery is accepted.
