import { beforeEach, describe, expect, it, vi } from "vitest";

const TABLE_KEY = "computer/bot-computer/screens.json";

const handover = (jobId: string | null, botId = "bot_1") => ({
	reason: "Sign in to Gmail with the team's Google account.",
	url: "https://mail.google.com",
	at: "2026-09-16T17:40:55.249Z",
	room: "bot-bot_1",
	requestId: "aitxt-1",
	jobId,
	botId,
});

/** The jobs whose requests wait on each screen. */
async function waiting() {
	const { readScreens, waitingHandovers } = await import("../agent/lib/computer/screens");
	return (await readScreens()).screens.map((screen) =>
		waitingHandovers(screen).map((entry) => entry.jobId),
	);
}

const screen = (n: number, workspaceId: string, extra: Record<string, unknown> = {}) => ({
	n,
	workspaceId,
	botId: "bot_1",
	allocatedAt: "2026-09-16T17:00:00.000Z",
	lastUsedAt: "2026-09-16T17:00:00.000Z",
	browser: { state: "on", at: "2026-09-16T17:00:00.000Z" },
	control: null,
	posterAt: null,
	...extra,
});

/** A Bot's request for a person to take over its browser, on the team's screen. */
describe("handovers on the team's screen", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.stubEnv("BOT_STORE", "memory");
		vi.stubEnv("BOT_COMPUTER_NAME", undefined);
	});

	it("is cleared when the job that raised it ends, and left alone for any other job", async () => {
		const { writeDoc } = await import("../agent/lib/store/index");
		const { forgetJob } = await import("../agent/lib/computer/screens");
		await writeDoc(TABLE_KEY, {
			computer: "bot-computer",
			screens: [
				screen(1, "default", { handovers: [handover("job_login")] }),
				screen(2, "acme", { handovers: [handover("job_other", "bot_9")] }),
			],
		});

		await forgetJob("default", "job_unrelated");
		expect(await waiting()).toEqual([["job_login"], ["job_other"]]);

		await forgetJob("default", "job_login");
		// Another workspace's screen is not this workspace's business.
		expect(await waiting()).toEqual([[], ["job_other"]]);
	});

	it("belongs to the Bot that asked, by id or, for older records, by job", async () => {
		const { handoverBelongsTo } = await import("../agent/lib/computer/screens");
		expect(handoverBelongsTo(handover("job_1"), "bot_1")).toBe(true);
		expect(handoverBelongsTo(handover("job_1"), "bot_2")).toBe(false);
		const { botId: _dropped, ...older } = handover("job_1");
		expect(handoverBelongsTo(older, "bot_1", ["job_1"])).toBe(true);
		expect(handoverBelongsTo(older, "bot_1", ["job_2"])).toBe(false);
	});

	it("keeps two Bots' requests apart, whichever is answered first", async () => {
		const { writeDoc } = await import("../agent/lib/store/index");
		const { addHandover, endHandovers, isRequestOf } =
			await import("../agent/lib/computer/screens");
		await writeDoc(TABLE_KEY, { computer: "bot-computer", screens: [screen(1, "default")] });
		await addHandover(1, { ...handover("job_mail"), requestId: "ask_mail" });
		await addHandover(1, { ...handover("job_shop", "bot_2"), requestId: "ask_shop" });
		expect(await waiting()).toEqual([["job_mail", "job_shop"]]);

		await endHandovers("default", (entry) => isRequestOf("task_1:ask_mail", entry));
		expect(await waiting()).toEqual([["job_shop"]]);
	});

	it("reads the one request an older record holds, and ends it", async () => {
		const { writeDoc } = await import("../agent/lib/store/index");
		const { addHandover, forgetJob } = await import("../agent/lib/computer/screens");
		await writeDoc(TABLE_KEY, {
			computer: "bot-computer",
			screens: [screen(1, "default", { handover: handover("job_login") })],
		});
		expect(await waiting()).toEqual([["job_login"]]);
		await addHandover(1, { ...handover("job_shop", "bot_2"), requestId: "ask_shop" });
		await forgetJob("default", "job_login");
		expect(await waiting()).toEqual([["job_shop"]]);
	});
});
