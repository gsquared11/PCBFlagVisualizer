import { env, exports } from "cloudflare:workers";

export interface Reading {
  flag_type: string;
  date_time: string;
}

// Each test file shares one database and one cache. Numbering every insert
// from a fresh base gives each test its own data version, so a response
// cached by an earlier test is never served to a later one.
let nextId = 1;

export async function resetReadings(readings: Reading[] = []): Promise<number[]> {
  await env.FLAGS.prepare("DELETE FROM flag_data").run();
  return insertReadings(readings);
}

export async function insertReadings(readings: Reading[]): Promise<number[]> {
  const base = nextId;
  nextId += readings.length + 1000;
  const ids = readings.map((_, index) => base + index);
  for (let index = 0; index < readings.length; index += 50) {
    await env.FLAGS.batch(
      readings.slice(index, index + 50).map((reading, offset) =>
        env.FLAGS.prepare("INSERT INTO flag_data (id, flag_type, date_time) VALUES (?1, ?2, ?3)")
          .bind(ids[index + offset], reading.flag_type, reading.date_time),
      ),
    );
  }
  if (!readings.length) nextId += 1000;
  return ids;
}

export function api(path: string, init?: RequestInit): Promise<Response> {
  return exports.default.fetch(new Request(`https://pcb.example.test${path}`, init));
}

export async function apiJson<T = any>(path: string): Promise<{ status: number; body: T; headers: Headers }> {
  const response = await api(path);
  return { status: response.status, body: (await response.json()) as T, headers: response.headers };
}

export const reading = (date_time: string, flag_type = "Yellow Flag"): Reading => ({ flag_type, date_time });
