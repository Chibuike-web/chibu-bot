import { describe, expect, it } from "vitest";

import { allowedTools } from "../agent/lib/connectors";

const connector = {
	check: {
		ok: true,
		at: "2026-09-21T12:00:00.000Z",
		tools: ["get_me", "list_issues", "create_issue", "merge_pull_request"],
		error: null,
	},
	policy: {
		get_me: "read",
		list_issues: "read",
		create_issue: "write",
		merge_pull_request: "write",
	} as const,
};

/** Which of a connector's tools the team is offered. */
describe("allowedTools", () => {
	it("offers everything the server listed until the operator switches something off", () => {
		expect(allowedTools(connector)).toEqual(connector.check.tools);
		expect(allowedTools({ ...connector, disabledTools: ["merge_pull_request"] })).toEqual([
			"get_me",
			"list_issues",
			"create_issue",
		]);
	});
});
