import type { MetadataRoute } from "next";
import { siteUrl, statePath } from "@/lib/site";
import { UFS } from "@/lib/states";

export const dynamic = "force-static";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${siteUrl}/`, changeFrequency: "hourly", priority: 1 },
    ...UFS.map((uf) => ({
      url: `${siteUrl}${statePath(uf)}`,
      changeFrequency: "daily" as const,
      priority: 0.8,
    })),
  ];
}
