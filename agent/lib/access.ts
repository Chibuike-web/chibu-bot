import { type Session, sessionToken } from "./accounts/accounts";
import { accountsEnabled } from "./accounts/config";
import { findSession, renameAccount } from "./accounts/directory";
import { avatars, defaultAvatar } from "./avatars";
import { hostIsProtected, requestHost } from "./protection";
import { readDoc, writeDoc } from "./store";

/**
 * Who may use the console routes, and which workspace they see.
 *
 * A deployment is one owner's: on Vercel, Vercel Authentication decides who
 * gets in, and a local dev server is open to this machine.
 */
export interface Access {
	readonly workspaceId: string;
	/** Where this person's name and photo are kept: their own workspace when they have an account. */
	readonly profileId: string;
	readonly user: string;
	/** Who that is, for the console: a display name and, when Vercel knows them, a picture. */
	readonly profile: Profile;
	/**
	 * May change the whole deployment's settings (see `settings/store.ts`):
	 * Vercel Authentication on production, or anyone who reaches an open server.
	 */
	readonly owner: boolean;
}

export interface Profile {
	readonly name: string;
	readonly avatarUrl: string | null;
	/** Where the name came from: the caller's header, Vercel's sign-in, a name set in the console, or nothing (the shared operator). */
	readonly source: "header" | "vercel" | "account" | "workspace" | "none";
	readonly photo?: string | null;
	readonly email?: string;
}

export type Gate =
	| { ok: true; access: Access }
	| { ok: false; status: 400 | 401 | 403 | 503; error: string };

const WORKSPACE = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const DEFAULT_WORKSPACE = process.env.BOT_DEFAULT_WORKSPACE ?? "default";

/** Open access is for a local dev server. A deployment must opt in explicitly. */
export const openAllowed = (): boolean =>
	process.env.BOT_CONSOLE_OPEN === "1" ||
	(process.env.VERCEL !== "1" && process.env.NODE_ENV !== "production");

/**
 * The signed-in Vercel user, from the cookie Vercel Authentication sets.
 *
 * On a protected deployment every request arrives with `_vercel_jwt`, whose
 * payload names the account that passed the sign-in. Vercel is the one who
 * checked it, at the edge, before the request reached here; reading the claims
 * only puts a name and a face on a caller that is already trusted. Nothing here
 * grants access: `authenticate` decides that from the protection probe.
 */
function vercelIdentity(request: Request): { name: string; avatarUrl: string | null } | null {
	const cookie = request.headers.get("cookie") ?? "";
	const match = /(?:^|;\s*)_vercel_jwt=([^;]+)/.exec(cookie);
	if (match === null || match[1] === undefined) return null;
	const parts = match[1].split(".");
	if (parts.length < 2 || parts[1] === undefined) return null;
	try {
		const claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<
			string,
			unknown
		>;
		const name = [claims.username, claims.email, claims.sub].find(
			(value): value is string => typeof value === "string" && value.trim() !== "",
		);
		if (name === undefined) return null;
		const id = typeof claims.sub === "string" ? claims.sub : null;
		return {
			name: name.slice(0, 200),
			avatarUrl:
				id === null ? null : `https://vercel.com/api/www/avatar/${encodeURIComponent(id)}?s=64`,
		};
	} catch {
		return null;
	}
}

export function profile(request: Request): Profile {
	const header = request.headers.get("x-bot-user")?.trim();
	if (header) return { name: header.slice(0, 200), avatarUrl: null, source: "header" };
	const vercel = vercelIdentity(request);
	if (vercel !== null) return { ...vercel, source: "vercel" };
	return { name: "operator", avatarUrl: null, source: "none" };
}

/**
 * On Vercel the owner is whoever Vercel Authentication lets through, once the
 * app has confirmed the host is protected (see `protection.ts`).
 */
export const vercelAuthentication = (): boolean => process.env.VERCEL === "1";

// ---------------------------------------------------------------------------
// A name and photo set in the console, for a workspace nobody signs in to by name.
// ---------------------------------------------------------------------------

const profileKey = (workspaceId: string) => `settings/${workspaceId}/operator.json`;
const NAME_MAX = 80;

interface StoredProfile {
	readonly name: string;
	readonly photo?: string | null;
	readonly at: string;
}

export async function storedProfile(workspaceId: string): Promise<StoredProfile | null> {
	return (await readDoc<StoredProfile>(profileKey(workspaceId)))?.value ?? null;
}

export async function updateStoredProfile(
	workspaceId: string,
	changes: { readonly name?: string; readonly photo?: string | null },
): Promise<StoredProfile> {
	const current = await storedProfile(workspaceId);
	const name = changes.name ?? current?.name ?? "";
	const next = {
		name: name.trim().replace(/\s+/g, " ").slice(0, NAME_MAX),
		photo: changes.photo === undefined ? (current?.photo ?? null) : changes.photo,
		at: new Date().toISOString(),
	};
	await writeDoc(profileKey(workspaceId), next);
	return next;
}

function picture(stored: StoredProfile | null, fallback: string | null) {
	const photo = stored?.photo ?? null;
	const drawing = avatars.find((avatar) => avatar.label === photo);
	const uploaded = photo?.startsWith("data:") === true;

	let avatarUrl = fallback;
	if (drawing) {
		avatarUrl = drawing.photo;
	} else if (uploaded) {
		avatarUrl = `/bot/v1/profile/photo?v=${Date.parse(stored?.at ?? "")}`;
	}

	return { avatarUrl, photo: uploaded ? "upload" : photo };
}

export function workspaceProfile(stored: StoredProfile | null): Profile {
	const name = stored?.name.trim() || null;

	return {
		name: name ?? "operator",
		source: name === null ? "none" : "workspace",
		...picture(stored, name === null ? avatars[0]!.photo : null),
	};
}

function accountProfile({ email, name }: Session, stored: StoredProfile | null): Profile {
	return {
		name: name ?? email,
		email,
		source: "account",
		...picture(stored, name === null ? defaultAvatar(email) : null),
	};
}

export async function updateProfile(
	{ profile, profileId }: Access,
	changes: { readonly name?: string; readonly photo?: string | null },
): Promise<void> {
	if (profile.email === undefined) {
		await updateStoredProfile(profileId, changes);
		return;
	}

	if (changes.name !== undefined) {
		const name = changes.name.trim().replace(/\s+/g, " ").slice(0, NAME_MAX);
		await renameAccount(profile.email, name || null);
	}
	if (changes.photo !== undefined) await updateStoredProfile(profileId, { photo: changes.photo });
}

export function localConsole(host: string): boolean {
	return (
		!vercelAuthentication() &&
		openAllowed() &&
		["localhost", "127.0.0.1", "[::1]"].includes(host.toLowerCase().replace(/:\d+$/, ""))
	);
}

async function accessFor(request: Request, workspaceId: string, owner: boolean): Promise<Access> {
	const known = profile(request);
	const shown =
		known.source === "none"
			? workspaceProfile(await storedProfile(workspaceId).catch(() => null))
			: known;
	return { workspaceId, profileId: workspaceId, user: known.name, profile: shown, owner };
}

async function accountAccess(request: Request): Promise<Gate> {
	if (request.method !== "GET" && request.headers.get("sec-fetch-site") === "cross-site")
		return { ok: false, status: 403, error: "Another website can't use this server." };

	const token = sessionToken(request);
	const session = token === null ? null : await findSession(token);
	// The console's rewrite to the agent replaces Host; the address the browser used is forwarded.
	const host =
		request.headers.get("x-forwarded-host") ??
		request.headers.get("host") ??
		new URL(request.url).host;
	const expected = request.headers.get("x-console-workspace");
	const workspaceId = session?.workspaceId ?? DEFAULT_WORKSPACE;

	if (expected !== null && expected !== workspaceId)
		return { ok: false, status: 401, error: "Your workspace changed. Reopen the console." };

	if (session === null) {
		if (!localConsole(host) || !localConsole(new URL(request.url).host))
			return { ok: false, status: 401, error: "Sign in to continue." };

		return { ok: true, access: await accessFor(request, DEFAULT_WORKSPACE, true) };
	}

	const stored = await storedProfile(workspaceId);
	return {
		ok: true,
		access: {
			workspaceId,
			profileId: workspaceId,
			user: workspaceId,
			profile: accountProfile(session, stored),
			owner: false,
		},
	};
}

export async function authenticate(request: Request): Promise<Gate> {
	if (accountsEnabled()) {
		try {
			return await accountAccess(request);
		} catch (error) {
			console.error("[accounts] A sign-in could not be checked:", error);
			return {
				ok: false,
				status: 503,
				error: "We couldn't check your sign-in. Try again in a minute.",
			};
		}
	}

	if (vercelAuthentication()) {
		const host = requestHost(request);
		if (host !== null && (await hostIsProtected(host))) {
			// Previews share production's store, so only production's owner changes deployment settings.
			return {
				ok: true,
				access: await accessFor(
					request,
					DEFAULT_WORKSPACE,
					process.env.VERCEL_ENV === "production",
				),
			};
		}
	}

	if (!openAllowed()) {
		return {
			ok: false,
			status: 503,
			error:
				process.env.VERCEL === "1"
					? "This deployment is not protected. Turn on Vercel Authentication for all deployments."
					: "This server is closed. Set BOT_CONSOLE_OPEN=1 to open it to anyone who can reach it, and keep it on a private network.",
		};
	}
	// An open server has no sign-in to stop another website the owner visits from sending it commands.
	if (request.method !== "GET" && request.headers.get("sec-fetch-site") === "cross-site")
		return { ok: false, status: 403, error: "Another website can't use this server." };
	const workspaceId =
		request.headers.get("x-bot-workspace") ??
		new URL(request.url).searchParams.get("workspace") ??
		DEFAULT_WORKSPACE;
	if (!WORKSPACE.test(workspaceId)) return { ok: false, status: 400, error: "invalid workspace" };
	// Whoever reaches an open server is its owner: keep a server opened with BOT_CONSOLE_OPEN=1 on a private network.
	return { ok: true, access: await accessFor(request, workspaceId, true) };
}
