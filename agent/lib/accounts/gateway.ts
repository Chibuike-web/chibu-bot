import { createGateway } from "ai";

import { CREDITS_URL } from "../gateway-account";
import { accountWorkspace } from "./config";
import { saveConnection } from "./connections";
import { savedSecret } from "./directory";

export type AccountGateway = ReturnType<typeof createGateway>;

/** The key a workspace's model calls are paid with: an account's own, or the server's for the local workspace. */
export async function gatewayKey(workspaceId: string): Promise<string | null> {
	if (accountWorkspace(workspaceId)) return savedSecret(workspaceId, "gateway");
	return process.env.AI_GATEWAY_API_KEY?.trim() || null;
}

/**
 * An account's own gateway, or null for the local workspace, which uses the server's.
 * An account without a key must fail here: a plain model id would be billed to the server's key.
 */
export async function accountGateway(workspaceId: string): Promise<AccountGateway | null> {
	if (!accountWorkspace(workspaceId)) return null;

	const apiKey = await gatewayKey(workspaceId);
	if (apiKey === null) throw new Error("Connect your AI gateway to continue.");
	return createGateway({ apiKey });
}

export async function saveGateway(
	workspaceId: string,
	key: string,
): Promise<{ readonly field?: "key"; readonly error: string } | null> {
	try {
		const response = await fetch(CREDITS_URL, {
			headers: { authorization: `Bearer ${key}` },
			signal: AbortSignal.timeout(15_000),
		});

		if (response.status === 401 || response.status === 403) {
			return {
				field: "key",
				error: "Vercel didn't accept this key. Copy the whole key again, or create a new one.",
			};
		}
		if (!response.ok) {
			console.error("[accounts] Vercel refused a gateway check:", response.status);
			return { error: "Vercel couldn't check this key. Try again in a minute." };
		}
	} catch (error) {
		console.error("[accounts] AI Gateway could not be reached:", error);
		return { error: "We couldn't reach Vercel. Try again in a minute." };
	}

	await saveConnection(workspaceId, "gateway", { secret: key });
	return null;
}
