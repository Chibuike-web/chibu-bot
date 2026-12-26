import { currentKind, describeKind } from "./hands/kinds";
import { journalOf, renderJournal } from "./journal";
import { DEFAULT_EFFORT, modelLine } from "./models";
import { describeSchedule } from "./schedule";
import type { ActivityEvent, Bot, Job } from "./types";

/**
 * Everything a teammate needs, in one message.
 *
 * A subagent never sees the parent's conversation, so the brief is the whole
 * contract: who the bot is, what it learned last time, what was asked for, and
 * what counts as done. It also carries the run's lease token, which the
 * teammate's start hook reads to prove its session is the run that owns the job
 * (see `bindRun` in `jobs.ts`); the parent cannot know its child's session in advance.
 */
export function renderBrief(
	bot: Bot,
	job: Job,
	run: {
		readonly token: string;
		readonly model?: {
			readonly id: string;
			readonly context?: number | null;
			readonly reasoning?: boolean | null;
		} | null;
		/** The job's lines in the feed, oldest first, when it ran before. Only these say which emails went out and why a run failed. */
		readonly activity?: readonly ActivityEvent[];
	},
): string {
	const lastResult =
		job.result === null
			? null
			: [
					job.result.summary,
					"",
					job.result.deliverable,
					...(job.result.openQuestions.length > 0
						? ["", "Open questions:", ...job.result.openQuestions.map((item) => `- ${item}`)]
						: []),
				].join("\n");
	const journal = journalOf(job);
	const activity = (run.activity ?? []).filter(
		(event) => !journal.some((entry) => event.text.endsWith(entry.text)),
	);
	const sections = [
		`You are ${bot.name}, ${bot.role}.`,
		bot.persona.trim(),
		bot.playbook.length > 0
			? ["## How this team likes things done", ...bot.playbook.map((note) => `- ${note}`)].join(
					"\n",
				)
			: null,
		bot.skills.length > 0 ? `Your skills: ${bot.skills.join(", ")}` : null,
		[
			"## Job",
			`id: ${job.id}`,
			`run token: ${run.token}`,
			`title: ${job.title}`,
			`requested by: ${job.requestedBy}`,
			job.schedule != null
				? `cadence: ${describeSchedule(job.schedule)}`
				: job.everyMinutes === null
					? "cadence: one-off"
					: `cadence: every ${job.everyMinutes} minutes`,
			// Read back by the teammate's model choice (see models.ts); keep the format.
			`effort: ${job.effort ?? DEFAULT_EFFORT}`,
			// The model this run started on, read back the same way, so a change in the console applies from the next run.
			...(run.model ? [modelLine(run.model)] : []),
			job.requiresSignoff
				? "sign-off: a human must approve the deliverable"
				: "sign-off: not required",
			describeKind(currentKind()),
			"",
			job.brief.trim(),
		].join("\n"),
		job.asked
			? [
					"## What the person said",
					job.asked.trim(),
					"",
					"The job and its done list are a rewording of this message. Where the two differ on a length or a limit, follow the person. Do not take on other work the message mentions.",
				].join("\n")
			: null,
		job.feedback
			? [
					"## Sent back for changes",
					job.feedback.trim(),
					"",
					"A person reviewed your last result and wants the changes above. Revise that work rather than starting over:",
					lastResult ?? "(no previous result was recorded)",
				].join("\n")
			: null,
		lastResult !== null && !job.feedback ? `## The last finished result\n${lastResult}` : null,
		job.rewound
			? [
					"## Rewound",
					`${job.rewound.by} took this job back to step ${job.rewound.index} on ${job.rewound.at.slice(0, 16).replace("T", " ")} UTC. The files this job owns are as they were at that step. Carry on from there; the steps after it were undone on purpose, so do not repeat them unless the brief still asks for them.`,
					...(job.rewound.kept && job.rewound.kept.length > 0
						? [
								"",
								"Already done and cannot be undone (do not do these again):",
								...job.rewound.kept.map((line) => `- ${line}`),
							]
						: []),
				].join("\n")
			: null,
		// A run that follows another on the same job continues it rather than starting over.
		journal.length > 0 ? renderJournal(journal, { lastResultAt: job.result?.recordedAt }) : null,
		activity.length > 0
			? [
					"## Also logged for this job (times in UTC)",
					// A routine's list holds earlier cycles too: without the times, an old email reads as this cycle's.
					...activity.map((event) => `- ${event.at.slice(0, 16).replace("T", " ")}: ${event.text}`),
				].join("\n")
			: null,
		job.artifacts.length > 0
			? [
					"## Files already saved with this job",
					...job.artifacts.map((artifact) => `- ${artifact.name} (${artifact.mediaType})`),
				].join("\n")
			: null,
		job.successCriteria.length > 0
			? ["## Done means", ...job.successCriteria.map((item) => `- ${item}`)].join("\n")
			: null,
		[
			"## Working agreement",
			`This session is already the job's run, so start on the work. Call job_brief with jobId "${job.id}" and runToken "${run.token}" only if a tool tells you to.`,
			"If a tool says this run no longer owns the job, stop: another run has it, and nothing more you do will count.",
			"Log each meaningful step with log_progress, sent together with the tool call that comes next, never on its own.",
			"Save anything worth keeping with save_artifact as you go, not only at the end.",
			"If you are blocked on a decision only a human can make, ask_question instead of guessing.",
			"Close the job with finish_job. Do not report success you have not verified.",
		].join("\n"),
	];

	return sections.filter((section): section is string => section !== null).join("\n\n");
}
