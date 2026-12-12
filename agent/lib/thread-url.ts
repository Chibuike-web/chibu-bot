// Escape names that would otherwise open a static route, asset or parent directory.
const reserved = new Set([
	"mascots",
	"manifest.webmanifest",
	"sw.js",
	"icon-192.png",
	"icon-512.png",
	"icon-maskable-512.png",
	"v1",
	".",
	"..",
]);

export function threadSegment(name: string) {
	const value = name.trim().toLowerCase();
	return reserved.has(value) || value.startsWith("~") ? "~" + value : value;
}

export function threadUrl(name: string | null) {
	if (!name || name.toLowerCase() === "hq") return "/bot";
	return "/bot/" + encodeURIComponent(threadSegment(name));
}
