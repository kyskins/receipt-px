import { readFileSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
const generate = () => randomBytes(32).toString("hex");
const password = generate();
const text = readFileSync(".env.example", "utf8")
  .replace("localonly", password)
  .replace("WEBHOOK_ENCRYPTION_KEY=", "WEBHOOK_ENCRYPTION_KEY=" + generate())
  .replace("CRON_SECRET=", "CRON_SECRET=" + generate())
  .replace("SESSION_SECRET=", "SESSION_SECRET=" + generate())
  .replace("APP_DB_PASSWORD=", "APP_DB_PASSWORD=" + generate())
  .replace("POSTGRES_PASSWORD=", "POSTGRES_PASSWORD=" + password);
if (!text.includes(password)) throw Error("Invalid .env.example");
writeFileSync(".env", text, { flag: "wx", mode: 0o600 });
console.log(
  "Created .env · set APP_ORIGIN, DATABASE_URL and ADMIN_WALLETS before login",
);
