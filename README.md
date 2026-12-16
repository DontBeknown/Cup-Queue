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
