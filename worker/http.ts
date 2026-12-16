export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function json(body: unknown, init: ResponseInit = {}): Response {
  const headers = new Headers(init.headers);
  headers.set("Content-Type", "application/json");
  return new Response(JSON.stringify(body), { ...init, headers });
}

/** Every API error is JSON shaped {"error": message} and is never cached. */
export function errorResponse(status: number, message: string): Response {
  return json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
