import { applyD1Migrations } from "cloudflare:test";
import { env } from "cloudflare:workers";

await applyD1Migrations(env.FLAGS, env.TEST_MIGRATIONS);
