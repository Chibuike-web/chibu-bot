/** Shared by browser navigation and notification links. */
export function threadUrl(id: string | null) {
	return !id || id === "hq" || id === "." || id === ".."
		? "/bot"
		: "/bot/" + encodeURIComponent(id);
}
