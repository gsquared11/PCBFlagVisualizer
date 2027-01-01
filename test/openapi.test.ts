// openapi.json is the API's contract. These tests call the Worker for every
// documented API operation and fail when a route, method, parameter, header or
// response shape disagrees with the document. test/node/openapi.test.mjs
// checks the other direction: every route and parameter in the source is
// documented. The page is a static file, which scripts/check-worker.mjs opens.

import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import spec from "../openapi.json";
import { api, reading, resetReadings } from "./helpers";
import { deref, validate } from "./schema";

const METHODS = ["get", "put", "post", "delete", "options", "head", "patch", "trace"] as const;

const operations = Object.entries(spec.paths).flatMap(([path, item]) =>
  METHODS.filter((method) => method in item).map((method) => ({
    path,
    method,
    operation: (item as Record<string, any>)[method],
  })),
);

const apiOperations = operations.filter(({ path }) => path.startsWith("/api/"));

/** The query string built from each required or exemplified parameter's example. */
function exampleQuery(operation: Record<string, any>): string {
  const params = new URLSearchParams();
  for (const parameter of (operation.parameters ?? []).map((node: object) => deref(spec, node))) {
    if (parameter.example !== undefined) params.set(parameter.name, String(parameter.example));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

/** Open-Meteo's GMT unixtime payload: every hour of the requested UTC dates. */
function openMeteo(url: URL) {
  const day = (name: string) => Date.parse(`${url.searchParams.get(name)}T00:00:00Z`) / 1000;
  const hours = Array.from({ length: (day("end_date") - day("start_date")) / 3600 + 24 }, (_, index) => day("start_date") + index * 3600);
  const hourly: Record<string, unknown[]> = { time: hours };
  for (const name of url.searchParams.get("hourly")!.split(",")) hourly[name] = hours.map((_, index) => index % 7);
  return { hourly, hourly_units: { wave_height: "m", ocean_current_velocity: "km/h" } };
}

beforeAll(async () => {
  await resetReadings([
    reading("2025-11-02T04:00:00Z", "Yellow Flag"),
    reading("2025-11-02T08:00:00Z", "Red Flag"),
    reading("2025-11-02T12:00:00Z", "Double Red Flag"),
  ]);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("openapi.json", () => {
  it("is an OpenAPI 3.1 document with the shared conventions", () => {
    expect(spec.openapi).toMatch(/^3\.1\.\d+$/);
    expect(spec.info.title).toBeTruthy();
    expect(Array.isArray(spec["x-entrypoints"])).toBe(true);
    for (const { path, method, operation } of operations) {
      expect(operation.operationId, `${method} ${path}`).toMatch(/^[a-zA-Z]+$/);
      expect(operation["x-auth"], `${method} ${path}`).toBe("public");
      expect(Object.keys(operation.responses), `${method} ${path}`).toContain("200");
    }
  });

  it.each(apiOperations)("$method $path answers as documented", async ({ path, method, operation }) => {
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) =>
      Response.json(openMeteo(new URL(input instanceof Request ? input.url : String(input)))),
    );
    const response = await api(path + exampleQuery(operation), { method: method.toUpperCase() });
    expect(response.status).toBe(200);

    const documented = deref(spec, operation.responses["200"]);
    const [type, media] = Object.entries<Record<string, any>>(documented.content)[0];
    expect(response.headers.get("Content-Type")).toContain(type);
    for (const [name, header] of Object.entries<Record<string, any>>(documented.headers ?? {})) {
      const value = response.headers.get(name);
      const definition = deref(spec, header);
      if (definition.required) expect(value, name).not.toBeNull();
      if (value !== null) expect(validate(spec, definition.schema, value), name).toEqual([]);
    }
    const body = type === "application/json" ? await response.json() : await response.text();
    expect(validate(spec, media.schema, body)).toEqual([]);
  });

  it.each(apiOperations)(
    "$path rejects other methods as documented",
    async ({ path, operation }) => {
      const documented = deref(spec, operation.responses["405"]);
      for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
        const response = await api(path, { method });
        expect(response.status, method).toBe(405);
        expect(response.headers.get("Allow")).toBe("GET");
        expect(validate(spec, documented.content["application/json"].schema, await response.json())).toEqual([]);
      }
    },
  );

  it.each(operations.filter(({ operation }) => operation.responses["400"]))(
    "$path reports invalid parameters as documented",
    async ({ path, operation }) => {
      const bad = new URLSearchParams();
      for (const parameter of operation.parameters.map((node: object) => deref(spec, node))) bad.set(parameter.name, "not-valid");
      const response = await api(`${path}?${bad}`);
      expect(response.status).toBe(400);
      expect(response.headers.get("Cache-Control")).toBe("no-store");
      const documented = deref(spec, operation.responses["400"]);
      expect(validate(spec, documented.content["application/json"].schema, await response.json())).toEqual([]);
    },
  );

  it("documents every route the Worker answers", async () => {
    const response = await api("/api/undocumented");
    expect(response.status).toBe(404);
    expect(Object.keys(spec.paths)).not.toContain("/api/undocumented");
  });
});
