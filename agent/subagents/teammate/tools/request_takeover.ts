import { defineTool } from "eve/tools";
import { always } from "eve/tools/approval";
import { z } from "zod";

import { checkpointComputer } from "../../../lib/computer-backup";
import { toolHands } from "../../../lib/hands";
import {
	endHandovers,
	isRequestOf,
	liveControl,
	sessionBinding,
	setControl,
	teamScreen,
	waitingHandovers,
} from "../../../lib/computer/screens";
import { guardSideEffect } from "../../../lib/run-guard";
import { operator } from "../../../lib/session";
import { browser } from "../lib/browser";
import { forgetPage, journal } from "../lib/journal";
import { forgetLook } from "../lib/page";

/**
 * Hands the Bot's live browser to a person for the one step only a person can
 * do. The request waits as an approval in the Bot's thread and on its screen;
 * the operator opens the computer, takes control, does the step, and returns
 * control, which approves it. Passwords go straight into the page and never
 * through chat or tool input.
 */
export default defineTool({
	description:
		"Ask a person to take over your browser for a step only they can do: signing in, a password or 2FA code, a CAPTCHA, a device or passkey prompt, or a payment page. Open the page first, so they land on it. They work in your live browser directly, so secrets never pass through chat. Never ask for passwords or codes in a message instead. When they return control, read the page again before you continue.",
	inputSchema: z.object({
		reason: z
			.string()
			.min(8)
			.max(300)
			.describe(
				'What they need to do, in one sentence. For example: "Sign in to Gmail with the team\'s Google account."',
			),
		url: z.string().max(500).optional().describe("The page this is about, if it helps."),
	}),
	approval: always(),
	label: { start: ({ reason }) => `Asking you to take over: ${reason}` },
	async execute({ reason }, ctx) {
		const who = operator(ctx);
		const binding = await sessionBinding(who.workspaceId, ctx.session.id);
		if (binding === null) {
			return {
				handedBack: false as const,
				note:
					ctx.session.parent === undefined
						? "Open the page with browse first, then ask."
						: "Call job_brief first: it sets up your screen.",
			};
		}
		const screen = await teamScreen(who.workspaceId);
		const n = screen?.n ?? binding.n;
		await journal(ctx, {
			kind: "asked",
			text: `Asked a person to take over: ${reason.slice(0, 200)}`,
			data: { reason: reason.slice(0, 400) },
		});
		const control = screen === null ? null : liveControl(screen);
		const helpingAnother =
			control !== null &&
			waitingHandovers(screen).some(
				(handover) =>
					handover.sessionId !== ctx.session.id && isRequestOf(control.requestId, handover),
			);
		// Returning control releases it; a lock left behind must not stall the Bot.
		if (control !== null && !helpingAnother) await setControl(n, null);
		await endHandovers(who.workspaceId, (handover) => handover.sessionId === ctx.session.id);
		// Never await this or the backup below: they can take a minute, and the Bot would look
		// as if it never noticed it has its browser back.
		const signInsSaved = toolHands(ctx)
			.then((hands) => hands.identity.sync(n))
			.catch(() => undefined);
		// Checked after the approval, not before: the job may have been cancelled
		// while the person had control. The handover is released and what they
		// signed in to is kept either way; only the bot's carrying on is refused.
		const run = await guardSideEffect(ctx);
		if (!run.ok) return { handedBack: true as const, reason, page: null, note: run.message };
		// A job backs the computer up as it goes; a chat only here, so the sign-in is not lost with it.
		if (run.job === null)
			void signInsSaved.then(() => checkpointComputer(ctx)).catch(() => undefined);
		await journal(ctx, {
			kind: "handover",
			text: "A person handed the browser back.",
		});
		// A person may have gone anywhere in the browser while they had control.
		forgetLook(ctx);
		forgetPage(ctx);
		if (helpingAnother)
			return {
				handedBack: true as const,
				reason,
				page: null,
				note: "Your step is answered, but a person is using the browser for another Bot's request now. Do what does not need the browser, then read the page and confirm the step succeeded.",
			};
		const page = await browser(ctx, ["snapshot", "-i"]);
		return {
			handedBack: true as const,
			reason,
			page: page.ok ? page.output : null,
			note: "Your browser is back. The page may have changed while they worked: read it, confirm the step actually succeeded, and carry on. If it did not, ask again with a clearer reason.",
		};
	},
});
