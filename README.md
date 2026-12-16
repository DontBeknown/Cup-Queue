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

The migration command applies pending versioned SQL files in `db/migrations` and records applied migrations in PostgreSQL. The starter app has no application schema yet.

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
