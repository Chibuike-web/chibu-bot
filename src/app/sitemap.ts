import type { MetadataRoute } from "next";
import { cacheLife } from "next/cache";

import { PAGES, SITE } from "../site/content";

async function builtAt(): Promise<Date> {
  "use cache";
  cacheLife("max");
  return new Date();
}

/** The public pages, and nothing behind the console. */
export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const lastModified = await builtAt();
  return PAGES.map((path) => ({
    url: `${SITE.origin}${path === "/" ? "" : path}`,
    lastModified,
    changeFrequency: path === "/" ? "weekly" : "monthly",
    priority: path === "/" ? 1 : 0.6,
  }));
}
