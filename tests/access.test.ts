import { beforeEach, describe, expect, it, vi } from "vitest";

const request = (headers: Record<string, string> = {}, url = "http://bot.local/bot/v1/state") =>
	new Request(url, { headers });

/** Who may open the console, and which workspace they see. */
describe("authenticate", () => {
	beforeEach(() => {
		vi.resetModules();
		vi.stubEnv("VERCEL", "");
		vi.stubEnv("BOT_CONSOLE_OPEN", "");
		vi.stubEnv("NODE_ENV", "test");
		vi.stubEnv("BOT_STORE", "memory");
	});

	it("makes Vercel Authentication the owner on production only, since previews share its store", async () => {
		vi.stubEnv("VERCEL", "1");
		vi.doMock("../agent/lib/protection", async (original) => ({
			...(await original<object>()),
			hostIsProtected: async () => true,
			requestHost: () => "bot.example",
		}));
		vi.stubEnv("VERCEL_ENV", "production");
		expect(await (await import("../agent/lib/access")).authenticate(request())).toMatchObject({
			ok: true,
			access: { owner: true },
		});
		vi.resetModules();
		vi.stubEnv("VERCEL_ENV", "preview");
		expect(await (await import("../agent/lib/access")).authenticate(request())).toMatchObject({
			ok: true,
			access: { owner: false },
		});
		vi.doUnmock("../agent/lib/protection");
	});

	it("makes whoever reaches an opened server its owner", async () => {
		vi.stubEnv("NODE_ENV", "production");
		vi.stubEnv("BOT_CONSOLE_OPEN", "1");
		const { authenticate } = await import("../agent/lib/access");
		expect(await authenticate(request())).toMatchObject({ ok: true, access: { owner: true } });
	});

	it("refuses a command another website sends to an open server", async () => {
		const { authenticate } = await import("../agent/lib/access");
		const post = (site: string) =>
			new Request("http://localhost:3000/bot/v1/bots", {
				method: "POST",
				headers: { "sec-fetch-site": site },
			});
		expect(await authenticate(post("cross-site"))).toMatchObject({ ok: false, status: 403 });
		expect(await authenticate(post("same-origin"))).toMatchObject({ ok: true });
		expect(await authenticate(request({ "sec-fetch-site": "cross-site" }))).toMatchObject({
			ok: true,
		});
	});

	it("is open on a local dev server, where the caller may name the workspace", async () => {
		const { authenticate } = await import("../agent/lib/access");
		expect(await authenticate(request())).toEqual({
			ok: true,
			access: {
				workspaceId: "default",
				profileId: "default",
				user: "operator",
				profile: {
					name: "operator",
					avatarUrl: expect.stringContaining("data:image"),
					source: "none",
					photo: null,
				},
				owner: true,
			},
		});
		expect(await authenticate(request({ "x-bot-workspace": "team-b" }))).toMatchObject({
			ok: true,
			access: { workspaceId: "team-b" },
		});
		expect(
			await authenticate(request({}, "http://localhost:3000/bot/v1/state?workspace=team%20c")),
		).toMatchObject({ ok: false, status: 400 });
	});

	it("locks a production server that is not opened, with standalone instructions off Vercel", async () => {
		vi.stubEnv("NODE_ENV", "production");
		const standalone = await import("../agent/lib/access");
		const refused = await standalone.authenticate(request());
		expect(refused).toMatchObject({ ok: false, status: 503 });
		expect((refused as { error: string }).error).toMatch(/Set BOT_CONSOLE_OPEN=1/);
		expect((refused as { error: string }).error).not.toMatch(/Vercel Authentication/);

		vi.resetModules();
		vi.stubEnv("VERCEL", "1");
		vi.doMock("../agent/lib/protection", async (original) => ({
			...(await original<object>()),
			hostIsProtected: async () => false,
			requestHost: () => "bot.example",
		}));
		const vercel = await import("../agent/lib/access");
		expect(((await vercel.authenticate(request())) as { error: string }).error).toMatch(
			/Vercel Authentication/,
		);
		vi.doUnmock("../agent/lib/protection");

		vi.resetModules();
		vi.stubEnv("VERCEL", "");
		vi.stubEnv("BOT_CONSOLE_OPEN", "1");
		const opened = await import("../agent/lib/access");
		expect(await opened.authenticate(request())).toMatchObject({ ok: true });
	});
});

/** Who the console shows, from the cookie Vercel Authentication sets. */
describe("profile", () => {
	it("names the Vercel user from the protection cookie, with a picture, and falls back in order", async () => {
		const { profile } = await import("../agent/lib/access");
		const claims = Buffer.from(
			JSON.stringify({ sub: "usr_123", username: "shaivpidadi", ownerId: "team_1", aud: "dpl_1" }),
		).toString("base64url");
		const jwt = `header.${claims}.signature`;
		expect(profile(request({ cookie: `theme=dark; _vercel_jwt=${jwt}` }))).toEqual({
			name: "shaivpidadi",
			avatarUrl: "https://vercel.com/api/www/avatar/usr_123?s=64",
			source: "vercel",
		});
		// A caller who says who they are wins over the cookie.
		expect(
			profile(request({ cookie: `_vercel_jwt=${jwt}`, "x-bot-user": "ann@acme.test" })).name,
		).toBe("ann@acme.test");
		// A damaged cookie is nobody, not an error.
		expect(profile(request({ cookie: "_vercel_jwt=not.a.jwt" }))).toEqual({
			name: "operator",
			avatarUrl: null,
			source: "none",
		});
		expect(profile(request({ cookie: "_vercel_jwt=abc" }))).toEqual({
			name: "operator",
			avatarUrl: null,
			source: "none",
		});
	});
});

/** A name set in the console stands in when nothing signs the person in by name. */
describe("stored name", () => {
	it("shows once set, yields to a header or Vercel, and clears with an empty name", async () => {
		vi.resetModules();
		vi.stubEnv("BOT_STORE", "memory");
		vi.stubEnv("VERCEL", "");
		vi.stubEnv("NODE_ENV", "test");
		const { authenticate, updateStoredProfile, storedProfile } =
			await import("../agent/lib/access");
		expect(await storedProfile("default")).toBeNull();
		const saved = await updateStoredProfile("default", { name: "  Ava   Pidadi " });
		expect(saved.name).toBe("Ava Pidadi");
		expect(await authenticate(request())).toMatchObject({
			ok: true,
			access: { user: "operator", profile: { name: "Ava Pidadi", source: "workspace" } },
		});
		expect(await authenticate(request({ "x-bot-user": "ann@acme.test" }))).toMatchObject({
			ok: true,
			access: { profile: { name: "ann@acme.test", source: "header" } },
		});
		expect(await authenticate(request({ "x-bot-workspace": "team-b" }))).toMatchObject({
			ok: true,
			access: { profile: { source: "none" } },
		});
		await updateStoredProfile("default", { photo: "Moon" });
		expect(await storedProfile("default")).toMatchObject({ name: "Ava Pidadi", photo: "Moon" });
		await updateStoredProfile("default", { photo: "initials" });
		expect(await authenticate(request())).toMatchObject({
			access: { profile: { avatarUrl: null, photo: "initials" } },
		});
		await updateStoredProfile("default", { name: "   " });
		expect(await authenticate(request())).toMatchObject({
			ok: true,
			access: { profile: { name: "operator", source: "none" } },
		});
	});
});
