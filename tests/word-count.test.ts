import { describe, expect, it } from "vitest";

import { countWords, statesWrongWordCount } from "../agent/lib/word-count";

const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");

describe("countWords", () => {
	it("counts words, not dashes or line breaks", () => {
		expect(countWords("Ask us anything - we're here.\n\n**Welcome!**")).toBe(6);
		expect(countWords("")).toBe(0);
	});
});

describe("statesWrongWordCount", () => {
	it("finds a stated count that is wrong", () => {
		expect(statesWrongWordCount("Wrote a warm 60-word note.", words(56))).toBe(true);
		expect(statesWrongWordCount("The note is exactly 60 words.", words(59))).toBe(true);
		expect(statesWrongWordCount("60 words, as asked.", words(44))).toBe(true);
		expect(statesWrongWordCount("Wrote a 1,200 word post.", words(1100))).toBe(true);
	});

	it("accepts a count that is right or not exact", () => {
		expect(statesWrongWordCount("Wrote a 60-word note.", words(60))).toBe(false);
		expect(statesWrongWordCount("Wrote about 60 words.", words(56))).toBe(false);
		expect(statesWrongWordCount("It is under 60 words.", words(56))).toBe(false);
		expect(statesWrongWordCount("It is ~60 words.", words(56))).toBe(false);
		expect(statesWrongWordCount("It is 50-60 words.", words(56))).toBe(false);
		expect(statesWrongWordCount("Wrote a welcome note.", words(56))).toBe(false);
	});

	it("leaves counts of other texts alone", () => {
		expect(statesWrongWordCount("Condensed a 5,000-word report.", words(120))).toBe(false);
		expect(statesWrongWordCount("Wrote three 60-word notes.", words(180))).toBe(false);
		expect(statesWrongWordCount("Saved the 900-word post to a file.", "/workspace/post.md")).toBe(
			false,
		);
	});
});
