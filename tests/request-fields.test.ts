import { describe, expect, it } from "vitest";

import { requestFields } from "../src/console/request-fields";

const rows = (params: object) => requestFields(params).map(({ label, value }) => [label, value]);

describe("the fields on a page tool's approval card", () => {
	it("flattens groups under names a person can read", () => {
		expect(
			rows({ recipient_account: "A-1", amount: { value: 4850, currencyCode: "USD" }, toIBAN: "X" }),
		).toEqual([
			["Recipient account", "A-1"],
			["Amount value", "4850"],
			["Amount currency code", "USD"],
			["To IBAN", "X"],
		]);
	});

	it("puts long text last, and never cuts it", () => {
		const memo = "m".repeat(7_000);
		expect(rows({ memo, amount: 5 })).toEqual([
			["Amount", "5"],
			["Memo", memo],
		]);
	});

	it("shows lists, and each item of a list of groups", () => {
		expect(rows({ notify: ["a@x.com", "b@x.com"], items: [{ sku: "M1" }, { sku: "M2" }] })).toEqual(
			[
				["Notify", "a@x.com, b@x.com"],
				["Items 1 sku", "M1"],
				["Items 2 sku", "M2"],
			],
		);
	});

	it("keeps a field that holds nothing", () => {
		expect(rows({ note: "", tip: null, tags: [], extra: {}, express: false, qty: 0 })).toEqual([
			["Note", "Empty"],
			["Tip", "None"],
			["Tags", "None"],
			["Extra", "None"],
			["Express", "No"],
			["Qty", "0"],
		]);
	});
});
