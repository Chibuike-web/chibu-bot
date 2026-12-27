import { describe, expect, it } from "vitest";

import { buildTimeline, failureNotice, systemNotice } from "../src/console/room-store";
import type { ActivityEvent, Member } from "../src/console/types";

/** Each thread shows its own work: a hand-off reads as a conversation, and other threads' jobs stay out. */

const member = (over: Partial<Member>): Member =>
	({
		id: "hq",
		kind: "hq",
		room: "desk",
		name: "HQ",
		clearedAt: null,
		jobs: [],
		...over,
	}) as unknown as Member;
const hq = member({});
const wiki = member({ id: "bot_w", kind: "bot", room: "bot-bot_w", name: "Wiki" });
const event = (over: Partial<ActivityEvent>): ActivityEvent =>
	({
		id: `act_${Math.random()}`,
		workspaceId: "qa",
		at: "2026-10-14T10:00:00.000Z",
		botId: "bot_w",
		jobId: "job_1",
		data: {},
		...over,
	}) as ActivityEvent;

const asked = event({
	kind: "job.assigned",
	text: 'Wiki was assigned "Paris population".',
	data: { room: "desk", title: "Paris population" },
});
const step = event({
	kind: "job.progress",
	at: "2026-10-14T10:00:30.000Z",
	text: "Opened the page",
});
const done = event({
	kind: "job.done",
	at: "2026-10-14T10:01:00.000Z",
	text: 'Finished "Paris population" · $0.05: About 2.1 million.',
	data: { room: "desk", title: "Paris population", summary: "About 2.1 million." },
});

describe("buildTimeline", () => {
	it("shows a Bot's work asked elsewhere as who asked, then its answer, without the steps", () => {
		const items = buildTimeline(wiki, [], [asked, step, done], [hq, wiki]);
		expect(items.map((item) => item.kind)).toEqual(["peer", "bot"]);
		expect(items[0]).toMatchObject({ kind: "peer", from: "HQ", text: "Paris population" });
		expect(items[1]).toMatchObject({ kind: "bot", text: "About 2.1 million.", fromJob: true });
	});

	it("shows the job's result itself in the Bot's thread when the job kept one", () => {
		const withResult = {
			...done,
			data: { ...done.data, deliverable: "Rome: **2.75 million** (2025)." },
		};
		expect(buildTimeline(wiki, [], [asked, withResult], [hq, wiki])[1]).toMatchObject({
			kind: "bot",
			text: "Rome: **2.75 million** (2025).",
		});
	});

	it("keeps the steps for work asked in the Bot's own thread", () => {
		const here = (e: ActivityEvent) => ({ ...e, data: { ...e.data, room: "bot-bot_w" } });
		const items = buildTimeline(wiki, [], [here(asked), step, here(done)], [hq, wiki]);
		expect(items.map((item) => item.kind)).toEqual(["steps"]);
	});

	describe("a job in the Bot's own thread", () => {
		const data = { room: "bot-bot_w", title: "Paris population" };
		const at = (minute: number) => `2026-10-14T10:0${minute}:00.000Z`;
		const said = { kind: "you" as const, key: "m1", at: at(2), text: "hi" };
		const failed = event({ kind: "job.failed", at: at(1), text: "boom", data });
		const again = event({ kind: "job.assigned", at: at(3), text: "again", data });
		const finished = event({ kind: "job.done", at: at(4), text: "done", data });
		const kindsOf = (item: unknown) =>
			(item as { events: ActivityEvent[] }).events.map((entry) => entry.kind);

		it("stays one row through a message, a failure and a retry", () => {
			const items = buildTimeline(wiki, [said], [failed, again, finished], [hq, wiki]);
			expect(items.map((item) => item.kind)).toEqual(["steps", "you"]);
			expect(kindsOf(items[0])).toEqual(["job.failed", "job.assigned", "job.done"]);
		});

		it("says how it stands in its row, not in a line beside it", () => {
			const taken = {
				kind: "notice" as const,
				key: "n",
				at: at(3),
				icon: "folder" as const,
				label: "Took it on",
				jobId: "job_1",
			};
			const kinds = (activity: ActivityEvent[]) =>
				buildTimeline(wiki, [taken], activity, [hq, wiki]).map((item) => item.kind);
			expect(kinds([again])).toEqual(["steps"]);
			expect(kinds([])).toEqual(["notice"]);
		});

		it("gets a new row when it runs again after it finished", () => {
			const next = event({ kind: "job.started", at: at(5), text: "started", data });
			const items = buildTimeline(wiki, [], [again, finished, next], [hq, wiki]);
			expect(items.map(kindsOf)).toEqual([["job.assigned", "job.done"], ["job.started"]]);
		});
	});

	it("leaves out the app's reminder in the Bot's thread, and keeps HQ's lines", () => {
		const line = (text: string) => ({
			kind: "notice" as const,
			key: "n",
			at: "2026-10-14T10:01:30.000Z",
			...systemNotice(text)!,
		});
		const due = line('Job job_1 is due: "Paris population". Run it now with run_job.');
		const back = line('Background task run_job-1 is completed. {"jobId":"job_1"}');
		const here = { ...asked, data: { ...asked.data, room: "bot-bot_w" } };
		const kinds = (member: Member, notice: typeof due, activity: ActivityEvent[]) =>
			buildTimeline(member, [notice], activity, [hq, wiki]).map((item) => item.kind);
		expect(kinds(wiki, due, [here])).toEqual(["steps"]);
		expect(kinds(hq, back, [done])).toEqual(["notice"]);
	});

	it("does not start a row for something remembered after the job finished", () => {
		const here = { room: "bot-bot_w", title: "Paris population" };
		const saved = event({
			kind: "memory.saved",
			at: "2026-10-14T10:02:00.000Z",
			text: "Remembered: Paris is big",
		});
		const items = buildTimeline(wiki, [], [{ ...done, data: here }, saved], [hq, wiki]);
		expect(items).toHaveLength(1);
	});

	it("keeps another thread's job out of HQ's desk", () => {
		const elsewhere = { ...done, data: { ...done.data, room: "bot-bot_x" } };
		expect(buildTimeline(hq, [], [elsewhere], [hq, wiki])).toEqual([]);
	});

	it("shows a desk job's close on the desk only when HQ never relayed it", () => {
		expect(buildTimeline(hq, [], [done], [hq, wiki]).map((item) => item.kind)).toEqual(["job"]);
		const relay = {
			kind: "notice" as const,
			key: "n",
			at: "2026-10-14T10:20:00.000Z",
			icon: "check" as const,
			label: "Work came back",
			jobId: "job_1",
		};
		expect(
			buildTimeline(hq, [relay], [done], [hq, wiki]).filter((item) => item.kind === "job"),
		).toEqual([]);
	});

	it("keeps a failed job on the desk after the next message, and knows when it was retried", () => {
		const failed = event({
			kind: "job.failed",
			at: "2026-10-14T10:01:00.000Z",
			text: 'Could not finish "Paris population": boom',
			data: { room: "desk", title: "Paris population", error: "boom" },
		});
		const later = {
			kind: "you" as const,
			key: "m1",
			at: "2026-10-14T10:02:00.000Z",
			text: "hi",
		};
		const card = { kind: "job", title: "Paris population", failed: true, text: "boom" };
		expect(buildTimeline(hq, [later], [failed], [hq, wiki])[0]).toMatchObject({
			...card,
			retried: false,
		});
		const again = event({ kind: "job.assigned", at: "2026-10-14T10:03:00.000Z", text: "again" });
		expect(buildTimeline(hq, [later], [failed, again], [hq, wiki])[0]).toMatchObject({
			...card,
			retried: true,
		});
	});

	it("says who joined, left or took the browser, each in one short line", () => {
		const news = [
			event({ kind: "bot.hired", jobId: null, text: "Wiki joined the team as Researcher: facts." }),
			event({
				kind: "bot.retired",
				jobId: null,
				at: "2026-10-14T10:05:00.000Z",
				text: "Wiki was retired. 2 open job(s) cancelled.",
			}),
			event({
				kind: "computer.takeover",
				jobId: null,
				botId: null,
				at: "2026-10-14T10:06:00.000Z",
				text: "Ann took control of the team's browser.",
			}),
			event({
				kind: "computer.handback",
				jobId: null,
				botId: null,
				at: "2026-10-14T10:07:00.000Z",
				text: "Ann handed the team's browser back.",
			}),
		];
		expect(
			buildTimeline(hq, [], news, [hq, wiki]).map((item) => "label" in item && item.label),
		).toEqual([
			"Wiki joined the team",
			"Wiki was retired",
			"Ann took control of the team's browser",
		]);
	});
});

describe("a failed turn", () => {
	it("shows once in its own thread: from the stream, not again from the feed", () => {
		const failed = event({
			kind: "job.failed",
			botId: "hq",
			jobId: null,
			text: "A turn failed (MODEL_CALL_FAILED): No ZDR providers",
			data: { room: "desk", turn: true },
		});
		expect(buildTimeline(hq, [], [failed], [hq])).toEqual([]);
		const unmarked = { ...failed, data: { room: "desk" } };
		expect(buildTimeline(hq, [], [unmarked], [hq])).toEqual([]);
	});

	it("stays out of HQ's desk when it was another thread's reply", () => {
		const failed = event({
			kind: "job.failed",
			jobId: null,
			text: "A turn failed (MODEL_CALL_FAILED): Gateway request failed",
			data: { room: "bot-bot_w", turn: true },
		});
		expect(buildTimeline(hq, [], [failed], [hq, wiki])).toEqual([]);
	});

	it("clears once a new message is sent, while an error after it stays", () => {
		const said = (key: string, at: string) => ({ kind: "you" as const, key, at, text: "hi" });
		const failed = (key: string, at: string) => ({
			kind: "notice" as const,
			key,
			at,
			icon: "alert" as const,
			...failureNotice("403 Free tier users do not have access to this model"),
		});
		const items = [
			said("m1", "2026-10-14T10:00:00.000Z"),
			failed("e1", "2026-10-14T10:00:05.000Z"),
			said("m2", "2026-10-14T10:01:00.000Z"),
			failed("e2", "2026-10-14T10:01:05.000Z"),
		];
		expect(buildTimeline(hq, items, [], [hq]).map((item) => item.key)).toEqual(["m1", "m2", "e2"]);
	});
});

describe("failureNotice", () => {
	it("says the settings didn't load, and lets the message be sent again", () => {
		expect(
			failureNotice("The saved settings could not be read. Try again in a minute."),
		).toMatchObject({ label: "Your settings didn't load", action: "try-later" });
	});

	it("names AI Gateway's refusals plainly and never shows a raw error", () => {
		expect(failureNotice('402 {"type":"quota_for_entity_exceeded"}').label).toBe(
			"AI budget used up",
		);
		expect(
			failureNotice(
				"No provider for nvidia/nemotron-3.5-lightning-free supports the requested inference region.",
			).detail,
		).toContain("nvidia/nemotron-3.5-lightning-free");
		expect(
			failureNotice("This model does not support image or file input. Remove it and retry.").label,
		).toBe("This model can't see the screen");
		expect(
			failureNotice("GatewayTimeoutError: Gateway request timed out: Cannot connect to API"),
		).toMatchObject({ label: "Connection problem", action: "try-again" });
		expect(
			failureNotice(
				"Failed after 3 attempts. Last error: GatewayRateLimitError: Rate limit exceeded for deepseek/deepseek-v3.1 on deepinfra: limit of 5 requests per minute reached. Retry after 54s.",
			),
		).toMatchObject({
			label: "Too many requests right now",
			detail: "Wait a minute, then try again.",
			action: "try-later",
		});
		expect(
			failureNotice("Model deepseek-ai/DeepSeek-V3.1 does not accept image input"),
		).toMatchObject({ label: "This model can't see the screen", action: "open-models" });
		expect(failureNotice("socket hang up")).toMatchObject({
			label: "Something went wrong",
			detail: "Send your message again.",
		});
	});
});
