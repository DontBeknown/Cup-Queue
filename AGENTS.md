# CupQueue project conventions

CupQueue is a single Next.js and TypeScript app for the café's LINE pickup queue. Use the [requirements](docs/REQUIREMENT.md) for behavior, the [domain glossary](docs/CONTEXT.md) for terminology, the [architecture](docs/ARCHITECHTURE.md) for modules, the [backend schema](docs/BACKEND_SCHEMA.md) for stored data and access, the [HTTP route contract](docs/ARCHITECHTURE.md#http-routes) for browser calls, the [app flow](docs/APP_FLOW.md) for user journeys, the [UI design](docs/UI_DESIGN.md) for Thai copy and interaction, and the [implementation plan](docs/IMPLEMENTATION.md) for ticket order and verification.

## File layout

Add directories as implementation needs them.

```text
src/
├── app/
│   ├── customer/          # LIFF ticket page and route-specific UI
│   ├── staff/             # Staff sign-in, dashboard, and route-specific UI
│   ├── api/
│   │   ├── customer/      # Customer HTTP route handlers
│   │   └── staff/         # Staff HTTP route handlers
│   └── layout.tsx
├── components/            # UI shared across screens
├── domain/
│   └── pickup/            # Pure pickup status, expiration, and transition rules
└── server/
    ├── auth/              # LINE verification, staff sessions, and principals
    ├── db/                # PostgreSQL connection, SQL, and row mapping
    ├── line/              # LINE push adapter
    └── queue/             # Queue interface, transactions, and delivery workflow
db/
└── migrations/            # Versioned PostgreSQL schema
```

## Implementation conventions

- Use strict TypeScript. Validate route parameters, queries, JSON bodies, and external responses at their entry points. Narrow unknown values before accessing fields.
- Keep route handlers focused on authentication, HTTP input, and response mapping. Have server-rendered pages call server modules directly. Default to Server Components and use Client Components for LIFF, browser APIs, and local interaction. Keep protected data uncached.
- Require a server-issued customer or staff principal at each protected queue operation. Scope customer operations to the verified LINE user ID. Verify staff sessions per request and check the configured origin on staff writes, including sign-in and sign-out. Keep verification, database access, and secrets server-only.
- Keep the Bangkok clock, transition checks, transactional writes, and delivery orchestration in the queue module. Keep the pickup rules pure and independent of Next.js, PostgreSQL, and LINE. Have the queue module return the available staff action and retry state so the UI can render them directly.
- Use the internal `pickupId` for ticket reads and mutations. Use `issueDate` and `pickupNumber` for display and support number search in the staff dashboard. Keep customer-facing and staff-facing copy in Thai.
- Keep pickup allocation and staff actions safe to repeat. Commit the Ready transition and its notification together. Await the bounded LINE attempt after commit, and use the same saved recipient, message, and retry key for all attempts. Acquire the send lease and check Ready eligibility in one transaction.
- Keep PostgreSQL persistence inside the queue implementation. Use parameterized SQL and versioned migrations. Map database rows to TypeScript names in `src/server/db/`. Use the LINE push seam for production and test adapters.
- Verify behavior through the queue interface with PostgreSQL and through HTTP where authentication, validation, or response mapping matters. Use the LINE test adapter for delivery outcomes and follow the real LINE demo checks. Run the relevant ticket checks and the repository's formatter, linter, and build when available.

## Naming and formatting

Use two-space indentation in TypeScript, TSX, and SQL.

| Use | Convention | Examples |
| --- | --- | --- |
| TypeScript locals, parameters, and fields | `camelCase` with domain terms | `pickupId`, `pickupNumber`, `issueDate`, `activatedAt` |
| Functions and methods | `camelCase` with an action verb | `claimOrReopen`, `applyPickupAction`, `retryReadyNotification` |
| Booleans | State the condition with `is`, `has`, or `can` | `isReady`, `hasOpenPickup`, `canRetry` |
| Types and React components | `PascalCase` | `PickupStatus`, `StaffPickup`, `PickupTicket` |
| Constants and environment variables | `UPPER_SNAKE_CASE` for module-level constants and environment variables | `CAFE_TIME_ZONE`, `LINE_CHANNEL_ACCESS_TOKEN` |
| Source files and directories | `kebab-case`, with Next.js routing conventions | `pickup-queue.ts`, `pickup-ticket.tsx`, `page.tsx`, `[pickupId]/route.ts` |
| PostgreSQL names and stored statuses | `snake_case` | `line_user_id`, `first_attempt_at`, `waiting_for_activation` |

Use `At` for timestamps, `Date` for calendar dates, and a unit suffix for numeric durations such as `sendTimeoutMs`. Keep stored status values and Thai display labels separate.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
