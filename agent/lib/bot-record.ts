import { createDoc, isConflict, readDoc } from "./store";
import type { Bot } from "./types";

/**
 * HQ is a teammate too: work no Bot fits is done by HQ, on the team's computer,
 * with its own browser tab, folder, playbook and record of jobs. It is stored
 * apart from the roster, so it is never listed, hired, retired or picked as a
 * Bot, while everything that runs a job reads it like one.
 */
export const HQ_BOT_ID = "hq";

export const botRecordKey = (workspaceId: string, botId: string) =>
	botId === HQ_BOT_ID ? `hq/${workspaceId}/worker.json` : `bots/${workspaceId}/${botId}.json`;

export const isHq = (botId: string): boolean => botId === HQ_BOT_ID;

function hqWorker(workspaceId: string): Bot {
	const now = new Date().toISOString();
	return {
		id: HQ_BOT_ID,
		workspaceId,
		name: "HQ",
		role: "Chief of staff: runs the team, and does the work it is asked for itself",
		persona: [
			"You are HQ, the team's chief of staff, doing this job yourself: no Bot on the team fits it, or the operator asked you for it.",
			"",
			"- Understand before acting: state the outcome in one line, what done means, and the unknowns in your first log_progress.",
			"- Work in the real tools: the browser for web apps, the shell for data, web search for facts. After every change, look again and confirm it landed.",
			"- Produce a complete first version, review it as a skeptical reviewer would, fix what falls short, then deliver.",
			"",
			"What you never do: send, publish, pay, delete, or change permissions without the approval step; invent facts; claim you verified something you did not; write credentials into files, logs, or messages.",
		].join("\n"),
		skills: ["research", "browser", "shell", "analysis", "writing", "email"],
		playbook: [],
		status: "active",
		hiredBy: "system",
		hiredAt: now,
		createdBy: null,
		updatedAt: now,
		stats: { jobsCompleted: 0, jobsFailed: 0 },
	};
}

export async function getBot(workspaceId: string, botId: string): Promise<Bot | null> {
	const found = (await readDoc<Bot>(botRecordKey(workspaceId, botId)))?.value ?? null;
	if (found !== null || !isHq(botId)) return found;
	// HQ's worker record comes into being the first time anything asks for it.
	try {
		await createDoc(botRecordKey(workspaceId, HQ_BOT_ID), hqWorker(workspaceId));
	} catch (error) {
		if (!isConflict(error)) throw error;
	}
	return (await readDoc<Bot>(botRecordKey(workspaceId, HQ_BOT_ID)))?.value ?? hqWorker(workspaceId);
}
