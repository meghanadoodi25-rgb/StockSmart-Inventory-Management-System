# StockSmart | MERN inventory management

**[Open the live StockSmart demo](https://stocksmart-inventory-management-system.onrender.com)** · [Local setup](#local-setup) · [API reference](#api-reference) · [Test results](#automated-verification)

StockSmart gives a team one place to check availability, track stock movements and review inventory value in Indian rupees. Staff can answer availability questions while administrators control catalog changes, stock adjustments and account approvals.

## The problem and the solution

A shared spreadsheet can lose a sale when two people edit the same balance. Retrying an adjustment after a timeout can count it twice. StockSmart updates the balance and writes the movement in one MongoDB transaction. A stable operation ID lets an administrator retry an uncertain request safely.

- **Dashboard** — compare total units and value, category distribution, IN and OUT totals, the five highest-value products and ten latest movements.
- **Catalog and alerts** — search products by SKU or name. Low stock includes any balance at or below its minimum, including zero. The dashboard also counts zero balances separately.
- **Movement history** — review quantities before and after each change, who performed it and why. Older entries without attribution show “Not recorded”.
- **User management** — review Staff requests, filter by status and confirm access changes.

| Permission | Active Staff | Active Admin |
| --- | --- | --- |
| View dashboard, products, alerts and history | Yes | Yes |
| Add, edit or delete products | No | Yes |
| Record Stock IN and Stock OUT | No | Yes |
| List, approve, reject, suspend or reactivate Staff | No | Yes |

Public registration creates Pending Staff accounts. Only Active users can sign in. The management API targets Staff accounts and provides no role promotion or account deletion action.

## Screenshots

These screens are from the live Render deployment. Reviewers can open either form without signing in. An administrator must approve a Staff request before the applicant can view inventory.

| [Sign in](https://stocksmart-inventory-management-system.onrender.com/login) | [Request Staff access](https://stocksmart-inventory-management-system.onrender.com/register) |
| --- | --- |
| ![StockSmart email and password sign-in form](docs/screenshots/login.png) | ![Staff registration form explaining the approval process](docs/screenshots/register.png) |

## Architecture

```mermaid
flowchart LR
    B[Browser] --> R[React SPA]
    R -->|Axios /api| P[Vite proxy or HTTPS reverse proxy]
    P --> E[Express routes]
    E --> A[Session, CSRF and role checks]
    A --> C[Controllers]
    C --> S[Stock service]
    S -->|Atomic balance and history| M[(MongoDB replica set)]
    C -->|Mongoose queries and aggregations| M
    V[Shared validation] -.-> R
    V -.-> C
```

| Layer | Technologies |
| --- | --- |
| Interface | React, Vite, React Router, Tailwind CSS, Recharts, Lucide React, Axios |
| API | Node.js, Express, Mongoose, bcryptjs, jsonwebtoken, Helmet, CORS, express-rate-limit |
| Storage and testing | MongoDB replica set, Node.js test runner, temporary MongoDB replica sets |

```text
Stocksmart/
├── backend/
│   ├── app.js, server.js, config.js    HTTP application, lifecycle and configuration
│   ├── routes/, middleware/            Endpoints and access controls
│   ├── controllers/, services/         Request handling and stock operations
│   ├── models/                         Mongoose schemas
│   ├── scripts/                        Local administrative utilities
│   └── tests/                          Unit and integration suites
├── frontend/
│   ├── src/                            Pages, session handling, API client and styles
│   └── vite.config.js                  Development proxy and build
├── shared/inventory.mjs                Browser and server validation rules
└── OPERATIONS.md                       Hosting, release gates and recovery
```

### Data model

| Model | Main fields and relationships |
| --- | --- |
| User | Name, unique email, password hash, role, status, session version and registration date. Legacy accounts without a status retain Active access. |
| Product | `name`, unique uppercase `sku`, `category`, `price` (INR), `stockQuantity`, `minimumStockLevel`, `supplierName`, `createdAt` and `updatedAt`. |
| StockTransaction | `productId` references Product. `performedBy` references User and `performedByName` captures the name. Also stores `operationId`, `type`, `quantity`, `previousStock`, `updatedStock`, `reason` and `timestamp`. |

Inventory value is the sum of price multiplied by current quantity. Opening balances are entered when creating products. IN and OUT totals cover recorded movements, so their difference alone does not give current stock.

## Local setup

Use Git, Node.js 22.13 or newer, npm and a dedicated development MongoDB replica set with an explicit database name. A standalone MongoDB server cannot run the stock transactions. Keep both apps and `shared/` together.

For a fresh checkout, run these commands in PowerShell. If you already have the repository, open PowerShell at its root and skip this step.

```powershell
git clone https://github.com/meghanadoodi25-rgb/StockSmart-Inventory-Management-System.git
Set-Location StockSmart-Inventory-Management-System
```

Install both packages and create any missing local environment files.

```powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix frontend
foreach ($app in 'backend', 'frontend') {
    if (-not (Test-Path -LiteralPath "$app/.env")) {
        Copy-Item -LiteralPath "$app/.env.example" -Destination "$app/.env"
    }
}
```

Configure the local files privately before starting. Keep real values out of Git.

| Variable | Local setting | Production requirement |
| --- | --- | --- |
| Backend `NODE_ENV` | `development` | Inject `production` before startup |
| `PORT` | `5000` | Hosting service port |
| `MONGO_URI` | Private development replica set URI including database | Dedicated identity, restricted network and verified TLS |
| `JWT_SECRET` | Generate an independent key from at least 32 random bytes | New encoded key in a secret manager, at least 32 characters and eight distinct characters |
| `CLIENT_ORIGINS` | `http://localhost:5173` and optionally `http://127.0.0.1:5173` | Comma-separated exact HTTPS origins without paths or trailing slashes |
| `TRUSTED_PROXIES` | Leave empty for direct development | Actual last-hop proxy addresses or narrow CIDRs |
| Frontend `VITE_API_URL` | `/api` | Public build-time setting, use `/api` for same-origin hosting |

Start the backend in one terminal and Vite in a second terminal.

```powershell
npm.cmd run dev --prefix backend
```

```powershell
npm.cmd run dev --prefix frontend
```

Open [StockSmart locally](http://localhost:5173). Vite forwards `/api` to port 5000. Keep the browser hostname consistent for cookies.

**First access** — arrange a verified Active Admin through the database owner's approved provisioning process. An empty database has no default administrator. An existing Admin can approve newly registered Staff in User Management. Neither seeding nor account promotion is part of application startup.

## API reference

Paths include the API prefix. **Both** means an Active Admin or Staff member. For JSON bodies send `Content-Type: application/json`. Keep cookies across requests.

1. Fetch `GET /api/auth/csrf` and send the returned `csrfToken` in `X-CSRF-Token` for registration or login with the guest cookie.
2. After login use the session-bound CSRF proof from login or session retrieval for every authenticated POST, PUT and DELETE. The browser manages the HttpOnly session cookie.
3. On session expiry, sign in again. Logout revokes all sessions for the account.

| Method | Path | Access | Input or result |
| --- | --- | --- | --- |
| GET | `/health` | Public | Process liveness |
| GET | `/ready` | Public | Database readiness, 503 when unavailable |
| GET | `/api/auth/csrf` | Public | Guest CSRF proof |
| POST | `/api/auth/register` | Guest | `name, email, password`. Generic 202 for accepted and duplicate requests |
| POST | `/api/auth/login` | Guest | `email, password`. Returns user, expiry and CSRF proof |
| GET | `/api/auth/session` | Both | Current session details |
| POST | `/api/auth/logout` | Both | Revoke sessions, 204 |
| GET | `/api/dashboard/summary` | Both | Totals, category breakdown, top products, recent transactions and movement summary |
| GET | `/api/products` | Both | Catalog |
| GET | `/api/products/low-stock` | Both | Products at or below minimum |
| GET | `/api/products/:id` | Both | One product by MongoDB ID |
| POST | `/api/products` | Admin | Product fields listed above excluding timestamps |
| PUT | `/api/products/:id` | Admin | Editable product fields only. Omit `stockQuantity` and timestamps |
| DELETE | `/api/products/:id` | Admin | Delete product, retain movement history |
| POST | `/api/products/:id/stock-in` | Admin | Increase balance |
| POST | `/api/products/:id/stock-out` | Admin | Decrease balance without going negative |
| GET | `/api/products/stock-transactions` | Both | Movement history, optional `?productId=` filter |
| GET | `/api/users` | Admin | Staff accounts and status |
| POST | `/api/users/:id/approve` | Admin | Pending → Active |
| POST | `/api/users/:id/reject` | Admin | Pending → Rejected |
| POST | `/api/users/:id/suspend` | Admin | Active → Suspended |
| POST | `/api/users/:id/reactivate` | Admin | Suspended → Active |

**Stock request contract** — send `quantity` (positive integer), `reason` and `operationId` (fresh UUID v4 per intended movement). After a timeout, retry as the same Admin with the same ID, product, direction, quantity and reason. A new movement returns 201 and an identical replay returns 200. Conflicting reuse or insufficient stock returns 409. The server supplies the administrator identity.

Other common responses include 400 for validation errors, 401 for invalid authentication, 403 for denied access or CSRF failure, 404 for missing records and 429 for throttling.

## Security controls

- bcrypt password hashes, standardized login failures and IP-based limits of five failed sign-ins per 15 minutes and five registration attempts per hour per instance.
- One-hour signed sessions in HttpOnly cookies. Production uses Secure, SameSite Strict cookies. Local development uses SameSite Lax.
- Protected requests check the current account status, role and session version. Suspension invalidates previously issued sessions.
- Helmet headers, explicit CORS origins, CSRF checks and shared field validation. Stock changes use conditional atomic increments and commit alongside their history records.

## Automated verification

Build first because the production tests check compiled assets and deep links.

```powershell
npm.cmd run build --prefix frontend
npm.cmd test --prefix backend
```

Integration tests start isolated loopback replica sets. The first run may download a MongoDB binary. No live database configuration is required. The rollback test deliberately produces a sanitized error. For the replica-set inventory suite alone run `npm.cmd run test:inventory --prefix backend`.

**Submission check, 17 December 2026** — the Vite production build succeeded. The backend suite from [commit 2eefae3](https://github.com/meghanadoodi25-rgb/StockSmart-Inventory-Management-System/commit/2eefae3d35b130e5e73ce55575286492c3187e89) passed all 27 tests with zero failures or skips.

| Coverage | Passed |
| --- | ---: |
| Inventory validation, retries and simulated storage failures | 4 |
| Replica-set inventory, product management and dashboard | 8 |
| Session security, CSRF and authorization | 5 |
| Staff lifecycle | 1 |
| Production configuration, startup diagnostics, readiness and shutdown | 3 |
| Render proxy handling and authentication rate limits | 4 |
| Staging setup safeguards and index verification | 2 |

**Local verification, 19 December 2026** — The Vite production build passed. All 32 local backend tests passed across runs with zero skips. The local setup suite included five additional tests outside the 27-test revision above.

The serial run passed 17 tests and failed 15 when temporary MongoDB instances lacked free space for index builds. I lowered the index-build threshold from 500 to 100 MiB only on the temporary instances and reran all four affected suites. All 23 tests in those suites passed, including eight that had already passed. The frontend package has no separate test or lint scripts.

### Deployment verification

**Manual staging check** — I signed in as an administrator, opened the dashboard and created a product with 10 units. I recorded Stock IN for 5 units and confirmed the displayed balance increased to 15.

**Public Render checks, 17 December 2026** — The service returned HTTP 200 for `/health`, `/ready`, the frontend assets and the guest CSRF endpoint. The guest cookie carried the Secure, HttpOnly and SameSite Strict attributes. Anonymous requests for session details, products, dashboard analytics and user management returned HTTP 401.

Chrome rendered the [login](https://stocksmart-inventory-management-system.onrender.com/login) and [registration](https://stocksmart-inventory-management-system.onrender.com/register) forms. Opening the dashboard while signed out showed the login form.

**Unverified on staging** — The manual check did not cover Stock OUT, duplicate retries, competing withdrawals, Staff write restrictions or transaction rollback. These cases passed in isolated backend tests. The public Render checks were anonymous and did not establish authenticated access on that deployment.

## Production prerequisites

Follow [the operations guide](OPERATIONS.md) for the complete build, audit, release, backup and recovery checklist. Build both packages from the repository root with development dependencies available. Package the compiled frontend, backend runtime and shared validation. Start with `npm start --prefix backend`.

Keep Express private behind a trusted TLS proxy that replaces incoming forwarding headers. Prefer one HTTPS origin for the SPA and API. Verify the proxy boundary, database indexes, monitoring, restore rehearsal, owner access and removal of test access before public release. Never ship development secrets or seed production automatically.

## Known limitations

- The free Render service may take time to wake after inactivity. Wait for the login page to load before signing in.
- The demo requires an approved account to view inventory. Registration creates a Pending Staff request. Reviewers who need access should arrange approval with the project owner.
- Stock movements require a transaction-capable replica set. Opening balances and older transactions can predate administrator attribution.
- Rate limits are stored in memory on one server. Scaling to multiple instances requires shared enforcement.

## CodeZero development reviews

I used Codex for most implementation work. On 19 December 2026, I successfully authenticated the CodeZero VS Code extension through OpenRouter and used free models for three read-only reviews. CodeZero made no application code changes.

### 1. Backend architecture review (26 seconds)

**Task and assistance** — I asked CodeZero to trace startup and access control. Its walkthrough of `server.js` identified the database prerequisites and the security checks to follow through the request path.

**Independent verification** — [server.js](backend/server.js) connects through Mongoose and initializes models. Before listening in production, it checks MongoDB topology, unique email and SKU indexes and the stock history collection's `_id` index. [app.js](backend/app.js) mounts the API routers. I traced Helmet and CORS through [security.js](backend/middleware/security.js), JWT cookies and CSRF proofs through [session.js](backend/middleware/session.js), and account status and `sessionVersion` checks through [auth.js](backend/middleware/auth.js).

**Outcome** — The review clarified where access is enforced. [Product routes](backend/routes/productRoutes.js) allow Admin and Staff reads and restrict writes to Admin. The startup checks establish prerequisites for transactions. The rollback test below exercises an actual transaction.

### 2. Input validation and error handling (1 minute 28 seconds)

**Task and assistance** — CodeZero identified existing checks for product data, duplicate SKUs, negative prices, invalid quantities, insufficient stock and low-stock alerts. It suggested additional edge-case tests and raised questions about decimal precision, the alert boundary, ID validation and concurrency coverage.

**Independent verification and corrections**

- I checked [the shared validator](shared/inventory.mjs) in Node. `Number((10.2).toFixed(2)) === 10.2` is true. `validPrice(10.2)` passes, while `-1` and `0.001` fail. Product POST and PUT accept price through body validation. There is no separate price endpoint.
- The product and inventory routers each register the same ID validator for their own paths. The optional history query parameter `productId` needs a separate check in [the inventory controller](backend/controllers/inventoryController.js). These checks serve different inputs.
- Both the low-stock query and [dashboard count](backend/controllers/dashboardController.js) use `$lte`. The integration test sets the minimum to 4 and moves the balance from 3 to 6 to 4. The alert count includes that product. Changing to `<` would exclude it.
- [Production tests](backend/tests/production.test.js) cover startup and hosting. The inventory suites below already cover negative prices, duplicate SKU creation (409), invalid IN and OUT quantities (400), insufficient stock (409) and concurrent edits. The negative-price assertion exercises the validator directly.

**Outcome** — I kept the inclusive alert rule and existing validation. The review supplied no reproducible concurrency failure. The competing withdrawal test passed on the isolated replica set.

### 3. Inventory transaction reliability (8 seconds)

**Task and assistance** — I asked CodeZero to review `backend/tests/inventoryReliability.test.js`. It summarized Stock IN and OUT, insufficient stock handling, duplicate transaction prevention, concurrent operations, actor attribution, Staff permissions and rollback. I checked which claims each suite actually supports.

**Independent verification** — I compared [the stock service](backend/services/stockService.js) with both suites. The service bounds the atomic stock increment and writes history in the same transaction. It checks the saved operation before accepting a replay.

- [inventoryReliability.test.js](backend/tests/inventoryReliability.test.js) checks product and movement validation. Simulated storage exercises duplicate OUT requests, depleted stock, failed history writes, Stock IN retries and attribution from `req.user`.
- [inventoryReplica.test.js](backend/tests/inventoryReplica.test.js) uses a temporary MongoDB replica set. It checks simultaneous Stock IN retries, actor attribution in both directions, Staff write restrictions and rollback after MongoDB rejects a history insert. For eight competing withdrawals of 3 from 10, it expects three successes, five conflicts, three history entries and one unit left.

**Outcome** — All four reliability tests and all eight replica-set tests passed across the isolated runs. CodeZero attributed too much coverage to the reliability file. The replica-set tests verified competing withdrawals, Staff permissions and database rollback.

## Future enhancements

Potential additions include barcode entry, configurable low-stock notifications and downloadable inventory reports.
