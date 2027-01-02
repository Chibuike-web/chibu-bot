import type { PublicConnector } from "../../agent/lib/connectors";
import { api } from "./api";

export async function signInAddress(catalog: string, connectorId?: string): Promise<string | null> {
	let id = connectorId;

	if (id === undefined) {
		const response = await api("/bot/v1/connectors", {
			method: "POST",
			body: JSON.stringify({ catalog }),
		});
		if (!response.ok) return null;
		const body = (await response.json()) as { connector: PublicConnector };
		id = body.connector.id;
	}

	const response = await api(`/bot/v1/connectors/${encodeURIComponent(id)}/oauth/start`, {
		method: "POST",
		body: JSON.stringify({ returnTo: window.location.pathname }),
	});
	if (!response.ok) return null;
	const body = (await response.json()) as { url: string };

	return body.url;
}
