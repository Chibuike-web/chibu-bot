/**
 * Sign-in as its own server, for a console and agent hosted where no disk lasts (Vercel).
 * It serves the agent's own account routes, and only to callers holding BOT_ACCOUNTS_SECRET.
 */
import { createHash, timingSafeEqual } from "node:crypto";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { Readable } from "node:stream";

import type { RouteHandlerArgs } from "eve/channels";

import accounts from "../agent/channels/accounts";
import { readSession, setAccountName } from "../agent/lib/accounts/accounts";
import { accountConfig } from "../agent/lib/accounts/config";
import { connectionSecret, setupStep } from "../agent/lib/accounts/connections";
import { database } from "../agent/lib/accounts/database";
import { accountsListenSchema, type Question, questionSchema } from "../agent/lib/accounts/schemas";
import { vercelApp } from "../agent/lib/accounts/vercel";

const { PORT, BOT_ACCOUNTS_SECRET } = accountsListenSchema.parse(process.env);

// Fail at the start, not at the first sign-in, when a setting or the disk is missing.
accountConfig();
database();

const digest = (value: string) => createHash("sha256").update(value).digest();

function trusted(request: Request): boolean {
	const sent = request.headers.get("authorization") ?? "";
	return timingSafeEqual(digest(sent), digest(`Bearer ${BOT_ACCOUNTS_SECRET}`));
}

async function reply(question: Question) {
	switch (question.ask) {
		case "session":
			return readSession(question.token);
		case "step":
			return setupStep(question.workspaceId);
		case "secret":
			return connectionSecret(question.workspaceId, question.service);
		case "rename":
			setAccountName(question.email, question.name);
			return true;
		case "vercel":
			return vercelApp() !== null;
	}
}

async function answerQuestion(request: Request): Promise<Response> {
	const question = questionSchema.safeParse(await request.json());
	if (!question.success) return new Response("Unknown question.", { status: 400 });

	return Response.json(await reply(question.data));
}

async function handle(request: Request): Promise<Response> {
	const { pathname } = new URL(request.url);
	if (pathname === "/health") return new Response("ok");
	if (!trusted(request)) return new Response("Not found.", { status: 404 });
	if (pathname === "/ask" && request.method === "POST") return answerQuestion(request);

	const route = accounts.routes.find(
		(entry) => entry.method === request.method && entry.path === pathname,
	);
	if (!route || !("handler" in route)) return new Response("Not found.", { status: 404 });

	// The host's own x-real-ip is the console's address; the console sends the visitor's.
	request.headers.set("x-real-ip", request.headers.get("x-chibu-client") ?? "unknown");
	const args = {
		requestIp: null,
		waitUntil: (work: Promise<unknown>) => void work.catch(console.error),
	};
	return (await route.handler(request, args as unknown as RouteHandlerArgs)) as Response;
}

function toRequest(incoming: IncomingMessage): Request {
	const headers = new Headers();
	for (const [name, value] of Object.entries(incoming.headers)) {
		if (value !== undefined) headers.set(name, String(value));
	}

	const hasBody = incoming.method !== "GET" && incoming.method !== "HEAD";
	return new Request(new URL(incoming.url ?? "/", "http://accounts"), {
		method: incoming.method,
		headers,
		body: hasBody ? (Readable.toWeb(incoming) as ReadableStream) : undefined,
		duplex: "half",
	} as RequestInit);
}

async function respond(incoming: IncomingMessage, outgoing: ServerResponse): Promise<void> {
	try {
		const response = await handle(toRequest(incoming));
		const body = Buffer.from(await response.arrayBuffer());

		outgoing.statusCode = response.status;
		outgoing.setHeaders(response.headers);
		outgoing.end(body);
	} catch (error) {
		console.error("[accounts] A request failed:", error);
		outgoing.writeHead(500).end();
	}
}

const server = createServer((incoming, outgoing) => void respond(incoming, outgoing));
server.listen(PORT, () => console.log(`[accounts] Listening on ${PORT}.`));

process.on("SIGTERM", () => server.close());
