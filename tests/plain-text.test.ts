import { describe, expect, it } from "vitest";

import { plainText } from "../src/console/format";

describe("the sidebar preview", () => {
	it("drops formatting marks and keeps the words", () => {
		expect(plainText("Done. **Project Tracker** is in `Notion`, [open it](https://x.test).")).toBe(
			"Done. Project Tracker is in Notion, open it.",
		);
	});

	it("keeps marks that are not formatting", () => {
		expect(plainText("5 * 3 rows in my_file_name")).toBe("5 * 3 rows in my_file_name");
	});
});
