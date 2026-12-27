import { sessionIsLost, type SessionReadable } from "./past-session";
import { listRoomStates, noteLost } from "./roomstate";
import { worldIsLocal } from "./world";

type Attach = (sessionId: string) => SessionReadable;

async function check(workspaceId: string, attachSession: Attach): Promise<void> {
	try {
		for (const { room, sessionId, active, pending } of await listRoomStates(workspaceId)) {
			if (sessionId == null || (!active && pending.length === 0)) continue;
			if (await sessionIsLost(attachSession(sessionId)))
				await noteLost(workspaceId, room, sessionId);
		}
	} catch (error) {
		console.error("[bot] could not check for work a restart cut off:", error);
	}
}

const checks = new Map<string, Promise<void>>();

/**
 * Under `eve dev` a restart takes the sessions with it, so a room that was busy
 * or waiting on a person would stay so for good. Sessions are lost only with the
 * process, so one check after a start is enough; every caller waits for it.
 */
export async function releaseLostRooms(workspaceId: string, attachSession: Attach): Promise<void> {
	if (!worldIsLocal()) return;
	let checking = checks.get(workspaceId);
	if (checking === undefined) {
		checking = check(workspaceId, attachSession);
		checks.set(workspaceId, checking);
	}
	await checking;
}
