import { APIError, Sandbox } from "@vercel/sandbox";
import type { z } from "zod";

import { sealWith } from "../seal";
import { accountConfig } from "./config";
import { database } from "./database";
import type { sandboxSchema } from "./schemas";

type Connection = z.infer<typeof sandboxSchema>;

interface Refusal {
	readonly field?: keyof Connection;
	readonly error: string;
}

// Only reads: it proves Vercel accepts all three without creating, or paying for, a computer.
async function checkSandbox({ token, teamId, projectId }: Connection): Promise<Refusal | null> {
	try {
		const signal = AbortSignal.timeout(15_000);
		await Sandbox.list({ token, teamId, projectId, limit: 1, signal });
		return null;
	} catch (error) {
		if (!(error instanceof APIError)) {
			console.error("[accounts] Vercel could not be reached:", error);
			return { error: "We couldn't reach Vercel. Try again in a minute." };
		}

		const { status } = error.response;
		if (error.json?.error?.invalidToken) {
			return {
				field: "token",
				error: "Vercel didn't accept this token. Copy the whole token again, or create a new one.",
			};
		}
		if (status === 401 || status === 403) {
			return {
				field: "token",
				error: "This token can't open that team and project. Check all three.",
			};
		}
		if (status === 404) {
			return { field: "projectId", error: "Vercel couldn't find that project in this team." };
		}

		console.error("[accounts] Vercel refused a sandbox check:", status, error.json);
		return { error: "Vercel couldn't check these. Try again in a minute." };
	}
}

export async function saveSandbox(
	workspaceId: string,
	connection: Connection,
): Promise<Refusal | null> {
	const refusal = await checkSandbox(connection);
	if (refusal) return refusal;

	const secret = await sealWith(
		`sandbox:${workspaceId}`,
		connection.token,
		accountConfig().BOT_ACCOUNT_KEY,
	);

	database()
		.prepare(
			`INSERT INTO connections (workspace_id, service, provider, team_id, project_id, secret, checked_at)
			VALUES (?, 'sandbox', 'vercel', ?, ?, ?, ?)
			ON CONFLICT (workspace_id, service) DO UPDATE SET
				provider = excluded.provider, team_id = excluded.team_id, project_id = excluded.project_id,
				secret = excluded.secret, checked_at = excluded.checked_at`,
		)
		.run(workspaceId, connection.teamId, connection.projectId, secret, Date.now());
	return null;
}
