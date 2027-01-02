import { createHash, createHmac, randomBytes, randomInt, randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";

import { accountConfig } from "./config";
import { database, transaction } from "./database";
import { sendEmail } from "./mail";
import { checkPassword, hashPassword } from "./password";
import type { VercelProfile } from "./schemas";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

export const CODE_LIFE = 15 * MINUTE;
const CODE_ATTEMPTS = 5;
const RESET_LIFE = 30 * MINUTE;
const SESSION_IDLE = 7 * DAY;
export const SESSION_LIFE = 30 * DAY;
export const SESSION_COOKIE = "__Host-chibu_session";
export const SIGN_UP_COOKIE = "__Host-chibu_signup";
export const RESET_COOKIE = "__Host-chibu_reset";
export const VERCEL_COOKIE = "__Host-chibu_vercel";

export interface Session {
	readonly email: string;
	readonly name: string | null;
	readonly workspaceId: string;
}

export type Send = () => Promise<void>;

const digest = (value: string): string => createHash("sha256").update(value).digest("base64url");

const codeDigest = (code: string): string =>
	createHmac("sha256", accountConfig().BOT_ACCOUNT_KEY).update(code).digest("base64url");

const newCode = (): string => randomInt(1_000_000).toString().padStart(6, "0");

const codeEmail = (to: string, code: string): Send => {
	return () =>
		sendEmail({
			to,
			subject: "Your Chibu code",
			text: `Your code is ${code}. It works once and expires in 15 minutes.`,
		});
};

export async function signUp(
	email: string,
	password: string,
	name = "",
): Promise<{ challengeId: string; send: Send }> {
	const passwordHash = await hashPassword(password);
	const challengeId = randomUUID();
	const code = newCode();
	const db = database();

	const taken = transaction(db, () => {
		db.prepare("INSERT INTO users (id, email) VALUES (?, ?) ON CONFLICT (email) DO NOTHING").run(
			randomUUID(),
			email,
		);
		const user = db.prepare("SELECT id, verified_at FROM users WHERE email = ?").get(email);
		if (!user) throw new Error("The new account was not saved.");
		if (user.verified_at !== null) {
			db.prepare("UPDATE users SET reminder_id = ? WHERE id = ?").run(challengeId, String(user.id));
			return true;
		}

		db.prepare("DELETE FROM verification_codes WHERE user_id = ?").run(String(user.id));
		db.prepare(
			`INSERT INTO verification_codes (id, user_id, password_hash, name, code_digest, expires_at, attempts_left)
			VALUES (?, ?, ?, ?, ?, ?, ?)`,
		).run(
			challengeId,
			String(user.id),
			passwordHash,
			name || null,
			codeDigest(code),
			Date.now() + CODE_LIFE,
			CODE_ATTEMPTS,
		);
		return false;
	});

	if (!taken) return { challengeId, send: codeEmail(email, code) };

	return { challengeId, send: accountReminder(email) };
}

function accountReminder(email: string): Send {
	return () =>
		sendEmail({
			to: email,
			subject: "You already have a Chibu account",
			text: `Someone tried to sign up with this address. Sign in at ${accountConfig().BOT_APP_URL}, or choose "Forgot password?" there. If it was not you, ignore this email.`,
		});
}

export function prepareResend(challengeId: string): { email: string; send: Send } | null {
	const db = database();
	const challenge = db
		.prepare(
			`SELECT users.email, verification_codes.code_digest FROM verification_codes
		JOIN users ON users.id = verification_codes.user_id
		WHERE verification_codes.id = ? AND consumed_at IS NULL`,
		)
		.get(challengeId);

	if (!challenge) {
		const reminder = db.prepare("SELECT email FROM users WHERE reminder_id = ?").get(challengeId);
		if (!reminder) return null;

		const email = String(reminder.email);
		return { email, send: accountReminder(email) };
	}

	const email = String(challenge.email);
	const send = async () => {
		const code = newCode();
		await codeEmail(email, code)();

		// Keep the previous code usable if delivery fails, and never overwrite a newer code.
		const result = db
			.prepare(
				`UPDATE verification_codes SET code_digest = ?, expires_at = ?, attempts_left = ?
			WHERE id = ? AND consumed_at IS NULL AND code_digest = ?`,
			)
			.run(
				codeDigest(code),
				Date.now() + CODE_LIFE,
				CODE_ATTEMPTS,
				challengeId,
				String(challenge.code_digest),
			);
		if (!result.changes) throw new Error("The pending sign-up changed during delivery.");
	};

	return { email, send };
}

export function verifyCode(
	challengeId: string,
	code: string,
	previousToken: string | null,
): string | null {
	const db = database();
	const now = Date.now();

	return transaction(db, () => {
		const challenge = db
			.prepare(
				`SELECT user_id, password_hash, name, code_digest FROM verification_codes
				WHERE id = ? AND consumed_at IS NULL AND expires_at > ? AND attempts_left > 0`,
			)
			.get(challengeId, now);
		if (!challenge) return null;

		if (challenge.code_digest !== codeDigest(code)) {
			db.prepare(
				"UPDATE verification_codes SET attempts_left = attempts_left - 1 WHERE id = ?",
			).run(challengeId);
			return null;
		}

		db.prepare("UPDATE verification_codes SET consumed_at = ? WHERE id = ?").run(now, challengeId);
		db.prepare("UPDATE users SET password_hash = ?, name = ?, verified_at = ? WHERE id = ?").run(
			String(challenge.password_hash),
			typeof challenge.name === "string" ? challenge.name : null,
			now,
			String(challenge.user_id),
		);
		createWorkspace(db, String(challenge.user_id));
		return startSession(db, String(challenge.user_id), previousToken);
	});
}

function createWorkspace(db: DatabaseSync, userId: string): void {
	db.prepare("INSERT INTO workspaces (id, owner_id) VALUES (?, ?)").run(
		`ws_${randomUUID()}`,
		userId,
	);
}

// Callers must check `email_verified` first: the email alone can open an existing account.
export function signInWithVercel(
	{ sub, email, name }: VercelProfile,
	previousToken: string | null,
): string {
	const db = database();

	return transaction(db, () => {
		const known = db
			.prepare("SELECT user_id FROM identities WHERE provider = 'vercel' AND subject = ?")
			.get(sub);
		if (known) return startSession(db, String(known.user_id), previousToken);

		db.prepare("INSERT INTO users (id, email) VALUES (?, ?) ON CONFLICT (email) DO NOTHING").run(
			randomUUID(),
			email,
		);
		const user = db.prepare("SELECT id, verified_at FROM users WHERE email = ?").get(email);
		if (!user) throw new Error("The new account was not saved.");
		const userId = String(user.id);

		if (user.verified_at === null) {
			db.prepare("DELETE FROM verification_codes WHERE user_id = ?").run(userId);
			db.prepare("UPDATE users SET name = ?, verified_at = ? WHERE id = ?").run(
				name || null,
				Date.now(),
				userId,
			);
			createWorkspace(db, userId);
		}

		db.prepare("INSERT INTO identities (provider, subject, user_id) VALUES ('vercel', ?, ?)").run(
			sub,
			userId,
		);
		return startSession(db, userId, previousToken);
	});
}

function startSession(db: DatabaseSync, userId: string, previousToken: string | null): string {
	const token = randomBytes(32).toString("base64url");
	const now = Date.now();

	if (previousToken !== null) signOut(previousToken);
	db.prepare(
		"INSERT INTO sessions (token_digest, user_id, created_at, last_seen_at, expires_at) VALUES (?, ?, ?, ?, ?)",
	).run(digest(token), userId, now, now, now + SESSION_LIFE);
	return token;
}

export async function signIn(
	email: string,
	password: string,
	previousToken: string | null,
): Promise<string | null> {
	const db = database();
	const user = db.prepare("SELECT id, password_hash FROM users WHERE email = ?").get(email);
	const stored = typeof user?.password_hash === "string" ? user.password_hash : null;
	const matches = await checkPassword(password, stored);
	if (!user || !matches) return null;

	return transaction(db, () => {
		// Keep this check: a password reset may land while the password is being checked.
		const current = db.prepare("SELECT password_hash FROM users WHERE id = ?").get(String(user.id));
		if (current?.password_hash !== stored) return null;

		return startSession(db, String(user.id), previousToken);
	});
}

export const sessionToken = (request: Request): string | null =>
	readCookie(request, SESSION_COOKIE);

export function readCookie(request: Request, cookie: string): string | null {
	for (const part of (request.headers.get("cookie") ?? "").split(";")) {
		const [name, value] = part.trim().split("=");
		if (name === cookie && value) return value;
	}
	return null;
}

export function readSession(token: string): Session | null {
	const db = database();
	const now = Date.now();
	const row = db
		.prepare(
			`SELECT users.email, users.name, workspaces.id AS workspace_id FROM sessions
			JOIN users ON users.id = sessions.user_id
			JOIN workspaces ON workspaces.owner_id = users.id
			WHERE token_digest = ? AND revoked_at IS NULL AND expires_at > ? AND last_seen_at > ?`,
		)
		.get(digest(token), now, now - SESSION_IDLE);
	if (!row) return null;

	db.prepare("UPDATE sessions SET last_seen_at = ? WHERE token_digest = ?").run(now, digest(token));
	return {
		email: String(row.email),
		name: typeof row.name === "string" ? row.name : null,
		workspaceId: String(row.workspace_id),
	};
}

export function setAccountName(email: string, name: string | null): void {
	database().prepare("UPDATE users SET name = ? WHERE email = ?").run(name, email);
}

export function signOut(token: string): void {
	database()
		.prepare("UPDATE sessions SET revoked_at = ? WHERE token_digest = ?")
		.run(Date.now(), digest(token));
}

export function requestReset(email: string): Send | null {
	const db = database();
	const user = db
		.prepare("SELECT id FROM users WHERE email = ? AND verified_at IS NOT NULL")
		.get(email);
	if (!user) return null;

	const token = randomBytes(32).toString("base64url");
	transaction(db, () => {
		db.prepare("DELETE FROM password_resets WHERE user_id = ?").run(String(user.id));
		db.prepare(
			"INSERT INTO password_resets (token_digest, user_id, expires_at) VALUES (?, ?, ?)",
		).run(digest(token), String(user.id), Date.now() + RESET_LIFE);
	});

	const link = new URL("/reset-password/new", accountConfig().BOT_APP_URL);
	link.hash = `token=${token}`;
	return () =>
		sendEmail({
			to: email,
			subject: "Reset your Chibu password",
			text: `Choose a new password here: ${link}\nThe link works once and expires in 30 minutes.`,
		});
}

export async function resetPassword(token: string, password: string): Promise<boolean> {
	const passwordHash = await hashPassword(password);
	const db = database();
	const now = Date.now();

	return transaction(db, () => {
		const reset = db
			.prepare(
				`SELECT user_id FROM password_resets
				WHERE token_digest = ? AND consumed_at IS NULL AND expires_at > ?`,
			)
			.get(digest(token), now);
		if (!reset) return false;

		db.prepare("UPDATE password_resets SET consumed_at = ? WHERE token_digest = ?").run(
			now,
			digest(token),
		);
		db.prepare("UPDATE users SET password_hash = ? WHERE id = ?").run(
			passwordHash,
			String(reset.user_id),
		);
		db.prepare("UPDATE sessions SET revoked_at = ? WHERE user_id = ?").run(
			now,
			String(reset.user_id),
		);
		return true;
	});
}
