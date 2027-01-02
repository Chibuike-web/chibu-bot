import { describe, expect, it } from "vitest";

import { requestFields } from "../agent/lib/request-fields";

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
				["Sku", "M1"],
				["Sku", "M2"],
			],
		);
	});

	it("groups pages under their names and marks ids", () => {
		const id = "44324c66-47b9-80cb-9da0-000b4d7e33fd";
		const fields = requestFields({
			parent: { type: "data_source_id", data_source_id: id },
			pages: [
				{
					properties: { Name: "Orta", Owner: `user://${id}`, "date:Due date:start": "2027-02-22" },
				},
			],
		});

		expect(fields.filter((field) => !field.isId)).toEqual([
			{ label: "Due date", value: "2027-02-22", group: "Orta", item: "pages 0", isId: false },
		]);
		expect(fields).toHaveLength(4);
	});

	it("keeps two items with the same name apart", () => {
		const fields = requestFields({
			pages: [
				{ name: "Orta", status: "Done" },
				{ name: "Orta", status: "Blocked" },
			],
		});

		expect(fields.map(({ item }) => item)).toEqual(["pages 0", "pages 1"]);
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
