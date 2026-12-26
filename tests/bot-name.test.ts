import { describe, expect, it, vi } from "vitest";
import type { z } from "zod";

import { DRAFT_BOT } from "../agent/lib/offer";
import createBot from "../agent/subagents/teammate/tools/create_bot";
import updateBot from "../agent/tools/update_bot";

/** Bots are found by name, so one saved with spaces around it could never be found again. */

vi.mock("../agent/lib/turn-tools", () => ({ turnCapabilities: { get: () => ({ roster: true }) } }));

// eve does not export how it resolves a dynamic tool, so it is read by the symbol `defineDynamic` keeps it under.
const updateTool = (updateBot as unknown as Record<symbol, () => { inputSchema: z.ZodObject }>)[
	Symbol.for("eve.dynamic")
]!();

describe.each([
	["hire_bot", DRAFT_BOT],
	["create_bot", createBot.inputSchema as unknown as z.ZodObject],
	["update_bot", updateTool.inputSchema],
])("a Bot's name in %s", (_, schema) => {
	const name = schema.shape.name as z.ZodType;

	it("is saved without the spaces around it", () => {
		expect(name.parse(" Ava ")).toBe("Ava");
	});

	it("can't be only spaces", () => {
		expect(name.safeParse("   ").success).toBe(false);
	});
});
