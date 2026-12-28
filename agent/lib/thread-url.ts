// Browsers collapse dot segments, and Next serves these files before matching [bot].
const reserved = new Set([
	".",
	"..",
	"manifest.webmanifest",
	"sw.js",
	"icon-192.png",
	"icon-512.png",
	"icon-maskable-512.png",
]);

function needsEscape(slug: string): boolean {
	return reserved.has(slug.replace(/^~+/, ""));
}

export function threadUrl(name: string | null): string {
	const slug = name?.toLowerCase();
	if (!slug || slug === "hq") return "/bot";
	return "/bot/" + encodeURIComponent(needsEscape(slug) ? "~" + slug : slug);
}

export function threadName(segment: string): string {
	const slug = decodeURIComponent(segment).toLowerCase();
	return slug.startsWith("~") && needsEscape(slug) ? slug.slice(1) : slug;
}
