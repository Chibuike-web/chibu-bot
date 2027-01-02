import { experimental_decide as decide } from "ai";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { classify } from "../agent/lib/turn-tools";

vi.mock("ai", async (original) => ({
	...(await original<typeof import("ai")>()),
	experimental_decide: vi.fn(),
}));

const usual = {
	roster: true,
	jobs: true,
	communication: false,
	recipes: false,
	profile: true,
	team: true,
	browser: false,
	email: false,
	files: false,
};
const nothing = {
	roster: { probability: 0.1 },
	jobs: { probability: 0.1 },
	communication: { probability: 0.1 },
	recipes: { probability: 0.1 },
	profile: { probability: 0.1 },
	team: { probability: 0.1 },
	browser: { probability: 0.1 },
	email: { probability: 0.1 },
	files: { probability: 0.1 },
};

describe("choosing HQ's tools for a turn", () => {
	beforeEach(() => {
		vi.stubEnv("BOT_STORE", "memory");
		vi.stubEnv("AI_GATEWAY_API_KEY", "k");
		vi.stubEnv("BOT_JEV", "");
		vi.mocked(decide).mockReset();
		vi.mocked(decide).mockResolvedValue({
			answers: { ...nothing, roster: { probability: 0.5 } },
			usage: { inputTokens: 800, outputTokens: 0 },
		} as never);
	});

	it("turns on the groups Jev finds at least as likely as not", async () => {
		const { groups, usage } = await classify("default", "Who is on my team?", "hello");
		expect(groups).toEqual({
			roster: true,
			jobs: false,
			communication: false,
			recipes: false,
			profile: false,
			team: false,
			browser: false,
			email: false,
			files: false,
		});
		expect(usage?.inputTokens).toBe(800);
	});

	it("looks at the team along with an email or a web page", async () => {
		vi.mocked(decide).mockResolvedValueOnce({
			answers: { ...nothing, email: { probability: 0.9 } },
		} as never);
		const { groups } = await classify("default", "Email Ana the summary", "");
		expect(groups).toMatchObject({ email: true, roster: true, browser: false, jobs: false });
	});

	it("judges a message sent twice on its own", async () => {
		await classify("default", "Who is on my team?", "Who is on my team?");
		expect(vi.mocked(decide).mock.calls[0]?.[0].state).toEqual({
			previous: "",
			latest: "Who is on my team?",
		});
	});

	it("shows the usual tools when Jev fails or has nothing to judge", async () => {
		vi.mocked(decide).mockRejectedValueOnce(new Error("fetch failed"));
		expect(await classify("default", "Who is on my team?", "")).toEqual({ groups: usual });
		expect(await classify("default", " ", "")).toEqual({ groups: usual });
		expect(decide).toHaveBeenCalledTimes(1);
	});

	it("shows the usual tools, without asking, when Jev is off", async () => {
		vi.resetModules();
		vi.stubEnv("BOT_JEV", "off");
		const { experimental_decide } = await import("ai");
		const { classify: classifyWhenOff } = await import("../agent/lib/turn-tools");
		expect(await classifyWhenOff("default", "Who is on my team?", "")).toEqual({ groups: usual });
		expect(experimental_decide).not.toHaveBeenCalled();
	});
});
