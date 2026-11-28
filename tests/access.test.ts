import { beforeEach, describe, expect, it, vi } from "vitest";

const request = (headers: Record<string, string> = {}, url = "http://bot.local/bot/v1/state") =>
	new Request(url, { headers });

describe("authenticate", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.stubEnv("BOT_STORE", "memory");
	});

	it("lets every caller in as the owner of the workspace they name", async () => {
		const { authenticate } = await import("../agent/lib/access");
		expect(await authenticate(request())).toEqual({
			ok: true,
			access: {
				workspaceId: "default",
				user: "operator",
				profile: { name: "operator", avatarUrl: null, source: "none" },
				owner: true,
			},
		});
		expect(
			await authenticate(request({ "x-bot-workspace": "team-b", "x-bot-user": "ann" })),
		).toMatchObject({
			ok: true,
			access: { workspaceId: "team-b", user: "ann", profile: { source: "header" }, owner: true },
		});
		expect(
			await authenticate(request({}, "http://localhost:3000/bot/v1/state?workspace=team%20c")),
		).toEqual({ ok: false, status: 400, error: "invalid workspace" });
	});
});
