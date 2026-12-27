import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { AskCard } from "../src/console/ask-card";
import type { InputRequest } from "../src/console/asks";

const nothing = () => {};

function card(toolName: string, input: Record<string, unknown>): string {
	const request = {
		id: "a",
		kind: "tool-approval",
		prompt: "Approve?",
		action: { toolName, input },
	} as unknown as InputRequest;
	return renderToStaticMarkup(
		createElement(AskCard, {
			request,
			resolution: undefined,
			emailState: undefined,
			answering: false,
			note: "",
			user: "Sam",
			onNote: nothing,
			onAnswer: nothing,
			onOpenComputer: nothing,
		}),
	);
}

describe("the approval card for a connected app", () => {
	it("shows every field of the request, however many there are", () => {
		const html = card("googlecalendar__create_event", {
			summary: "Q1 pricing review",
			start: "2027-01-08T14:00:00",
			end: "2027-01-08T15:00:00",
			timezone: "Africa/Lagos",
			location: "Video call",
			color: "Blue",
			attendees: ["maya@northwind.example", "press@dailyledger.example"],
			sendUpdates: "all",
			reminders: { useDefault: false },
		});
		expect(html).toContain("maya@northwind.example, press@dailyledger.example");
		expect(html).toContain("Send updates");
		expect(html).toContain("Reminders use default");
	});

	it("has no rows when the request has no fields", () => {
		expect(card("googlecalendar__sync", {})).not.toContain("<dl");
	});
});
