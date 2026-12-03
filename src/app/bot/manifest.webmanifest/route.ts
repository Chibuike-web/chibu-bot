import type { MetadataRoute } from "next";

/**
 * The console as an installable app (docs/plan/notifications.md, N1): its own
 * window, icon and name, scoped to `/bot`. `app/bot/layout.tsx` links it with
 * credentials, so a deployment behind Vercel Authentication can still be
 * installed.
 */
const MANIFEST: MetadataRoute.Manifest = {
	id: "/bot",
	name: "chibu-bot",
	short_name: "chibu-bot",
	description: "A team of always-on AI teammates with a computer of their own.",
	start_url: "/bot",
	scope: "/bot",
	display: "standalone",
	background_color: "#191918",
	theme_color: "#191918",
	icons: [
		{ src: "/bot/icon-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
		{ src: "/bot/icon-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
		{ src: "/bot/icon-maskable-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
	],
};

export function GET(): Response {
	return new Response(JSON.stringify(MANIFEST), {
		headers: { "content-type": "application/manifest+json; charset=utf-8" },
	});
}
