// Optional overrides that wrangler.jsonc does not set. Tests use them to keep
// Open-Meteo timeout cases fast.
interface Env {
  WEATHER_TIMEOUT_MS?: string;
  WEATHER_ATTEMPTS?: string;
  WEATHER_BACKOFF_MS?: string;
}
