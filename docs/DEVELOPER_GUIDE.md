# CupQueue developer guide

Start here to run CupQueue locally, configure PostgreSQL and LINE, and verify changes. For the product overview and screenshots, see the [README](../README.md).

## Project documentation

| Document | What it covers |
| --- | --- |
| [Product requirements](REQUIREMENT.md) | Pickup behavior, release scope, and acceptance criteria |
| [Domain glossary](CONTEXT.md) | Pickup status and queue terminology |
| [App flow](APP_FLOW.md) | Customer and staff journeys and recovery paths |
| [Design brief](UI_DESIGN.md) | Screen layouts, accessibility, and Thai interface copy |
| [Architecture](ARCHITECHTURE.md) | Application modules and data flow |
| [HTTP contract](ARCHITECHTURE.md#http-routes) | Request and response behavior for customer and staff endpoints |
| [Backend schema](BACKEND_SCHEMA.md) | Stored data and access permissions |
| [Implementation plan](IMPLEMENTATION.md) | Delivery order and acceptance checks |
| [QA test guide](TEST.md) | Automated, integration, API, browser, and live LINE test cases |
| [Setup and café demo](SETUP.md) | Production variables, the Official Account menu, and the live walkthrough |
| [Contributor conventions](../AGENTS.md) | Repository layout and coding rules |

Run locally

Use Node.js 24 and npm with Docker Desktop running. From the project directory, run:

```sh
npm ci
npm run dev:local
```

`dev:local` starts a dedicated PostgreSQL container, applies migrations, and launches Next.js. Open [localhost:3000/staff](http://localhost:3000/staff) and sign in with `cafe` and `cq02-local-test`. The command uses its own database and staff credentials. After the first install, run just `npm run dev:local`.

Press Ctrl+C to stop Next.js. Use `docker compose stop` to stop PostgreSQL and keep its data for the next run.

To run against your own configured database, use `npm run dev`. Run the project checks with:

```sh
npm run format:check
npm run lint
npm run build
```

## Run PostgreSQL migrations

Use an isolated development or test database. For example, with Docker Desktop running:

```sh
docker run --name cupqueue-db -e POSTGRES_USER=cupqueue -e POSTGRES_PASSWORD=local-only -e POSTGRES_DB=cupqueue -p 127.0.0.1:5432:5432 -d postgres:17
```

Once PostgreSQL is ready, copy `.env.example` to `.env.local` and set `DATABASE_URL` to match your database. The example password is for the local container. Keep connection strings in server-side environment variables or the ignored `.env.local` file.

```sh
npm run db:migrate
```

The migration command applies pending versioned SQL files in `db/migrations` and records applied migrations in PostgreSQL.

## Configure staff sign-in

Set `STAFF_USERNAME` and `STAFF_PASSWORD` in `.env.local` for local development and in the server environment for deployment. Choose a unique shared password. Set `APP_ORIGIN` to the exact origin staff use, such as `http://localhost:3000` locally or the stable HTTPS origin in production. Omit the trailing slash. Apply the migrations and open `/staff`.

The café login allows five failed attempts in a 15-minute window shared across app instances. A successful sign-in resets the counter. Once the limit is reached, sign-in is available again when the window ends. Staff sessions last eight hours.

To run the staff integration tests, build the app and set `CQ02_TEST_DATABASE_URL` to a migrated, isolated test database. Run `npm run test:staff`. The tests start two local app instances on ports 3310 and 3311 and update the test database's login limit and session fixtures.

## Try the customer ticket locally

Run `npm run dev:local` and open [localhost:3000/customer](http://localhost:3000/customer). The ticket opens as synthetic customer A. Reopening shows the same open number, and **อัปเดตสถานะ** reads the saved ticket by ID. To enable the test verifier with a separate local database, set `CQ03_LOCAL_CUSTOMER=1` and bind `npm run dev -- --hostname 127.0.0.1` to loopback. The verifier accepts `cq03-local-a`, `cq03-local-b`, and `cq03-local-c` as local bearer credentials in development mode.

Set `CQ03_TEST_DATABASE_URL` to a fresh, migrated, isolated PostgreSQL database and run `npm run test:customer`. The test starts a development instance on port 3312 and writes pickup fixtures. Stop any development instance for this checkout before running the test.

To verify Bangkok midnight expiry with a controlled clock, set `CQ02A_TEST_DATABASE_URL` to a fresh, migrated, isolated PostgreSQL database and run `npm run test:expiration`. This suite runs without starting Next.js. On an expired ticket in the browser, **อัปเดตสถานะ** reads the original ticket. **รับคิวใหม่** requests a replacement.

## Deploy the café demo

1. Create a dedicated demo project in the [Neon Console](https://console.neon.tech/). Open **Connect**, select the demo branch and database, and copy the pooled connection string. [Neon connection guide](https://neon.com/docs/connect/connect-from-any-app)
2. From the CupQueue directory, sign in to Vercel and link to a Next.js project in the team that should own the demo. Create `cupqueue-demo` when linking for the first time. [Vercel CLI guide](https://vercel.com/docs/projects/deploy-from-cli)

   ```powershell
   npx.cmd vercel@latest login
   npx.cmd vercel@latest link
   ```

3. In the Vercel project, go to **Settings → Environment Variables** and add the pooled Neon string as `DATABASE_URL` for **Production**. Paste it directly into Vercel. [Vercel environment variables](https://vercel.com/docs/environment-variables)
4. When the release adds pending SQL migrations, run `npm run db:migrate` with `DATABASE_URL` set in that shell to the **direct** Neon connection string for the same demo database. Keep the direct connection string in Neon or your secret store. The initial CQ-01A deployment has no SQL migrations to apply.
5. Deploy from the linked directory.

   ```powershell
   npx.cmd vercel@latest deploy --prod
   ```

6. Use the production HTTPS domain listed under **Settings → Domains**. Open it on a phone using a regular browser session and confirm the CupQueue page loads. Open `/api/health` on that same domain and expect HTTP `200` and `{"status":"ok"}`. The route runs `SELECT 1` on the configured database. A database or configuration failure returns HTTP `503` and `{"status":"unavailable"}`.

To redeploy, apply any new demo migrations and rerun the production deploy from the linked directory. Redeploy after changing a Vercel environment variable, then repeat both HTTPS checks. Record the build, stable URL, phone/browser, and database result in the demo handoff.

CQ-01A passed on the [production demo](https://cup-queue.vercel.app/) with build `504bcdd`. The owner confirmed that the page opened on a phone. The public health route returned HTTP 200 with `{"status":"ok"}` through the deployed Neon connection.

## Verify LINE identity and push receipt

1. In the [LINE Developers Console](https://developers.line.biz/console/), use a LINE Login channel and the café test Official Account's Messaging API channel under the same provider. If the LINE Login channel is in development, grant the test account access to the channel. [LINE Login setup](https://developers.line.biz/en/docs/line-login/getting-started/) · [Messaging API setup](https://developers.line.biz/en/docs/messaging-api/getting-started/)
2. Add an app in the LINE Login channel's **LIFF** tab. Use `https://cup-queue.vercel.app/line-smoke` as the endpoint and enable the `openid` scope. Copy the LIFF ID. [LIFF setup](https://developers.line.biz/en/docs/liff/registering-liff-apps/)
3. Set these Vercel variables for **Production** and redeploy:

   | Name                        | Value                                                                                                                     |
   | --------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
   | `LINE_LIFF_ID`              | The LIFF ID from the LIFF tab                                                                                             |
   | `LINE_LOGIN_CHANNEL_ID`     | The LINE Login channel ID from Basic settings                                                                             |
   | `LINE_CHANNEL_ACCESS_TOKEN` | A valid channel access token from the Messaging API channel                                                               |
   | `LINE_SMOKE_CODE`           | A private random test code of at least 32 characters. In PowerShell, generate one with `[guid]::NewGuid().ToString("N")`. |

4. On the test phone, add the test Official Account as a friend. Open `https://liff.line.me/<LIFF_ID>` inside LINE, enter the test code, and tap **ส่งข้อความทดสอบ**.
5. After the page shows **LINE รับคำขอแล้ว**, check the Official Account chat for **ทดสอบการแจ้งเตือน CupQueue สำหรับคิวรับเครื่องดื่ม**. Record the deployment, whether both channels were under the same provider, and the phone's receipt result. Keep tokens, test codes, and LINE user IDs out of shared evidence.
6. To disable the test endpoint after the check, remove `LINE_SMOKE_CODE` from Production and redeploy.

CQ-01B passed on the [production deployment](https://vercel.com/enezor/cup-queue/5RABFr51TfMN3HHsTP4H6bvXwjq6) with build `4dc92d9`. The LINE Login and Messaging API channels were under the same provider. The tester opened LIFF in LINE, completed server-side identity verification, and confirmed receipt of the Thai test message in the **Cup Queue (Test)** Official Account chat.
