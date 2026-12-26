import { describe, expect, it } from "vitest";

import { countWords, wrongWordCount } from "../agent/lib/word-count";

const words = (count: number) => Array.from({ length: count }, () => "word").join(" ");

describe("countWords", () => {
	it("counts words, not dashes or line breaks", () => {
		expect(countWords("Ask us anything - we're here.\n\n**Welcome!**")).toBe(6);
		expect(countWords("")).toBe(0);
	});
});

describe("wrongWordCount", () => {
	it("finds a stated count that is wrong", () => {
		expect(wrongWordCount("Wrote a warm 60-word note.", words(56))).toBe(60);
		expect(wrongWordCount("The note is exactly 60 words.", words(59))).toBe(60);
		expect(wrongWordCount("60 words, as asked.", words(44))).toBe(60);
		expect(wrongWordCount("Wrote a 1,200 word post.", words(1100))).toBe(1200);
	});

	it("accepts a count that is right or not exact", () => {
		expect(wrongWordCount("Wrote a 60-word note.", words(60))).toBeNull();
		expect(wrongWordCount("Wrote about 60 words.", words(56))).toBeNull();
		expect(wrongWordCount("It is under 60 words.", words(56))).toBeNull();
		expect(wrongWordCount("It is ~60 words.", words(56))).toBeNull();
		expect(wrongWordCount("It is 50-60 words.", words(56))).toBeNull();
		expect(wrongWordCount("Wrote a welcome note.", words(56))).toBeNull();
	});

	it("leaves counts of other texts alone", () => {
		expect(wrongWordCount("Condensed a 5,000-word report.", words(120))).toBeNull();
		expect(wrongWordCount("Wrote three 60-word notes.", words(180))).toBeNull();
		expect(wrongWordCount("Saved the 900-word post to a file.", "/workspace/post.md")).toBeNull();
	});
});
