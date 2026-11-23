import { readDoc, writeDoc } from "./store";

/**
 * Which workspace a console request is for, and who is asking.
 *
 * Warning: there is no sign-in. Anyone who can reach the server has full
 * control of its Bots, computer, connectors and model spend, so keep it on a
 * machine or network you trust until authentication is added.
 */
export interface Access {
  readonly workspaceId: string;
  readonly user: string;
  /** Who that is, for the console: a display name and, when known, a picture. */
  readonly profile: Profile;
  /** May change the whole deployment's settings (see `settings/store.ts`). */
  readonly owner: boolean;
}

export interface Profile {
  readonly name: string;
  readonly avatarUrl: string | null;
  /** Where the name came from: the caller's header, a name set in the console, or nothing (the shared operator). */
  readonly source: "header" | "workspace" | "none";
}

export type Gate =
  | { ok: true; access: Access }
  | { ok: false; status: 400; error: string };

const WORKSPACE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const DEFAULT_WORKSPACE = process.env.BOT_DEFAULT_WORKSPACE ?? "default";

function user(request: Request): string {
  return profile(request).name;
}

export function profile(request: Request): Profile {
  const header = request.headers.get("x-bot-user")?.trim();
  if (header) return { name: header.slice(0, 200), avatarUrl: null, source: "header" };
  return { name: "operator", avatarUrl: null, source: "none" };
}

// ---------------------------------------------------------------------------
// A name set in the console, for a caller that names nobody.
// ---------------------------------------------------------------------------

const nameKey = (workspaceId: string) => `settings/${workspaceId}/operator.json`;
const NAME_MAX = 80;

export async function storedName(workspaceId: string): Promise<string | null> {
  const doc = (await readDoc<{ readonly name: string }>(nameKey(workspaceId)))?.value;
  return doc === undefined || doc.name.trim() === "" ? null : doc.name;
}

/** Sets, or with an empty name clears, what the console calls the person in this workspace. */
export async function setStoredName(workspaceId: string, raw: string): Promise<string | null> {
  const name = raw.trim().replace(/\s+/g, " ").slice(0, NAME_MAX);
  await writeDoc(nameKey(workspaceId), { name, at: new Date().toISOString() });
  return name === "" ? null : name;
}

/** Who this is, for the console and the session: a header first, then the name set in the console. */
async function accessFor(request: Request, workspaceId: string): Promise<Access> {
  const known = profile(request);
  const name = known.source === "none" ? await storedName(workspaceId).catch(() => null) : null;
  return {
    workspaceId,
    user: user(request),
    profile: name === null ? known : { name, avatarUrl: null, source: "workspace" },
    owner: true,
  };
}

export async function authenticate(request: Request): Promise<Gate> {
  const workspaceId =
    request.headers.get("x-bot-workspace") ??
    new URL(request.url).searchParams.get("workspace") ??
    DEFAULT_WORKSPACE;
  if (!WORKSPACE.test(workspaceId)) return { ok: false, status: 400, error: "invalid workspace" };
  return { ok: true, access: await accessFor(request, workspaceId) };
}
