import { sealWith, unsealWith } from "../seal";
import { accountConfig } from "./config";
import { database } from "./database";

export type Service = "sandbox" | "gateway";

interface Connection {
	readonly secret: string;
	readonly teamId?: string;
	readonly projectId?: string;
}

export async function saveConnection(
	workspaceId: string,
	service: Service,
	{ secret, teamId, projectId }: Connection,
): Promise<void> {
	const sealed = await sealWith(
		`${service}:${workspaceId}`,
		secret,
		accountConfig().BOT_ACCOUNT_KEY,
	);

	database()
		.prepare(
			`INSERT INTO connections (workspace_id, service, provider, team_id, project_id, secret, checked_at)
			VALUES (?, ?, 'vercel', ?, ?, ?, ?)
			ON CONFLICT (workspace_id, service) DO UPDATE SET
				provider = excluded.provider, team_id = excluded.team_id, project_id = excluded.project_id,
				secret = excluded.secret, checked_at = excluded.checked_at`,
		)
		.run(workspaceId, service, teamId ?? null, projectId ?? null, sealed, Date.now());
}

export async function connectionSecret(
	workspaceId: string,
	service: Service,
): Promise<string | null> {
	const row = database()
		.prepare("SELECT secret FROM connections WHERE workspace_id = ? AND service = ?")
		.get(workspaceId, service);
	if (!row) return null;

	return unsealWith(
		`${service}:${workspaceId}`,
		String(row.secret),
		accountConfig().BOT_ACCOUNT_KEY,
	);
}

/** The page of the first step this workspace has not finished, or null when it is set up. */
export function setupStep(workspaceId: string): string | null {
	const rows = database()
		.prepare("SELECT service FROM connections WHERE workspace_id = ?")
		.all(workspaceId);
	const connected = rows.map((row) => row.service);

	if (!connected.includes("sandbox")) return "/connect/sandbox";
	if (!connected.includes("gateway")) return "/connect/gateway";
	return null;
}
