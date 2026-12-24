import { describe, expect, it } from "vitest";

import { offerText, saysYes } from "../agent/lib/offer";

describe("saysYes", () => {
	it.each(["yes", "Yes, hire them", "ok", "go ahead", "Hire Wren!", "yes please", "sure, do it"])(
		"takes %j as a yes",
		(reply) => {
			expect(saysYes(reply, ["Wren"])).toBe(true);
		},
	);

	it.each([
		"",
		"no",
		"not now",
		"never mind",
		"yes but check twice a day",
		"don't hire them",
		"do not hire them",
		"hire them?",
		"thanks",
		"hire Juno",
	])("does not take %j as a yes", (reply) => {
		expect(saysYes(reply, ["Wren"])).toBe(false);
	});

	it("reads one name on a team's card as a change", () => {
		expect(saysYes("hire Wren", ["Wren", "Juno"])).toBe(false);
		expect(saysYes("hire both", ["Wren", "Juno"])).toBe(true);
		expect(saysYes("hire both", ["Wren", "Juno", "Bram"])).toBe(false);
		expect(saysYes("hire her", ["Wren", "Juno"])).toBe(false);
		expect(saysYes("hire her", ["Wren"])).toBe(true);
	});
});

describe("offerText", () => {
	it("says everything the card shows", () => {
		const text = offerText({
			message: "Here's Wren.",
			bots: [
				{
					id: "bot_abc234",
					name: "Wren",
					title: "Inbox triage",
					summary: "Sorts your customer emails.",
					role: "Sorts customer emails",
					persona: "Sorts by urgency and never sends anything alone.",
					details: [{ label: "Checks", value: "Every day at 8:00 AM" }],
					hire: { state: "picked" },
				},
			],
		});
		expect(text).toBe(
			"Here's Wren.\n\nWren, Inbox triage\nSorts your customer emails.\nChecks: Every day at 8:00 AM",
		);
	});
});
