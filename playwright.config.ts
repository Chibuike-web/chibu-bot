import { defineConfig, devices } from "@playwright/test";

const url = "http://127.0.0.1:3100";

export default defineConfig({
	testDir: "e2e",
	outputDir: ".e2e/results",
	forbidOnly: Boolean(process.env.CI),
	reporter: "list",
	expect: { timeout: 15_000 },
	use: { baseURL: url, channel: "chrome", trace: "retain-on-failure" },
	projects: [
		{ name: "desktop", use: devices["Desktop Chrome"] },
		{ name: "phone", use: devices["Pixel 7"] },
	],
	webServer: {
		command: process.env.CI ? "bun run start" : "bun run build && bun run start",
		url: `${url}/bot/v1/state`,
		timeout: 10 * 60_000,
		env: {
			HOST: "127.0.0.1",
			PORT: "3100",
			// These win over .env, so a run never spends real credit or touches real chats and Bots.
			AI_GATEWAY_API_KEY: "pretend",
			NODE_OPTIONS: "--import ./e2e/pretend-model.mjs",
			BOT_STORE: "fs",
			BOT_DATA_DIR: ".e2e/data",
			BOT_COMPUTER: "vercel",
			BOT_CONSOLE_OPEN: "1",
			BOT_JEV: "off",
			BOT_WORKER: "off",
			BOT_TICK_ON_START: "off",
			BOT_SKIP_SANDBOX_PREWARM: "1",
		},
	},
});
