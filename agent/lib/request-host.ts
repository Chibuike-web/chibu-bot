/** The host the caller used. On Vercel the edge sets these headers; callers cannot. */
export function requestHost(request: Request): string | null {
  const raw =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host") ?? new URL(request.url).host;
  const host = raw.split(",")[0]?.trim().toLowerCase() ?? "";
  return /^[a-z0-9.-]+(:\d+)?$/.test(host) ? host : null;
}
