import { pool } from "./db";
import { storage } from "./storage";

async function main() {
  const username = process.env.ADMIN_USERNAME?.trim();
  const password = process.env.ADMIN_PASSWORD;

  if (!username || username.length > 64) {
    throw new Error("Set ADMIN_USERNAME to a non-empty value of at most 64 characters.");
  }
  if (!password) {
    throw new Error("Set ADMIN_PASSWORD in Replit Secrets before running this command.");
  }

  await storage.upsertAdminUser(username, password);
  console.log("Administrator credentials created or reset. Remove ADMIN_PASSWORD from Secrets now.");
}

main()
  .catch((error) => {
    console.error(error instanceof Error ? error.message : "Administrator setup failed.");
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
