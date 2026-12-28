import { api, errorMessage, isRecord } from "./api";

const SETTING = "BOT_BROWSER_WORK_SITES";
const NOT_SAVED = "This site could not be saved, so nothing was approved. Try again.";

/** Adds a site to the ones Bots may work on without asking. Returns what went wrong, or null. */
export async function allowSite(site: string): Promise<string | null> {
	try {
		const current = await api("/bot/v1/settings");
		const report: unknown = await current.json();
		if (!current.ok || !isRecord(report) || !Array.isArray(report.settings)) return NOT_SAVED;
		const setting = report.settings.find((entry) => entry.env === SETTING);
		const sites = setting?.value ? String(setting.value).split(",") : [];
		if (sites.includes(site)) return null;
		const saved = await api("/bot/v1/settings", {
			method: "PUT",
			body: JSON.stringify({ changes: { [SETTING]: [...sites, site].join(",") } }),
		});
		return saved.ok ? null : await errorMessage(saved, NOT_SAVED);
	} catch {
		return NOT_SAVED;
	}
}
