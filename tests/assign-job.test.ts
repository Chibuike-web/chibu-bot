import { beforeEach, describe, expect, it, vi } from "vitest";

/** A job keeps the person's own message, so the Bot can tell it from HQ's rewording. */

const WORKSPACE = "default";

const ctxFor = (principalType: "user" | "runtime") => {
	const auth = {
		principalId: "owner",
		principalType,
		authenticator: "test",
		attributes: { workspaceId: WORKSPACE, room: "desk" },
	};
	return {
		session: { id: "s1", auth: { current: auth, initiator: auth } },
		abortSignal: new AbortController().signal,
	} as never;
};

async function assign(principalType: "user" | "runtime") {
	const { noteAsked } = await import("../agent/lib/roomstate");
	const { getJob } = await import("../agent/lib/jobs");
	const tool = (await import("../agent/tools/assign_job")).default as unknown as {
		execute: (input: unknown, ctx: never) => Promise<{ assigned: boolean; job: { id: string } }>;
	};
	await noteAsked(WORKSPACE, "desk", "Write a 60 word note.", new Date().toISOString());
	const answer = await tool.execute(
		{ title: "Welcome note", brief: "Write exactly 60 words." },
		ctxFor(principalType),
	);
	expect(answer.assigned).toBe(true);
	return getJob(WORKSPACE, answer.job.id);
}

describe("assign_job", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.stubEnv("BOT_STORE", "memory");
		vi.doMock("../agent/lib/routing", async (original) => ({
			...(await original<object>()),
			routeWork: async () => ({
				ok: true,
				bot: { id: "hq", name: "HQ", status: "active" },
				by: "hq",
			}),
		}));
	});

	it("keeps what the person said with the job", async () => {
		expect(await assign("user")).toMatchObject({
			brief: "Write exactly 60 words.",
			asked: "Write a 60 word note.",
		});
	});

	it("keeps no message on work the runtime started", async () => {
		expect(await assign("runtime")).not.toHaveProperty("asked");
	});
});
