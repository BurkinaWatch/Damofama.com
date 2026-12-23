type AdminTarget = "development" | "railway-production";

function parseArguments(args: string[]) {
  let target: AdminTarget | undefined;
  let confirmProduction = false;

  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];

    if (argument === "--confirm-production") {
      confirmProduction = true;
      continue;
    }

    if (argument === "--target") {
      const value = args[index + 1];
      if (!value || target) {
        throw new Error("Choose exactly one target: development or railway-production.");
      }
      index += 1;
      target = value as AdminTarget;
      continue;
    }

    if (argument.startsWith("--target=")) {
      if (target) {
        throw new Error("Choose exactly one target: development or railway-production.");
      }
      target = argument.slice("--target=".length) as AdminTarget;
      continue;
    }

    throw new Error(`Unknown option: ${argument}`);
  }

  if (target !== "development" && target !== "railway-production") {
    throw new Error(
      "Choose an explicit target: npm run admin:create:dev or npm run admin:create:railway.",
    );
  }

  if (target === "railway-production" && !confirmProduction) {
    throw new Error(
      "Refusing to modify production without --confirm-production.",
    );
  }

  if (target === "development" && confirmProduction) {
    throw new Error("--confirm-production is only valid for railway-production.");
  }

  return { target, confirmProduction };
}

async function main() {
  const { target } = parseArguments(process.argv.slice(2));
  const databaseUrl =
    target === "development"
      ? process.env.DATABASE_URL
      : process.env.RAILWAY_DATABASE_URL;

  if (!databaseUrl) {
    const requiredVariable =
      target === "development" ? "DATABASE_URL" : "RAILWAY_DATABASE_URL";
    throw new Error(`${requiredVariable} must be configured for the selected target.`);
  }

  if (target === "development" && !process.env.REPL_ID) {
    throw new Error(
      "The development target can only run inside the Replit workspace. Use the Railway target for production.",
    );
  }

  const username = process.env.ADMIN_USERNAME?.trim();
  const password = process.env.ADMIN_PASSWORD;

  if (!username || username.length > 64) {
    throw new Error("Set ADMIN_USERNAME to a non-empty value of at most 64 characters.");
  }
  if (!password) {
    throw new Error("Set ADMIN_PASSWORD in Replit Secrets before running this command.");
  }

  // Select the target before importing db.ts; it reads DATABASE_URL on import.
  process.env.DATABASE_URL = databaseUrl;
  process.env.NODE_ENV = target === "railway-production" ? "production" : "development";

  const { pool } = await import("./db");
  try {
    const { storage } = await import("./storage");
    await storage.upsertAdminUser(username, password);
    console.log(
      `Administrator account created or reset in ${target}. Remove ADMIN_PASSWORD from Replit Secrets now.`,
    );
  } finally {
    await pool.end();
  }
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Administrator setup failed.");
    process.exitCode = 1;
  });
