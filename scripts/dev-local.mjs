import { spawnSync } from "node:child_process";

const APP_ORIGIN = "http://localhost:3000";

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result.stdout;
}

try {
  console.log(
    "Starting local PostgreSQL. Make sure Docker Desktop is running.",
  );
  run("docker", [
    "compose",
    "up",
    "--wait",
    "--wait-timeout",
    "60",
    "postgres",
  ]);
  const address = run("docker", ["compose", "port", "postgres", "5432"], {
    stdio: ["ignore", "pipe", "inherit"],
    encoding: "utf8",
  }).trim();
  if (!/^127\.0\.0\.1:\d+$/.test(address)) {
    throw new Error("Docker did not publish PostgreSQL on a loopback port.");
  }

  const env = {
    ...process.env,
    DATABASE_URL: `postgresql://cupqueue:local-only@${address}/cupqueue`,
    APP_ORIGIN,
    STAFF_USERNAME: "cafe",
    STAFF_PASSWORD: "cq02-local-test",
    CQ03_LOCAL_CUSTOMER: "1",
  };
  run(process.execPath, [process.env.npm_execpath, "run", "db:migrate"], {
    env,
  });

  console.log(
    `Open ${APP_ORIGIN}/staff and sign in with cafe / cq02-local-test.`,
  );
  console.log(`Open ${APP_ORIGIN}/customer to claim a local test ticket.`);
  run(
    process.execPath,
    [
      "node_modules/next/dist/bin/next",
      "dev",
      "--hostname",
      "127.0.0.1",
      "--port",
      "3000",
    ],
    { env },
  );
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
