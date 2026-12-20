# Blanket Run

> **Every Blanket Finds a Home.**

Blanket Run coordinates winter blanket and clothing donation drives: the public offers donations with a photo and pickup pin, shelters ask for what they need, volunteers reserve and deliver stock, and collection points keep the counts honest.

The core of the system is its correctness layer:

- **The same stock can never be claimed twice** — claims are conditional DynamoDB transactions.
- **A shelter can change its mind safely** — editing a request versions it and flags affected deliveries for review without rewriting collected stock.
- **Every state change leaves an audit trail** — claims, pickups, deliveries, receipts, and revisions are recorded.

---

## Screenshots

Captured from the running app with the seeded sample data.

| Public landing page — live donation map | Public donation offer form |
| --- | --- |
| ![Public landing page](docs/screenshots/landing.png) | ![Donation offer form](docs/screenshots/donate.png) |

| Volunteer duty desk | Pick up bundles |
| --- | --- |
| ![Volunteer duty desk](docs/screenshots/volunteer.png) | ![Volunteer pickup page](docs/screenshots/volunteer-pickup.png) |

| Shelter needs: pick up or deliver | Collection point dashboard |
| --- | --- |
| ![Shelter needs](docs/screenshots/volunteer-needs.png) | ![Collection point dashboard](docs/screenshots/collection.png) |

| Shelter dashboard | Admin overview |
| --- | --- |
| ![Shelter dashboard](docs/screenshots/shelter.png) | ![Admin overview](docs/screenshots/admin.png) |

| Sign in | Mobile landing page |
| --- | --- |
| ![Sign in](docs/screenshots/login.png) | ![Mobile landing page](docs/screenshots/landing-mobile.png) |

---

## Live deployment

The app is deployed on AWS in `ap-south-1` (Mumbai) and seeded with the sample accounts below:

| | URL |
| --- | --- |
| Web app | https://dkaa4y4z1rdrv.cloudfront.net |
| API base | https://p9eefmo2j9.execute-api.ap-south-1.amazonaws.com/prod |
| Health check | https://p9eefmo2j9.execute-api.ap-south-1.amazonaws.com/prod/health |

| AWS service | Role in Blanket Run |
| --- | --- |
| **Amazon CloudFront + Amazon S3** | Serves the Vite build from a private bucket through Origin Access Control, with HTTPS-only redirects and SPA fallback to `index.html`. |
| **Amazon API Gateway (REST)** | Public entry point for all API routes, proxying `/{proxy+}` and `/` to a single Lambda. |
| **AWS Lambda (Node.js 20)** | `ApiFunction` runs the handler router; `ExpiryFunction` releases expired claims. Both run with least-privilege DynamoDB policies. |
| **Amazon EventBridge** | `rate(5 minutes)` schedule invoking the expiry Lambda. |
| **Amazon DynamoDB** | Nine on-demand tables (`BlanketRun-*`) with the GSIs defined in `template.yaml`, using conditional writes and `TransactWriteItems` for stock reservation. |
| **AWS CloudFormation (SAM transform)** | Provisions the backend stack from `template.yaml`; `AuthSecret` is a `NoEcho` parameter and CORS is restricted to the CloudFront origin. |

The frontend was built with `VITE_API_URL` pointing at the API and synced to the S3 bucket; `docs/screenshots/` shows the same UI locally.

---

## Features

| Area | Behaviour |
| --- | --- |
| Public donation offers | Anyone can offer blankets, jackets, sleeping bags, or other winter items with quantity, condition, contact details, pickup address, a map pin, and an optional photo — no account required. |
| Live donation map | **OpenStreetMap tiles rendered with Leaflet** (no API key). The landing page polls `/public/donations/summary` every 15 seconds and clusters pledges by metro area. Exact addresses, emails, phones, and photos never appear in the public payload. |
| Email + password auth | Accounts sign in at `/login`. Passwords are stored as salted **scrypt** hashes, verified with `timingSafeEqual`, and exchanged for a 12-hour HS256 bearer token. Email lookup is case-insensitive through the `email-index` GSI. |
| Roles | `ADMIN`, `COLLECTION_MANAGER`, `SHELTER_MANAGER`, `VOLUNTEER`. Every role and ownership check is enforced server-side in the handlers and services. |
| Volunteer onboarding | Admins add volunteer accounts from the admin dashboard (full name, email, temporary password) and can deactivate or reactivate them. Deactivation blocks sign-in and invalidates existing tokens on the next request. Creation and status changes are audit-logged. |
| Volunteer pages | The volunteer area is split into four pages: **Duty desk** (pickup vs delivery duty with live counts and active runs), **Pick up bundles** (public donation offers, available stock to claim, and my claims), **Shelter needs** (open NGO and shelter requests where each need lets the volunteer choose **Pick up bundle** to reserve matching stock or **Deliver to shelter** to start and complete the run), and **My deliveries**. |
| Atomic reservations | A claim reserves stock in one DynamoDB `TransactWriteItems`. The inventory update is conditional on `availableQuantity >= quantity`, so only one of two simultaneous claims can win. |
| Idempotency | `POST /claims` requires an `Idempotency-Key`; retrying the same key returns the original claim instead of reserving again. |
| Honest conflicts | A losing claim receives `409 INSUFFICIENT_STOCK` with the live `availableQuantity`, which the UI displays to the volunteer. |
| Request versioning | Editing a shelter request increments `requestVersion` and flags in-flight deliveries planned against an older version as `NEEDS_REVIEW`. |
| Revision resolution | Admins approve flagged deliveries. Uncollected claims are cancelled and released; collected claims are restored and a supplemental delivery is planned if stock allows. |
| Custody chain | Claims: `CLAIMED → PICKED_UP → DELIVERED` (plus `CANCELLED`, `EXPIRED`). Deliveries: `ACTIVE → IN_TRANSIT → AWAITING_RECEIPT → COMPLETED` (plus `NEEDS_REVIEW`, `CANCELLED`). Donation offers: `PENDING → COLLECTED → RECEIVED`. |
| Audit log | Every transition writes an `AuditLogs` entry, nearly all in the same transaction as the data change. Admins can search by entity ID. |
| Expiry | An EventBridge schedule (and local test helpers) releases `CLAIMED` reservations whose TTL elapsed. Picked-up claims are skipped. |
| Donation photos | Optional inline JPEG data URLs, downscaled in the browser to fit DynamoDB's 400 KB item limit. Sample seed offers use bundled local photographs. |

### Stock invariant

A bundle's quantity is conserved across every bucket:

```
quantity = available + reserved + pickedUp + delivered + damaged
```

`pickedUpQuantity` exists so the invariant holds between "collection point handed over" and "shelter confirmed receipt". The backend test suite asserts this after every important transition.

---

## Stack

| Layer | Choice |
| --- | --- |
| Frontend | React 18, Vite 6, Tailwind CSS 4, React Router 6, Leaflet 1.9 (plain JavaScript) |
| Backend | Node.js 20, thin Lambda-compatible handlers with a local Express adapter |
| Data | Amazon DynamoDB (DynamoDB Local for development and tests) |
| Auth | Email/password accounts hashed with Node's built-in `crypto.scrypt`; HS256 JWTs signed with `AUTH_SECRET` |
| Maps | Leaflet + OpenStreetMap standard tiles, no API key required |
| Infra | AWS SAM (`template.yaml`): API Lambda, expiry Lambda, DynamoDB tables and GSIs |

The backend has zero runtime dependencies beyond the AWS SDK. The frontend uses React, React Router, Leaflet, Vite, and Tailwind CSS.

---

## Repository layout

```
blanket_run/
├── src/
│   ├── handlers/        Lambda handlers + router.js (single entry point for SAM)
│   ├── services/        claims, requests, deliveries, donations, inventory, dashboard, users
│   ├── local.js         Express adapter so local and Lambda run the same handlers
│   ├── auth.js          HS256 JWT sign/verify and bearer authentication
│   ├── passwords.js     scrypt password hashing and verification
│   ├── db.js            DynamoDB document client and helpers
│   ├── constants.js     Roles, statuses, transition table, item types, metro areas
│   └── config.js        Runtime configuration
├── test/                Node test runner suite against DynamoDB Local
├── scripts/             DynamoDB Local, table creation, seed, reset, concurrency check
├── web/                 Public donation page, live map, sign-in, and role dashboards
│   └── public/images/   Licensed donation photography and image credits
├── docs/screenshots/    Screenshots of the running app used in this README
├── template.yaml        AWS SAM stack
├── LICENSE              MIT
├── .env.example
└── README.md
```

---

## Prerequisites

- **Node.js 20+**
- **Java 17+** for DynamoDB Local (Docker is not required)
- `tar` on the PATH (Windows 10+ ships it) for the one-time DynamoDB Local download

---

## Quick start

```bash
npm install
npm --prefix web install
```

### 1. Start DynamoDB Local

```bash
npm run db:start
```

The first run downloads the DynamoDB Local JAR (~50 MB) into `.dynamodb/`. Leave this terminal running; `Ctrl+C` stops the database.

### 2. Create tables and seed sample data

In a second terminal:

```bash
npm run db:create
npm run seed
```

`npm run reset` deletes, recreates, and reseeds in one step. Seeding prints the sample accounts it created.

### 3. Start the API

```bash
npm run dev:api
```

API on `http://localhost:3001`. Health check: `GET /health`.

### 4. Start the frontend

```bash
npm run dev:web
```

Open `http://localhost:5173`. Export the variables from `.env.example` in your shell (the Node scripts read process environment, not `.env` files) if you need to change defaults, and set `VITE_API_URL` in `web/.env.local` if the API is not on port 3001.

---

## Sample accounts

`npm run seed` creates one account per operational role. All seeded accounts share the password from `SEED_PASSWORD` (default `BlanketRun@2026`). Change `SEED_PASSWORD` before seeding any shared environment, and override it when `NODE_ENV=production` (the seed script requires it).

| Role | Name | Email |
| --- | --- | --- |
| Admin | Priya Sharma | `priya@blanketrun.example` |
| Collection manager (Koramangala) | Arjun Mehta | `arjun@blanketrun.example` |
| Collection manager (Sector 18) | Neha Kapoor | `neha@blanketrun.example` |
| Shelter manager (Umeed) | Ananya Iyer | `ananya@blanketrun.example` |
| Shelter manager (Sahara) | Rohan Verma | `rohan@blanketrun.example` |
| Volunteer | Aditya Rao | `aditya@blanketrun.example` |
| Volunteer | Sneha Patel | `sneha@blanketrun.example` |
| Volunteer | Karan Singh | `karan@blanketrun.example` |
| Volunteer | Meera Nair | `meera@blanketrun.example` |

Seeded names, stock, requests, and offers are sample records for local development and evaluation. Replace them with real partner data before any live deployment.

---

## Authentication and security

- Passwords are hashed with `crypto.scrypt` (N=16384, r=8, p=1, 16-byte random salt, 64-byte key) and stored as `scrypt$N$r$p$salt$hash`. Verification uses `timingSafeEqual`.
- Unknown email addresses still run a dummy scrypt derivation so response timing does not reveal whether an account exists. Wrong password, unknown email, and passwordless legacy records all return the same `401 INVALID_CREDENTIALS` response.
- Login issues an HS256 JWT (issuer `blanket-run`, default 12-hour TTL). `GET /me` re-reads the user from DynamoDB, so deactivated accounts lose access immediately.
- The browser keeps the token and user summary in `sessionStorage` for the current tab. There is no cookie-based session; always serve the API over HTTPS outside local development.
- In production (`NODE_ENV=production` or AWS Lambda), the API refuses to start unless `AUTH_SECRET` is at least 32 characters.

Before exposing a deployment publicly, also add: HTTPS-only ingress, rate limiting/WAF on `/auth/login` and `/public/donations`, account provisioning and password reset, secret rotation, backups, and monitoring. Those are deployment concerns not included in this repository.

---

## Maps and imagery

**Maps.** `web/src/components/DonationMap.jsx` renders OpenStreetMap tiles through Leaflet (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`). No API key is needed. Attribution is shown in the map corner and legend. The public map plots one bubble per metro area sized by pledged item count; the volunteer dashboard plots individual pending pickup pins; the donation form lets the donor click the map (or choose a city) to set the pickup pin. The browser needs internet access to load OSM tiles. For high-traffic production use, switch the tile URL to a commercial OSM provider that fits your usage policy.

**Photography.** Donation imagery lives in `web/public/images/` and comes from Wikimedia Commons under Creative Commons licences. Attribution, licence links, and modification notes are listed on the `/credits` page in the app and summarised here:

| File | Source | Author | Licence |
| --- | --- | --- | --- |
| `community-distribution.jpg` | [Diwali Clothes Distribution Drive…](https://commons.wikimedia.org/wiki/File:DIWALI_CLOTHES_DISTRIBUTION_DRIVE_BY_SOCIAL_WORKER_SHIKHAR_SONI.jpg) | Shikhar01 | CC BY-SA 4.0 |
| `donation-drive.jpg` | [Cloths to old people](https://commons.wikimedia.org/wiki/File:Cloths_to_old_people.jpg) | Chigurupati vimala | CC BY 4.0 |
| `indian-blankets.jpg` | [Blankets of NE India](https://commons.wikimedia.org/wiki/File:Blankets_of_NE_India_(10368356).jpg) | Steve Evans | CC BY 2.0 |
| `winter-street.jpg` | [Kolkata (4125353522)](https://commons.wikimedia.org/wiki/File:Kolkata_(4125353522).jpg) | M M | CC BY-SA 2.0 |

Resized copies used by `scripts/seed-photos.js` live in `web/public/images/seed/`. Keep attribution with the images if you deploy them, and check the licence terms before modifying or redistributing them.

---

## API overview

All routes except `GET /health`, `POST /auth/login`, `POST /public/donations`, and `GET /public/donations/summary` require `Authorization: Bearer <token>`. Errors use the shape:

```json
{ "error": { "code": "INSUFFICIENT_STOCK", "message": "Only 4 left.", "availableQuantity": 4 } }
```

| Method | Path | Access | Purpose |
| --- | --- | --- | --- |
| `GET` | `/health` | Public | Liveness check |
| `POST` | `/auth/login` | Public | `{ email, password }` → `{ token, user }` |
| `GET` | `/me` | Any signed-in role | Refresh the current user and affiliation |
| `GET` | `/users` | Admin | List accounts, optionally filtered by `?role=VOLUNTEER` (no password hashes) |
| `POST` | `/users` | Admin | Onboard a volunteer: `{ fullName, email, password }` → creates an active `VOLUNTEER` account |
| `PATCH` | `/users/{userId}` | Admin | Activate or deactivate a volunteer account: `{ status: "ACTIVE" \| "INACTIVE" }` |
| `POST` | `/public/donations` | Public | Submit a donation offer |
| `GET` | `/public/donations/summary` | Public | Privacy-safe totals, metro areas, recent offers |
| `GET` | `/inventory` | Signed-in | List bundles (scoped to role/point) |
| `POST` | `/inventory` | Admin, collection manager | Create a bundle |
| `PATCH` | `/inventory/{bundleId}` | Admin, owning collection manager | Adjust or quarantine a bundle |
| `GET` / `POST` | `/requests` | Signed-in / shelter manager | List or create shelter requests |
| `PATCH` | `/requests/{requestId}` | Admin, owning shelter manager | Edit a request (increments version) |
| `GET` / `POST` | `/claims` | Signed-in / volunteer | List or claim stock (`Idempotency-Key` required) |
| `POST` | `/claims/{claimId}/cancel` | Owning volunteer, admin | Cancel an uncollected claim |
| `POST` | `/claims/{claimId}/pickup` | Collection manager / admin | Confirm pickup |
| `GET` | `/deliveries` | Signed-in | List deliveries |
| `POST` | `/deliveries/{deliveryId}/start` | Owning volunteer | Start transit |
| `POST` | `/deliveries/{deliveryId}/complete` | Owning volunteer | Mark delivered |
| `POST` | `/deliveries/{deliveryId}/confirm-receipt` | Owning shelter manager | Confirm receipt |
| `POST` | `/deliveries/{deliveryId}/approve-revision` | Admin | Resolve a flagged delivery |
| `GET` | `/donations` | Volunteer, collection manager, admin | Full donation offers with address, contact, photo |
| `POST` | `/donations/{donationId}/collect` | Volunteer | Claim a pending pickup |
| `POST` | `/donations/{donationId}/receive` | Collection manager / admin | Record drop-off at a point |
| `GET` | `/dashboard/admin` | Admin | City-wide totals, breakdowns, area points |
| `GET` | `/dashboard/donations` | Collection manager, admin | Donation overview and points |
| `GET` | `/audit` | Admin | Searchable audit trail |

---

## Scripts

| Command | What it does |
| --- | --- |
| `npm run setup` | Start DynamoDB Local in the background, create tables, and seed |
| `npm run db:start` / `db:start:bg` / `db:stop` | Manage DynamoDB Local |
| `npm run db:create` | Create tables and GSIs (use `--reset` semantics via `npm run reset`) |
| `npm run seed` | Insert sample partner accounts, stock, requests, and donation offers |
| `npm run reset` | Drop/recreate tables and reseed |
| `npm run dev:api` | Start the local API on port 3001 |
| `npm run dev:web` | Start the Vite frontend on port 5173 |
| `npm run build:web` | Production build of the frontend into `web/dist` |
| `npm test` | Run the full backend test suite against DynamoDB Local |
| `npm run verify:concurrency` | Run an isolated two-claim race and print the invariant check |

---

## Walkthrough: one conflict, one changed request, one delivery

1. Submit a public offer on `/donate` (for example 12 blankets from Delhi NCR). It appears on the landing map and in the volunteer dashboard.
2. Sign in as a volunteer and collect the offer on **Pick up bundles**, then have a collection manager record the drop-off at a collection point.
3. Open the collection manager dashboard to see the bundle in stock, and the shelter manager dashboard to create a request.
4. As a volunteer, open **Shelter needs** and choose **Pick up bundle** on the request, then reserve part of a matching bundle. A second volunteer claiming more than what remains receives a `409` with the live available count.
5. As a shelter manager, raise the request quantity. Active deliveries planned against the old version become `NEEDS_REVIEW`.
6. As an admin, approve the flagged delivery. Depending on whether pickup was already confirmed, the claim is released or a supplemental delivery is planned.
7. Confirm pickup at the collection point, then choose **Deliver to shelter** on the need (or open **My deliveries**) as the volunteer to start the run and mark it delivered. Confirm receipt as the shelter manager. Every step appears in the admin audit log.
8. To bring a new volunteer in, sign in as an admin and use **Volunteer onboarding** on the admin dashboard: enter a name, email, and temporary password, and share the password with them. They can then sign in at `/login` and land on the volunteer dashboard. Deactivating them there blocks sign-in immediately.

Run `npm run verify:concurrency` to see the reservation race proved from the terminal: it starts DynamoDB Local if needed, creates isolated tables, fires two claims simultaneously, asserts exactly one winner and a conserved total, then removes the isolated tables.

---

## Tests

```bash
npm test
```

The suite runs against a real DynamoDB Local instance using the `BlanketRunTest` table prefix. Files cover auth and role boundaries, password login, volunteer onboarding, concurrency, expiry, inventory, requests, claims, deliveries, donations, privacy, dashboards, and the end-to-end workflow. `test/workflow.test.js` walks the full stock → conflict → revision → delivery → receipt chain. `test/password-auth.test.js` covers hashing, login, deactivation, and non-enumerable error responses. `test/users.test.js` covers admin-only volunteer creation, duplicate-email rejection, listing without password hashes, and deactivation/reactivation.

`verify:concurrency` uses its own table prefix and deletes its tables when finished.

---

## Configuration

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3001` | Local API port |
| `AUTH_SECRET` | local fallback | **Required** (32+ chars) in production/Lambda |
| `AUTH_TOKEN_TTL_MINUTES` | `720` | Session lifetime |
| `CLAIM_TTL_MINUTES` | `60` | Claim reservation TTL |
| `SEED_PASSWORD` | `BlanketRun@2026` | Shared password for seeded accounts; required when `NODE_ENV=production` |
| `AWS_REGION` | `us-east-1` | DynamoDB region |
| `DYNAMODB_ENDPOINT` | `http://localhost:8000` | Ignored inside Lambda |
| `TABLE_PREFIX` | `BlanketRun` | Prefix for all nine tables |
| `VITE_API_URL` | `http://localhost:3001` | Frontend API base URL (`web/.env.local`) |

---

## AWS deployment notes

`template.yaml` provisions the DynamoDB tables and GSIs, the API Lambda behind an HTTP API, and an EventBridge-driven expiry Lambda. Parameters:

- `AuthSecret` — required, at least 32 characters, stored with `NoEcho`.
- `AllowedOrigin` — set to your deployed frontend origin instead of `*`.
- `TablePrefix`, `ClaimTtlMinutes`, `StageName`.

After deploying, seed reference data only through a controlled admin process — never with default credentials in production.

---

## Known limitations

- Admin and public summaries use scans/translations appropriate for small-to-medium tables; very large deployments should add counters or a read model.
- The live map polls every 15 seconds rather than pushing updates.
- Public area totals are exact per metro area rather than k-anonymised; large deployments should suppress small buckets.
- Photos are stored inline on donation rows (browser-resized JPEG data URLs) rather than in object storage.
- No email verification, password reset, or MFA is built. Volunteers are onboarded by an admin from the admin dashboard (or created by seeding); collection manager, shelter manager, and admin accounts are provisioned by seeding or an operator.
- OpenStreetMap's public tile servers are suitable for development and modest traffic; review their usage policy or use a commercial provider before high-volume production use.

---

## License

MIT — see [LICENSE](LICENSE). Bundled photographs are licensed separately under Creative Commons; see the credits above and [web/public/images/CREDITS.md](web/public/images/CREDITS.md).
