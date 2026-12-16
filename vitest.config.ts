import path from "node:path";
import { cloudflareTest, readD1Migrations } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

// Keep any local .env (such as Wrangler credentials) out of the Worker's bindings.
process.env.CLOUDFLARE_LOAD_DEV_VARS_FROM_DOT_ENV = "false";

export default defineConfig({
  plugins: [
    cloudflareTest(async () => ({
      remoteBindings: false,
      wrangler: { configPath: "./wrangler.jsonc" },
      miniflare: {
        bindings: {
          TEST_MIGRATIONS: await readD1Migrations(path.join(import.meta.dirname, "migrations")),
          // Fast Open-Meteo failure cases.
          WEATHER_TIMEOUT_MS: "50",
          WEATHER_ATTEMPTS: "2",
          WEATHER_BACKOFF_MS: "1",
        },
      },
    })),
  ],
  test: {
    include: ["test/*.test.ts"],
    setupFiles: ["./test/apply-migrations.ts"],
  },
});
