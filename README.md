# CupQueue

CupQueue is the café's Thai pickup queue. See the [implementation plan](IMPLEMENTATION.md) for ticket order and acceptance checks.

## Run locally

Use Node.js 24 and npm. From the project directory, run:

```sh
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). Run the project checks with:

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
