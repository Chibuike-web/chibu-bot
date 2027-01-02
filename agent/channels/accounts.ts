import { defineChannel, GET, POST, type RouteHandlerArgs } from "eve/channels";
import type { z } from "zod";

import {
	readSession,
	requestReset,
	RESET_COOKIE,
	CODE_LIFE,
	prepareResend,
	resetPassword,
	type Send,
	SESSION_COOKIE,
	sessionToken,
	SESSION_LIFE,
	signIn,
	signOut,
	signUp,
	SIGN_UP_COOKIE,
	verifyCode,
} from "../lib/accounts/accounts";
import { accountsEnabled } from "../lib/accounts/config";
import { allowed, type Limit } from "../lib/accounts/rate-limit";
import { saveSandbox } from "../lib/accounts/sandbox";
import {
	resendSchema,
	resetRequestSchema,
	resetSchema,
	sandboxSchema,
	signInSchema,
	signUpSchema,
	verifySchema,
} from "../lib/accounts/schemas";

const PATH = "/bot/v1/auth";
const MAX_BODY_BYTES = 4_096;

class Refused extends Error {
	constructor(
		readonly status: number,
		message: string,
		readonly field?: string,
	) {
		super(message);
	}
}

function answer(body: object, status = 200, ...cookies: string[]): Response {
	const headers = new Headers({
		"content-type": "application/json; charset=utf-8",
		"cache-control": "no-store",
		"x-content-type-options": "nosniff",
		"referrer-policy": "no-referrer",
	});
	for (const cookie of cookies) headers.append("set-cookie", cookie);
	return new Response(JSON.stringify(body), { status, headers });
}

const setCookie = (name: string, value: string, maxAge: number): string =>
	`${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;

function crossSite(request: Request): boolean {
	const site = request.headers.get("sec-fetch-site");
	if (site !== null) return site !== "same-origin";

	const origin = request.headers.get("origin");
	if (origin === null) return false;
	const host = request.headers.get("x-forwarded-host") ?? request.headers.get("host");
	return !URL.canParse(origin) || new URL(origin).host !== host;
}

async function readText(request: Request): Promise<string> {
	const chunks: Uint8Array[] = [];
	let size = 0;
	for await (const chunk of request.body ?? []) {
		size += chunk.byteLength;
		if (size > MAX_BODY_BYTES) throw new Refused(413, "That request is too large.");
		chunks.push(chunk);
	}
	return Buffer.concat(chunks).toString("utf8");
}

const checkSignIn = () => new Refused(400, "Check the email and password, then try again.");

function checkField(error: z.ZodError): Refused {
	const issue = error.issues[0];
	return new Refused(400, issue?.message ?? "Check all three.", issue?.path[0]?.toString());
}

async function readBody<T>(
	request: Request,
	schema: z.ZodType<T>,
	refusal: (error: z.ZodError) => Refused = checkSignIn,
): Promise<T> {
	const text = await readText(request);

	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		throw new Refused(400, "That request is not valid JSON.");
	}

	const parsed = schema.safeParse(value);
	if (!parsed.success) throw refusal(parsed.error);
	return parsed.data;
}

function limit(limits: readonly Limit[]): void {
	if (!allowed(limits)) throw new Refused(429, "Too many tries. Wait a while, then try again.");
}

function signUpCookie(challengeId: string, email: string): string {
	const pending = String(new URLSearchParams({ challengeId, email }));
	return setCookie(SIGN_UP_COOKIE, pending, CODE_LIFE / 1000);
}

async function deliver(send: Send): Promise<void> {
	try {
		await send();
	} catch (error) {
		console.error("[accounts] An account email was not sent:", error);
		throw new Refused(503, "We couldn't send the email. Try again in a minute.");
	}
}

async function sendResetEmail(send: Send): Promise<void> {
	try {
		await send();
	} catch (error) {
		console.error("[accounts] A reset email was not sent:", error);
	}
}

// Railway sets x-real-ip. Behind another host, check who sets it before trusting it.
const clientAddress = (request: Request, args: RouteHandlerArgs): string =>
	request.headers.get("x-real-ip") ?? args.requestIp ?? "unknown";

const emailLimits = (email: string, client: string): Limit[] => [
	{ key: `email:${email}`, max: 5, minutes: 60 },
	{ key: `email-from:${client}`, max: 20, minutes: 60 },
	{ key: "email:all", max: 90, minutes: 24 * 60 },
];

type Handler = (request: Request, args: RouteHandlerArgs) => Promise<Response>;

function guarded(handler: Handler): Handler {
	return async (request, args) => {
		if (!accountsEnabled()) return answer({ error: "Not found." }, 404);
		if (request.method !== "GET" && crossSite(request))
			return answer({ error: "Another website can't use this server." }, 403);

		try {
			return await handler(request, args);
		} catch (error) {
			if (error instanceof Refused)
				return answer({ error: error.message, field: error.field }, error.status);
			console.error("[accounts] A request failed:", error);
			return answer({ error: "Something went wrong. Try again." }, 500);
		}
	};
}

export default defineChannel({
	routes: [
		POST(
			`${PATH}/sign-up`,
			guarded(async (request, args) => {
				const { email, password, name } = await readBody(request, signUpSchema);
				limit(emailLimits(email, clientAddress(request, args)));

				const { challengeId, send } = await signUp(email, password, name);
				await deliver(send);
				return answer({ challengeId }, 200, signUpCookie(challengeId, email));
			}),
		),

		POST(
			`${PATH}/resend`,
			guarded(async (request, args) => {
				const { challengeId } = await readBody(request, resendSchema);
				const pending = prepareResend(challengeId);
				if (!pending) throw new Refused(400, "Start sign-up again to request a new code.");

				limit([
					{ key: `resend:${challengeId}`, max: 1, minutes: 1 },
					...emailLimits(pending.email, clientAddress(request, args)),
				]);

				await deliver(pending.send);
				return answer({ ok: true }, 200, signUpCookie(challengeId, pending.email));
			}),
		),

		POST(
			`${PATH}/verify`,
			guarded(async (request, args) => {
				const { challengeId, code } = await readBody(request, verifySchema);
				limit([{ key: `verify:${clientAddress(request, args)}`, max: 30, minutes: 15 }]);

				const token = verifyCode(challengeId, code, sessionToken(request));
				if (token === null)
					throw new Refused(400, "That code didn't work. Use the newest email, or send a new one.");
				return answer(
					{ ok: true },
					200,
					setCookie(SESSION_COOKIE, token, SESSION_LIFE / 1000),
					setCookie(SIGN_UP_COOKIE, "", 0),
				);
			}),
		),

		POST(
			`${PATH}/sign-in`,
			guarded(async (request, args) => {
				const { email, password } = await readBody(request, signInSchema);
				const client = clientAddress(request, args);
				limit([
					{ key: `sign-in:${email}:${client}`, max: 10, minutes: 15 },
					{ key: `sign-in:${client}`, max: 50, minutes: 15 },
				]);

				const token = await signIn(email, password, sessionToken(request));
				if (token === null) throw new Refused(401, "Wrong email or password.");
				return answer({ ok: true }, 200, setCookie(SESSION_COOKIE, token, SESSION_LIFE / 1000));
			}),
		),

		GET(
			`${PATH}/session`,
			guarded(async (request) => {
				const token = sessionToken(request);
				const session = token === null ? null : readSession(token);
				if (session === null) throw new Refused(401, "Sign in to continue.");
				return answer({ email: session.email });
			}),
		),

		POST(
			`${PATH}/sign-out`,
			guarded(async (request) => {
				const token = sessionToken(request);
				if (token !== null) signOut(token);
				return answer({ ok: true }, 200, setCookie(SESSION_COOKIE, "", 0));
			}),
		),

		POST(
			`${PATH}/sandbox`,
			guarded(async (request) => {
				const token = sessionToken(request);
				const session = token === null ? null : readSession(token);
				if (session === null) throw new Refused(401, "Sign in to continue.");

				const connection = await readBody(request, sandboxSchema, checkField);
				limit([{ key: `sandbox:${session.workspaceId}`, max: 10, minutes: 15 }]);

				const refused = await saveSandbox(session.workspaceId, connection);
				if (refused) throw new Refused(400, refused.error, refused.field);
				return answer({ ok: true });
			}),
		),

		POST(
			`${PATH}/reset-request`,
			guarded(async (request, args) => {
				const { email } = await readBody(request, resetRequestSchema);
				limit(emailLimits(email, clientAddress(request, args)));

				const send = requestReset(email);
				// A provider error or slower response must not reveal which addresses have accounts.
				if (send) args.waitUntil(sendResetEmail(send));
				return answer({ ok: true }, 200, setCookie(RESET_COOKIE, email, 30 * 60));
			}),
		),

		POST(
			`${PATH}/reset`,
			guarded(async (request, args) => {
				const { token, password } = await readBody(request, resetSchema);
				limit([{ key: `reset:${clientAddress(request, args)}`, max: 10, minutes: 15 }]);

				if (!(await resetPassword(token, password)))
					throw new Refused(400, "That reset link is wrong or has expired.");
				return answer({ ok: true });
			}),
		),
	],
});
