export function threadUrl(name: string | null) {
	const slug = name?.toLowerCase();
	return !slug || slug === "hq" ? "/bot" : "/bot/" + encodeURIComponent(slug);
}
