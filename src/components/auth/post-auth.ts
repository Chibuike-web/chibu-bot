export type AuthReply = { ok: true } | { ok: false; status: number; error: string; field?: string };

export async function postAuth(path: string, body: object): Promise<AuthReply> {
	try {
		const response = await fetch(`/bot/v1/auth/${path}`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify(body),
		});
		const result = await response.json();

		if (!response.ok)
			return { ok: false, status: response.status, error: result.error, field: result.field };

		return { ok: true };
	} catch {
		return { ok: false, status: 0, error: "Chibu did not answer. Try again." };
	}
}
