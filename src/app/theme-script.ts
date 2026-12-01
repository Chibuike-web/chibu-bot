/**
 * Sets `data-theme` on <html> before the first paint, from the saved choice or
 * the system's. A plain module, so the root layout and global-error, which
 * replaces it, both get the same script.
 */
export const THEME_SCRIPT = `
(function () {
	var media = matchMedia("(prefers-color-scheme: dark)");
	function applyTheme() {
		var saved = null;
		try {
			saved = localStorage.getItem("bot.theme");
		} catch (error) {
			// Reading localStorage throws when the browser blocks storage.
		}
		var shouldBeDark = saved === "dark" || (saved !== "light" && media.matches);
		document.documentElement.setAttribute("data-theme", shouldBeDark ? "dark" : "light");
	}
	applyTheme();
	media.addEventListener("change", applyTheme);
})();
`;
