import { afterEach, describe, expect, it, vi } from "vitest";

import { allowSite } from "../src/console/work-sites";

const SETTING = "BOT_BROWSER_WORK_SITES";

function server(value: string | null, refusal?: string) {
	const saved: string[] = [];
	vi.stubGlobal("fetch", async (_path: string, init: RequestInit) => {
		if (init.method !== "PUT") return Response.json({ settings: [{ env: SETTING, value }] });
		if (refusal !== undefined) return Response.json({ error: refusal }, { status: 403 });
		saved.push(JSON.parse(String(init.body)).changes[SETTING]);
		return Response.json({ settings: [] });
	});
	return saved;
}

describe("allowing a site from the approval card", () => {
	afterEach(() => vi.unstubAllGlobals());

	it("adds it to the sites already allowed", async () => {
		const saved = server("linear.app");
		expect(await allowSite("www.notion.so")).toBeNull();
		expect(saved).toEqual(["linear.app,www.notion.so"]);
	});

	it("starts the list when there is none, and does not add a site twice", async () => {
		const first = server(null);
		expect(await allowSite("www.notion.so")).toBeNull();
		expect(first).toEqual(["www.notion.so"]);
		const again = server("www.notion.so");
		expect(await allowSite("www.notion.so")).toBeNull();
		expect(again).toEqual([]);
	});

	it("says why when it could not be saved", async () => {
		server(null, "Settings cannot be changed here.");
		expect(await allowSite("www.notion.so")).toBe("Settings cannot be changed here.");
	});
});
