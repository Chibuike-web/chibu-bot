export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A same-origin call to the agent's console routes. */
export async function api(
  path: string,
  init: { method?: string; body?: string; signal?: AbortSignal } = {},
): Promise<Response> {
  return fetch(path, {
    credentials: "same-origin",
    method: init.method ?? "GET",
    body: init.body,
    signal: init.signal,
    headers: init.body === undefined ? undefined : { "content-type": "application/json" },
  });
}

export async function errorMessage(response: Response, fallback: string): Promise<string> {
  try {
    const body: unknown = await response.json();
    if (isRecord(body) && typeof body.error === "string") return body.error;
  } catch {
    // Not JSON; the fallback says enough.
  }
  return fallback;
}
