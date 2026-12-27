import { call } from "eve/events";
import { defineHook } from "eve/hooks";
import type { HookContext } from "eve/hooks";

import { operator } from "../lib/session";
import { recordEvent } from "../lib/thread-record";
import { worldIsLocal } from "../lib/world";

/**
 * Keeps a thread's own copy of what its chat shows (see `lib/thread-record.ts`).
 * Where eve keeps the sessions itself, only what was said is needed, for the
 * thread's next session.
 */

/** Room for every result the chat reads; a page or a picture a tool returned is not one. */
const MAX_RESULT_CHARS = 50_000;

async function keep(type: string, data: unknown, ctx: HookContext): Promise<void> {
	// A teammate at work reports through its parent's thread.
	if (ctx.session.parent !== undefined) return;
	try {
		const { workspaceId, room } = operator(ctx);
		await recordEvent(workspaceId, room, ctx.session.id, {
			type,
			data,
			meta: { position: ctx.position, at: ctx.now.toISOString() },
		});
	} catch (error) {
		// A throwing hook fails the turn, and the reply matters more than its copy.
		console.error("[bot] a chat event was not saved:", error);
	}
}

async function keepWork(event: { type: string; data: unknown }, ctx: HookContext): Promise<void> {
	if (worldIsLocal()) await keep(event.type, event.data, ctx);
}

export default defineHook({
	events: {
		"delivery.consumed": (event, ctx) => keep(event.type, event.data, ctx),
		async "content.completed"(event, ctx) {
			if (event.data.kind === "text") await keep(event.type, event.data, ctx);
		},
		"turn.started": keepWork,
		"turn.paused": keepWork,
		"turn.settled": keepWork,
		"interaction.opened": keepWork,
		"interaction.settled": keepWork,
		"call.requested": keepWork,
		async "call.progress"(event, ctx) {
			// Hiring is the only call the chat draws while it runs.
			const name = call(ctx.view, event.data.callId)?.name;
			if (name?.split("__").pop() === "hire_bot") await keepWork(event, ctx);
		},
		async "call.settled"(event, ctx) {
			const tooLong = JSON.stringify(event.data).length > MAX_RESULT_CHARS;
			const data = tooLong ? { ...event.data, output: null } : event.data;
			await keepWork({ type: event.type, data }, ctx);
		},
	},
});
