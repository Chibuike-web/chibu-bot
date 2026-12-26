import type { SessionContext } from "eve/context";

import { sessionBinding } from "./computer/screens";
import { getBot } from "./bot-record";
import { checkRun, describeRunRefusal, type RunCheck } from "./jobs";
import { operator } from "./session";

/** The slice of a tool's context the guard reads: who it works for, which session it is, and which one started it. */
export type RunContext = {
	readonly session: Pick<SessionContext["session"], "id" | "auth" | "parent">;
};

export type JobGuard =
	| (RunCheck & { ok: true; jobId: string })
	| (Exclude<RunCheck, { ok: true }> & { jobId: string | null; message: string });

/** `job: null` when a chat may go ahead: it works no job. */
export type ChatGuard =
	| { readonly ok: true; readonly job: null; readonly jobId: null }
	| {
			readonly ok: false;
			readonly reason: "paused";
			readonly jobId: null;
			readonly message: string;
	  };

export type Guard = JobGuard | ChatGuard;

/** Refuses a side effect in the chat of a Bot that was paused or removed since the turn began. */
export async function guardChat(ctx: RunContext): Promise<ChatGuard> {
	const { workspaceId, botId } = operator(ctx);
	if (botId === null || (await getBot(workspaceId, botId))?.status === "active")
		return { ok: true, job: null, jobId: null };
	return {
		ok: false,
		reason: "paused",
		jobId: null,
		message:
			"This Bot was paused or removed. Stop working and end your turn without further actions.",
	};
}

/**
 * Refuses a side effect when the calling teammate is no longer its job's run.
 *
 * A run that outlived its lease keeps its session and its tools, so without
 * this it could still send the email or submit the form after a fresh run took
 * the job over, and both would. Call it right before anything that changes the
 * world outside the job record and stop on `ok: false`, handing the model
 * `message`. Writes to the job record itself go through `patchJobAsRun`, which
 * checks and writes in one step; this is a read, so it narrows the window
 * rather than closing it.
 *
 * The job is the one `job_brief` bound this session to (see `bindScreen`), so
 * the model need not pass it; a `jobId` given explicitly is checked instead.
 *
 * A chat has no job to lose, so only `guardChat` applies to it. eve sets
 * `session.parent` on every session another one started, which is every Bot at
 * work, so a Bot whose run has not started is still refused.
 *
 * Cancellation and approvals: a cancelled job refuses here (`cancelled`), and
 * that is what invalidates an approval granted before or during the cancel.
 * eve runs `execute` only once a person approves, possibly long after the
 * request, so a tool behind an approval gate must call this inside `execute`,
 * after the approval, never only before asking. `cancelJobRun` also retires
 * the run's session when its caller can (see `lib/cancel.ts`), which drops the
 * pending request outright; this check is what holds when it cannot.
 */
export async function guardSideEffect(ctx: RunContext, jobId: string): Promise<JobGuard>;
export async function guardSideEffect(ctx: RunContext): Promise<Guard>;
export async function guardSideEffect(ctx: RunContext, jobId?: string): Promise<Guard> {
	const { workspaceId } = operator(ctx);
	const target = jobId ?? (await sessionBinding(workspaceId, ctx.session.id))?.jobId ?? null;
	if (target === null) {
		if (ctx.session.parent === undefined) return guardChat(ctx);
		return {
			ok: false,
			reason: "unbound",
			jobId: null,
			message: "Call job_brief with the jobId and runToken from your briefing message first.",
		};
	}
	const check = await checkRun(workspaceId, target, ctx.session.id);
	return check.ok
		? { ...check, jobId: target }
		: { ...check, jobId: target, message: describeRunRefusal(check.reason, target) };
}
