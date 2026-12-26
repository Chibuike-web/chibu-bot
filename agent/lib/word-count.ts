const NOT_EXACT = new Set([
	"about",
	"almost",
	"approximately",
	"around",
	"least",
	"most",
	"nearly",
	"over",
	"roughly",
	"than",
	"to",
	"under",
]);

export function countWords(text: string): number {
	return text.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word)).length;
}

/**
 * The word count a summary states for its deliverable when that count is wrong, or null.
 * A count at half the real length or less, or twice it or more, is about something else,
 * such as the 5,000-word report the work was based on, so it must not be refused.
 */
export function wrongWordCount(summary: string, deliverable: string): number | null {
	const words = countWords(deliverable);
	for (const match of summary.matchAll(/(?:(\w+)\s+)?(?<![\d,~–-])(\d[\d,]*)[\s-]words?\b/gi)) {
		const before = (match[1] ?? "").toLowerCase();
		const stated = Number((match[2] ?? "").replaceAll(",", ""));
		if (NOT_EXACT.has(before) || stated === words) continue;
		if (stated > words / 2 && stated < words * 2) return stated;
	}
	return null;
}
