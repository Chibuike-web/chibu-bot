import { randomUUID } from "node:crypto";

import { expect, test } from "@playwright/test";

test.use({ extraHTTPHeaders: { "x-bot-workspace": randomUUID() } });

test("a message to HQ gets one reply, and both are still there after a reload", async ({
	page,
}) => {
	await page.goto("/bot");
	await page.getByRole("button", { name: "HQ", exact: true }).click();
	await page.getByRole("textbox", { name: "Message HQ" }).fill("Is the kettle on?");
	await page.getByRole("button", { name: "Send" }).click();

	const message = page.getByText("Is the kettle on?", { exact: true });
	const reply = page.getByText("You said: Is the kettle on?", { exact: true });
	await expect(reply).toHaveCount(1);
	await expect(message).toHaveCount(1);

	await page.reload();
	await expect(reply).toHaveCount(1);
	await expect(message).toHaveCount(1);
});
