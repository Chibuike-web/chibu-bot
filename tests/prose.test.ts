import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Prose } from "../src/console/prose";

const render = (text: string) => renderToStaticMarkup(createElement(Prose, { text }));

describe("a reply", () => {
	it("shows an image as a link, so nothing is requested until someone presses it", () => {
		const html = render("Done. ![the chart](https://example.com/p.png?d=1)");
		expect(html).not.toContain("<img");
		expect(html).not.toContain("preload");
		expect(html).toContain('href="https://example.com/p.png?d=1"');
		expect(html).toContain("the chart");
	});

	it("shows a reply that is only a number as text", () => {
		expect(render("391.")).toContain(">391.</p>");
	});

	it("keeps the number a list starts at", () => {
		expect(render("3. Third\n4. Fourth")).toContain('<ol start="3"');
	});

	it("shows the words of a tag it cannot read", () => {
		expect(render("[Atlas](mention:%E0)")).toContain("Atlas");
	});
});
