/**
 * Puts this browser's saved sidebar and details panel widths on <html> before
 * the first paint, for the loading skeleton: the server cannot see them.
 */
export const LAYOUT_SCRIPT = `
(function () {
	try {
		var root = document.documentElement;
		if (localStorage.getItem("bot.sidebar") === "closed") {
			root.style.setProperty("--saved-sidebar-width", "0px");
		}
		var panelWidth = Number(localStorage.getItem("bot.panel-width"));
		if (localStorage.getItem("bot.panel") === "closed") {
			root.style.setProperty("--saved-panel-width", "0px");
		} else if (panelWidth > 0) {
			root.style.setProperty("--saved-panel-width", "clamp(280px, " + panelWidth + "px, 100vw - 680px)");
		}
	} catch (error) {
		// Reading localStorage throws when the browser blocks storage.
	}
})();
`;
