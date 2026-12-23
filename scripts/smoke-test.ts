import { spawn, type ChildProcess } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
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

function processOutput(
  stdout: string,
  stderr: string,
  sensitiveValues: string[] = [],
): string {
  let output = [stdout, stderr].filter(Boolean).join("\n");
  for (const value of sensitiveValues) {
    if (value) output = output.replaceAll(value, "[REDACTED]");
  }
  return output
    .replace(/connect\.sid=[^;\s,"]+/gi, "connect.sid=[REDACTED]")
    .slice(-20_000);
}

function assertPasswordsNotLogged(stdout: string, stderr: string, passwords: string[]): void {
  const output = [stdout, stderr].filter(Boolean).join("\n");
  if (passwords.some((password) => password && output.includes(password))) {
    throw new Error("The app wrote a submitted password to its logs.");
  }
}

function assertProcessRunning(
  child: ChildProcess,
  stdout: string,
  stderr: string,
  sensitiveValues: string[] = [],
): void {
  if (child.exitCode !== null || child.signalCode !== null) {
    throw new Error(
      `The app exited before the smoke test completed (exit code: ${child.exitCode ?? "none"}, signal: ${child.signalCode ?? "none"}).\n${processOutput(stdout, stderr, sensitiveValues)}`,
    );
  }
}

async function createSmokeAdmin(env: NodeJS.ProcessEnv): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "server/create-admin.ts"],
      { cwd: projectRoot, env, stdio: "ignore" },
    );
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Administrator provisioning command timed out."));
    }, startupTimeoutMs);

    child.once("error", () => {
      clearTimeout(timeout);
      reject(new Error("Could not start the administrator provisioning command."));
    });
    child.once("exit", (code) => {
      clearTimeout(timeout);
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Administrator provisioning command exited with code ${code ?? "none"}.`));
      }
    });
  });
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

async function startProductionAuthProbe(
  env: NodeJS.ProcessEnv,
  sensitiveValues: string[],
): Promise<{ child: ChildProcess; port: number }> {
  const { createServer } = await import("node:net");
  const portServer = createServer();
  const port = await new Promise<number>((resolve, reject) => {
    portServer.once("error", reject);
    portServer.listen(0, "127.0.0.1", () => {
      const address = portServer.address();
      if (!address || typeof address === "string") {
        reject(new Error("Could not allocate a local port for the production auth test."));
        return;
      }
      resolve(address.port);
    });
  });
  await new Promise<void>((resolve, reject) => {
    portServer.close((error) => (error ? reject(error) : resolve()));
  });

  const probeEnv = {
    ...env,
    NODE_ENV: "production",
    PORT: String(port),
  };
  const probeSource = `
    import express from "express";
    import { setupAuth } from "./server/auth.ts";

    const app = express();
    app.use(express.json());
    app.use(express.urlencoded({ extended: false }));
    setupAuth(app);
    app.listen(Number(process.env.PORT), "127.0.0.1", () => {
      console.log("production auth probe listening on port " + process.env.PORT);
    });
  `;
  const child = spawn(
    process.execPath,
    ["node_modules/tsx/dist/cli.mjs", "--eval", probeSource],
    { cwd: projectRoot, env: probeEnv, stdio: ["ignore", "pipe", "pipe"] },
  );
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (chunk: Buffer) => {
    stdout += chunk.toString();
  });
  child.stderr?.on("data", (chunk: Buffer) => {
    stderr += chunk.toString();
  });

  const deadline = Date.now() + startupTimeoutMs;
  try {
    while (!stdout.includes(`production auth probe listening on port ${port}`)) {
      assertProcessRunning(child, stdout, stderr, sensitiveValues);
      if (Date.now() >= deadline) {
        throw new Error(
          `The production auth test did not start within ${startupTimeoutMs / 1000} seconds.\n${processOutput(stdout, stderr, sensitiveValues)}`,
        );
      }
      await delay(100);
    }
  } catch (error) {
    await stopProcess(child);
    throw error;
  }

  return { child, port };
}

function assertProductionSessionCookie(setCookie: string): string {
  const [cookiePair, ...attributes] = setCookie.split(";");
  const parsedAttributes = new Map(
    attributes.map((attribute) => {
      const [name, ...value] = attribute.trim().split("=");
      return [name.toLowerCase(), value.join("=").toLowerCase()];
    }),
  );

  if (!cookiePair || !parsedAttributes.has("secure")) {
    throw new Error("The production session cookie is missing the Secure attribute.");
  }
  if (!parsedAttributes.has("httponly")) {
    throw new Error("The production session cookie is missing the HttpOnly attribute.");
  }
  if (parsedAttributes.get("samesite") !== "lax") {
    throw new Error("The production session cookie must use SameSite=Lax.");
  }

  return cookiePair;
}

async function main(): Promise<void> {
  const schemaName = `smoke_${randomUUID().replaceAll("-", "")}`;
  const schema = quoteIdentifier(schemaName);
  const smokeUsername = `smoke-admin-${randomUUID()}`;
  const smokePassword = randomBytes(24).toString("base64url");
  const wrongSmokePassword = randomBytes(24).toString("base64url");
  const smokeSessionSecret = randomBytes(32).toString("hex");
  const setupPool = new Pool({ connectionString: databaseUrl });
  let schemaCreated = false;
  let child: ChildProcess | undefined;
  let productionAuthChild: ChildProcess | undefined;
  let stdout = "";
  let stderr = "";
  let sessionCookie = "";
  const sensitiveValues = [smokePassword, wrongSmokePassword, smokeSessionSecret];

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

    const smokeEnv: NodeJS.ProcessEnv = {
      ...process.env,
      DATABASE_URL: scopedUrl.toString(),
      DRIZZLE_MIGRATIONS_SCHEMA: schemaName,
      NODE_ENV: "development",
      PORT: String(port),
      SESSION_SECRET: smokeSessionSecret,
      ADMIN_USERNAME: smokeUsername,
      ADMIN_PASSWORD: smokePassword,
    };

    child = spawn(
      process.execPath,
      ["node_modules/tsx/dist/cli.mjs", "server/index.ts"],
      {
        cwd: projectRoot,
        env: smokeEnv,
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
      assertProcessRunning(child, stdout, stderr, sensitiveValues);
      if (Date.now() >= deadline) {
        throw new Error(
          `The app did not finish starting within ${startupTimeoutMs / 1000} seconds.\n${processOutput(stdout, stderr, sensitiveValues)}`,
        );
      }
      await delay(100);
    }

    for (const endpoint of endpoints) {
      assertProcessRunning(child, stdout, stderr, sensitiveValues);
      const response = await fetch(`http://127.0.0.1:${port}${endpoint}`, {
        signal: AbortSignal.timeout(10_000),
      });
      const body = await response.text();

      if (!response.ok) {
        throw new Error(
          `${endpoint} returned HTTP ${response.status}: ${body.slice(0, 1_000)}\n${processOutput(stdout, stderr, sensitiveValues)}`,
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

    const unauthenticatedResponse = await fetch(`http://127.0.0.1:${port}/api/user`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (unauthenticatedResponse.status !== 401) {
      throw new Error(`/api/user without a session returned HTTP ${unauthenticatedResponse.status}, expected 401.`);
    }

    await createSmokeAdmin(smokeEnv);

    const rejectedLoginResponse = await fetch(`http://127.0.0.1:${port}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: smokeUsername, password: wrongSmokePassword }),
      signal: AbortSignal.timeout(10_000),
    });
    if (rejectedLoginResponse.status !== 401) {
      throw new Error(
        `/api/login with an incorrect password returned HTTP ${rejectedLoginResponse.status}, expected 401.\n${processOutput(stdout, stderr, sensitiveValues)}`,
      );
    }
    if (rejectedLoginResponse.headers.has("set-cookie")) {
      throw new Error("/api/login with an incorrect password set a session cookie.");
    }

    const afterRejectedLoginResponse = await fetch(`http://127.0.0.1:${port}/api/user`, {
      signal: AbortSignal.timeout(10_000),
    });
    if (afterRejectedLoginResponse.status !== 401) {
      throw new Error(
        `/api/user after an incorrect login returned HTTP ${afterRejectedLoginResponse.status}, expected 401.\n${processOutput(stdout, stderr, sensitiveValues)}`,
      );
    }
    await delay(100);
    assertPasswordsNotLogged(stdout, stderr, [wrongSmokePassword]);

    const loginResponse = await fetch(`http://127.0.0.1:${port}/api/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username: smokeUsername, password: smokePassword }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!loginResponse.ok) {
      throw new Error(
        `/api/login returned HTTP ${loginResponse.status}.\n${processOutput(stdout, stderr, sensitiveValues)}`,
      );
    }
    const loginUser = await loginResponse.json() as { username?: string; role?: string };
    if (loginUser.username !== smokeUsername || loginUser.role !== "admin") {
      throw new Error("/api/login did not return the expected administrator account.");
    }

    sessionCookie = loginResponse.headers.get("set-cookie")?.split(";")[0] ?? "";
    if (!sessionCookie) {
      throw new Error("/api/login succeeded but did not set a session cookie.");
    }
    sensitiveValues.push(sessionCookie, sessionCookie.split("=")[1] ?? "");

    const authenticatedResponse = await fetch(`http://127.0.0.1:${port}/api/user`, {
      headers: { Cookie: sessionCookie },
      signal: AbortSignal.timeout(10_000),
    });
    if (!authenticatedResponse.ok) {
      throw new Error(
        `/api/user with the login session returned HTTP ${authenticatedResponse.status}.\n${processOutput(stdout, stderr, sensitiveValues)}`,
      );
    }
    const authenticatedUser = await authenticatedResponse.json() as { username?: string; role?: string };
    if (authenticatedUser.username !== smokeUsername || authenticatedUser.role !== "admin") {
      throw new Error("/api/user did not return the expected authenticated administrator.");
    }

    const logoutResponse = await fetch(`http://127.0.0.1:${port}/api/logout`, {
      method: "POST",
      headers: { Cookie: sessionCookie },
      signal: AbortSignal.timeout(10_000),
    });
    if (!logoutResponse.ok) {
      throw new Error(`/api/logout returned HTTP ${logoutResponse.status}.`);
    }

    const loggedOutResponse = await fetch(`http://127.0.0.1:${port}/api/user`, {
      headers: { Cookie: sessionCookie },
      signal: AbortSignal.timeout(10_000),
    });
    if (loggedOutResponse.status !== 401) {
      throw new Error(
        `/api/user after logout returned HTTP ${loggedOutResponse.status}, expected 401.\n${processOutput(stdout, stderr, sensitiveValues)}`,
      );
    }

    const productionAuthProbe = await startProductionAuthProbe(smokeEnv, sensitiveValues);
    productionAuthChild = productionAuthProbe.child;
    const productionLoginResponse = await fetch(
      `http://127.0.0.1:${productionAuthProbe.port}/api/login`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Forwarded-Proto": "https",
        },
        body: JSON.stringify({ username: smokeUsername, password: smokePassword }),
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!productionLoginResponse.ok) {
      throw new Error(
        `Production /api/login returned HTTP ${productionLoginResponse.status}.`,
      );
    }
    const productionSetCookie = productionLoginResponse.headers.get("set-cookie") ?? "";
    const productionSessionCookie = assertProductionSessionCookie(productionSetCookie);
    sensitiveValues.push(
      productionSessionCookie,
      productionSessionCookie.split("=")[1] ?? "",
    );

    const productionAuthenticatedResponse = await fetch(
      `http://127.0.0.1:${productionAuthProbe.port}/api/user`,
      {
        headers: {
          Cookie: productionSessionCookie,
          "X-Forwarded-Proto": "https",
        },
        signal: AbortSignal.timeout(10_000),
      },
    );
    if (!productionAuthenticatedResponse.ok) {
      throw new Error(
        `Production /api/user with the proxy-forwarded login session returned HTTP ${productionAuthenticatedResponse.status}.`,
      );
    }
    const productionUser = await productionAuthenticatedResponse.json() as {
      username?: string;
      role?: string;
    };
    if (productionUser.username !== smokeUsername || productionUser.role !== "admin") {
      throw new Error("The production auth test did not preserve the session behind the proxy.");
    }

    await stopProcess(productionAuthChild);
    productionAuthChild = undefined;

    await delay(100);
    assertProcessRunning(child, stdout, stderr, sensitiveValues);
    assertPasswordsNotLogged(stdout, stderr, [smokePassword, wrongSmokePassword]);
    console.log(
      `Smoke test passed: ${endpoints.join(", ")}, rejected admin login, admin login, /api/user session, logout, production proxy cookie security`,
    );
  } finally {
    if (productionAuthChild) await stopProcess(productionAuthChild);
    if (child) await stopProcess(child);
    if (schemaCreated) {
      await setupPool.query(`DROP SCHEMA ${schema} CASCADE`);
    }
    await setupPool.end();
  }
}

await main();
