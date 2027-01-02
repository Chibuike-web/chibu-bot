import type { z } from "zod";

import { readSession, type Session, setAccountName } from "./accounts";
import { connectionSecret, type Service, setupStep } from "./connections";
import {
	accountsServerSchema,
	answerSchema,
	type Question,
	savedSchema,
	sessionSchema,
	vercelReadySchema,
} from "./schemas";
import { vercelApp } from "./vercel";

/**
 * What the console and the agent ask about accounts. They read this server's own database, or the
 * accounts server at BOT_ACCOUNTS_URL when sign-in is hosted apart from them.
 */
export function accountsServer() {
	if (!process.env.BOT_ACCOUNTS_URL) return null;

	const { BOT_ACCOUNTS_URL, BOT_ACCOUNTS_SECRET } = accountsServerSchema.parse(process.env);
	return { url: BOT_ACCOUNTS_URL, secret: BOT_ACCOUNTS_SECRET };
}

export type AccountsServer = NonNullable<ReturnType<typeof accountsServer>>;

export async function findSession(token: string): Promise<Session | null> {
	const server = accountsServer();
	if (server === null) return readSession(token);

	return ask(server, { ask: "session", token }, sessionSchema);
}

/** The page of the first setup step a workspace has not finished, or null when it is set up. */
export async function nextStep(workspaceId: string): Promise<string | null> {
	const server = accountsServer();
	if (server === null) return setupStep(workspaceId);

	return ask(server, { ask: "step", workspaceId }, answerSchema);
}

export async function savedSecret(workspaceId: string, service: Service): Promise<string | null> {
	const server = accountsServer();
	if (server === null) return connectionSecret(workspaceId, service);

	return ask(server, { ask: "secret", workspaceId, service }, answerSchema);
}

export async function renameAccount(email: string, name: string | null): Promise<void> {
	const server = accountsServer();
	if (server === null) {
		setAccountName(email, name);
		return;
	}

	await ask(server, { ask: "rename", email, name }, savedSchema);
}

export async function vercelSignInReady(): Promise<boolean> {
	const server = accountsServer();
	if (server === null) return vercelApp() !== null;

	return ask(server, { ask: "vercel" }, vercelReadySchema);
}

async function ask<T>(
	{ url, secret }: AccountsServer,
	question: Question,
	schema: z.ZodType<T>,
): Promise<T> {
	const response = await fetch(new URL("/ask", url), {
		method: "POST",
		headers: { authorization: `Bearer ${secret}`, "content-type": "application/json" },
		body: JSON.stringify(question),
		cache: "no-store",
		signal: AbortSignal.timeout(10_000),
	});
	if (!response.ok) throw new Error(`The accounts server answered ${response.status}.`);

	return schema.parse(await response.json());
}
