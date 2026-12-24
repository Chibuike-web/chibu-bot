import { describe, expect, it } from "vitest";

import { explainGatewayError } from "../agent/lib/gateway-errors";
import { jobFailure } from "../agent/lib/job-failure";
import { headline } from "../src/console/room-store";
import type { ActivityEvent } from "../src/console/types";

const event = (over: Partial<ActivityEvent>): ActivityEvent => ({
	id: "act_1",
	workspaceId: "qa",
	at: "2026-12-23T10:00:00.000Z",
	kind: "job.failed",
	botId: "bot_a",
	jobId: null,
	text: "",
	...over,
});

describe("headline", () => {
	it("says why a job failed in plain words", () => {
		const text =
			'Could not finish "Book the flight": browserType.connectOverCDP: Timeout 30000ms exceeded.';
		expect(headline(event({ jobId: "job_1", text }))).toEqual({
			title: "Book the flight",
			detail: "Couldn't finish it. The browser didn't respond in time.",
		});
		expect(
			headline(event({ jobId: "job_1", text: 'Could not finish "Report": socket hang up' })).detail,
		).toBe("Couldn't finish it. Something went wrong along the way.");
	});

	it("says when a job hit the request limit or a model that can't read images", () => {
		expect(
			jobFailure(
				"Failed after 3 attempts. Last error: GatewayRateLimitError: Rate limit exceeded for deepseek/deepseek-v3.1 on deepinfra: limit of 5 requests per minute reached. Retry after 42s.",
			),
		).toBe("Too many requests right now. Wait a minute.");
		expect(jobFailure("AI Gateway rate-limited the request.")).toBe(
			"Too many requests right now. Wait a minute.",
		);
		const refused = "Model deepseek-ai/DeepSeek-V3.1 does not accept image input";
		const words = "This model can't see the screen. Choose one that can read images.";
		expect(jobFailure(refused)).toBe(words);
		expect(jobFailure(explainGatewayError(refused)?.text ?? "")).toBe(words);
	});

	it("starts the line under a routine with what changed", () => {
		const text = '"Inbox sweep" now runs every 12 hours.';
		expect(headline(event({ kind: "job.assigned", jobId: "job_1", text }))).toEqual({
			title: "Inbox sweep",
			detail: "Now runs every 12 hours.",
		});
	});

	it("words a failed turn and a computer problem as the chat does", () => {
		expect(headline(event({ text: "A turn failed (unknown): socket hang up" })).title).toBe(
			"Something went wrong",
		);
		expect(
			headline(
				event({ kind: "computer.failed", text: "Could not back up the computer: tar exited 2" }),
			),
		).toEqual({
			title: "The team computer has a problem",
			detail: "Its latest files couldn't be backed up.",
		});
	});
});
