import { emptySessionView, foldEvents } from "eve/events";
import { beforeEach, describe, expect, it, vi } from "vitest";

const WS = "default";

async function settle(message: string, source: Record<string, string> = { channel: "ops" }) {
	const at = (line: number) => ({
		meta: { position: { line, index: 0 }, at: "2026-12-24T10:00:00.000Z" },
	});
	const scope = { turnId: "t1" };
	const view = foldEvents(emptySessionView(), [
		{ type: "session.started", data: { runtime: {} }, ...at(0) },
		{ type: "delivery.admitted", data: { deliveryId: "d1", source }, ...at(1) },
		{ type: "turn.started", data: { turnId: "t1", cause: {}, follows: null }, scope, ...at(2) },
		{
			type: "delivery.consumed",
			data: { deliveryId: "d1", turnId: "t1", parts: [{ kind: "text", text: message }] },
			scope,
			...at(3),
		},
	] as never);
	const { default: hook } = await import("../agent/hooks/due-jobs");
	const continued: string[] = [];
	await hook.events["turn.settled"]!(
		{ data: { turnId: "t1", outcome: "completed" } } as never,
		{
			view,
			session: {
				id: "s1",
				auth: { current: { attributes: { workspaceId: WS } }, initiator: null },
			},
			continue: (text: string) => continued.push(text),
		} as never,
	);
	return continued;
}

describe("a Bot woken for a due job", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.unstubAllEnvs();
		vi.stubEnv("BOT_STORE", "memory");
	});

	async function dueJob(status: "dispatched" | "running") {
		const jobs = await import("../agent/lib/jobs");
		const { dueMessage } = await import("../agent/lib/dispatch");
		const job = await jobs.assignJob({
			workspaceId: WS,
			botId: "bot_1",
			requestedBy: "op",
			title: "Notes on fruit",
			brief: "Write them.",
		});
		await jobs.claimJob(WS, job.id, {
			token: "lease_A",
			forMs: 60_000,
			status,
			kind: status === "running" ? "run" : "dispatch",
		});
		return dueMessage(job);
	}

	it("is asked again when its turn ends without starting the job", async () => {
		const message = await dueJob("dispatched");
		expect(await settle(message)).toEqual([message]);
	});

	it("is not asked again once the job started", async () => {
		expect(await settle(await dueJob("running"))).toEqual([]);
	});

	it("is asked again only once", async () => {
		const message = await dueJob("dispatched");
		expect(await settle(message, { channel: "ops", hook: "due-jobs" })).toEqual([]);
	});

	it("is left alone when the turn was about something else", async () => {
		await dueJob("dispatched");
		expect(await settle("How is it going?")).toEqual([]);
	});
});
