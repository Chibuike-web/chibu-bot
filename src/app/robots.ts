import type { MetadataRoute } from "next";

import { SITE } from "../site/content";

/** Crawl the front door; the console, its sign-in and the agent's routes are private. */
export default function robots(): MetadataRoute.Robots {
	return {
		rules: [{ userAgent: "*", allow: "/", disallow: ["/bot", "/eve", "/login"] }],
		sitemap: `${SITE.origin}/sitemap.xml`,
	};
}
