import { readFileSync } from "node:fs";
import path from "node:path";

import { AGENT_BROWSER_SANDBOX_VERSION } from "@agent-browser/sandbox";
import { DockerSandbox } from "eve/sandbox/docker";
import type { SandboxPrepareContext } from "eve/sandbox/provider";
import { afterEach, describe, expect, it, vi } from "vitest";

import { computerEnvironment, computerImage } from "../agent/lib/computer-config";
import { innerImplementation } from "../agent/lib/team-computer";

/** The team computer's software comes from an image (agent/sandbox/Dockerfile), installed at first boot otherwise. */
const root = path.resolve(import.meta.dirname, "..");
const dockerfile = readFileSync(path.join(root, "agent/sandbox/Dockerfile"), "utf8");
const script = readFileSync(path.join(root, "agent/lib/computer/script.ts"), "utf8");

afterEach(() => {
	vi.restoreAllMocks();
});

describe("computerImage", () => {
	it("builds the Dockerfile locally, keeps eve's base on Vercel, and takes a named image anywhere", () => {
		expect(computerImage({ BOT_COMPUTER: "local" })).toEqual({ kind: "dockerfile" });
		expect(computerImage({})).toEqual({ kind: "default" });
		expect(computerImage({ BOT_COMPUTER_IMAGE: "vcr.vercel.com/acme/bot-computer:1" })).toEqual({
			kind: "image",
			reference: "vcr.vercel.com/acme/bot-computer:1",
		});
		expect(computerImage({ BOT_COMPUTER: "local", BOT_COMPUTER_IMAGE: "default" })).toEqual({
			kind: "default",
		});
	});
});

describe("computerEnvironment", () => {
	async function filesForDocker() {
		vi.stubEnv("BOT_COMPUTER", "local");
		const prepare = vi.fn(async (_ctx: SandboxPrepareContext) => ({}));
		const environment = {
			[Symbol.for("eve.sandbox-provider-runtime")]: { implementation: { prepare } },
		};
		vi.spyOn(DockerSandbox, "dockerfile").mockReturnValue(environment as never);
		vi.spyOn(DockerSandbox, "image").mockReturnValue(environment as never);
		await innerImplementation(computerEnvironment(async () => undefined)).prepare({
			files: { list: async () => [] },
			resolveProjectPath: (file: string) => path.join(root, file),
		} as never);
		return prepare.mock.calls[0]![0].files;
	}

	it("gives Docker the Dockerfile when eve did not find it", async () => {
		const files = await filesForDocker();
		expect(await files.list()).toEqual(["Dockerfile"]);
		expect(new TextDecoder().decode(await files.read("Dockerfile"))).toBe(dockerfile);
	});

	it("gives Docker no Dockerfile when an image is named, since eve would build it instead", async () => {
		vi.stubEnv("BOT_COMPUTER_IMAGE", "ghcr.io/acme/bot-computer:1");
		const files = await filesForDocker();
		expect(await files.list()).toEqual([]);
	});
});

describe("agent/sandbox/Dockerfile", () => {
	it("installs every package the computer's installer checks for", () => {
		const packages = /^PACKAGES="([^"]+)"/m.exec(script)?.[1]?.split(/\s+/) ?? [];
		expect(packages.length).toBeGreaterThan(10);
		for (const name of packages)
			expect(dockerfile, `${name} is missing from the Dockerfile`).toMatch(
				new RegExp(`(^|\\s)${name.replace(/[.+]/g, "\\$&")}(\\s|\\\\|$)`, "m"),
			);
	});

	it("installs Chrome and the agent-browser version eve's installer would", () => {
		expect(dockerfile).toContain("google-chrome-stable_current_${arch}.deb");
		expect(dockerfile).toContain(`npm install -g agent-browser@${AGENT_BROWSER_SANDBOX_VERSION}`);
	});
});
