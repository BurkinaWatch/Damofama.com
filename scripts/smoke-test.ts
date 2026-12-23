import { spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import pg from "pg";

const { Pool } = pg;
const projectRoot = fileURLToPath(new URL("..", import.meta.url));
const databaseUrl = process.env.TEST_DATABASE_URL;
const endpoints = ["/api/albums", "/api/tracks", "/api/events", "/api/videos"];
const startupTimeoutMs = 60_000;

if (!databaseUrl) {
  throw new Error(
    "TEST_DATABASE_URL must point to a disposable PostgreSQL database with permission to create and drop schemas.",
  );
}

function quoteIdentifier(identifier: string): string {
  return `"${identifier.replaceAll('"', '""')}"`;
}

function processOutput(stdout: string, stderr: string): string {
  return [stdout, stderr].filter(Boolean).join("\n").slice(-20_000);
}

function assertProcessRunning(child: ChildProcess, stdout: string, stderr: string): void {
  if (child.exitCode !== null || child.signalCode !== null) {
    throw new Error(
      `The app exited before the smoke test completed (exit code: ${child.exitCode ?? "none"}, signal: ${child.signalCode ?? "none"}).\n${processOutput(stdout, stderr)}`,
    );
  }
}

async function stopProcess(child: ChildProcess): Promise<void> {
  if (child.exitCode !== null || child.signalCode !== null) return;

  child.kill("SIGTERM");
  await Promise.race([
    new Promise<void>((resolve) => child.once("exit", () => resolve())),
    delay(5_000).then(() => {
      child.kill("SIGKILL");
    }),
  ]);
}

async function main(): Promise<void> {
  const schemaName = `smoke_${randomUUID().replaceAll("-", "")}`;
  const schema = quoteIdentifier(schemaName);
  const setupPool = new Pool({ connectionString: databaseUrl });
  let schemaCreated = false;
  let child: ChildProcess | undefined;
  let stdout = "";
  let stderr = "";

  try {
    await setupPool.query(`CREATE SCHEMA ${schema}`);
    schemaCreated = true;

    const scopedUrl = new URL(databaseUrl);
    const searchPath = `${schemaName},public`;
    scopedUrl.searchParams.set("options", `-csearch_path=${searchPath}`);

    const { createServer } = await import("node:net");
    const portServer = createServer();
    const port = await new Promise<number>((resolve, reject) => {
      portServer.once("error", reject);
      portServer.listen(0, "127.0.0.1", () => {
        const address = portServer.address();
        if (!address || typeof address === "string") {
          reject(new Error("Could not allocate a local port for the smoke test."));
          return;
        }
        resolve(address.port);
      });
    });
    await new Promise<void>((resolve, reject) => {
      portServer.close((error) => (error ? reject(error) : resolve()));
    });

    child = spawn(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "server/index.ts"],
      {
        cwd: projectRoot,
        env: {
          ...process.env,
          DATABASE_URL: scopedUrl.toString(),
          DRIZZLE_MIGRATIONS_SCHEMA: schemaName,
          NODE_ENV: "development",
          PORT: String(port),
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    child.stdout?.on("data", (chunk: Buffer) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      stderr += chunk.toString();
    });

    const deadline = Date.now() + startupTimeoutMs;
    while (!stdout.includes(`serving on port ${port}`)) {
      assertProcessRunning(child, stdout, stderr);
      if (Date.now() >= deadline) {
        throw new Error(
          `The app did not finish starting within ${startupTimeoutMs / 1000} seconds.\n${processOutput(stdout, stderr)}`,
        );
      }
      await delay(100);
    }

    for (const endpoint of endpoints) {
      assertProcessRunning(child, stdout, stderr);
      const response = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
        signal: AbortSignal.timeout(10_000),
      });
      const body = await response.text();

      if (!response.ok) {
        throw new Error(
          `${endpoint} returned HTTP ${response.status}: ${body.slice(0, 1_000)}\n${processOutput(stdout, stderr)}`,
        );
      }

      let payload: unknown;
      try {
        payload = JSON.parse(body);
      } catch {
        throw new Error(`${endpoint} returned a successful status but not valid JSON.`);
      }
      if (!Array.isArray(payload)) {
        throw new Error(`${endpoint} returned a successful status but the response was not a list.`);
      }
    }

    await delay(100);
    assertProcessRunning(child, stdout, stderr);
    console.log(`Smoke test passed: ${endpoints.join(", ")}`);
  } finally {
    if (child) await stopProcess(child);
    if (schemaCreated) {
      await setupPool.query(`DROP SCHEMA ${schema} CASCADE`);
    }
    await setupPool.end();
  }
}

await main();
