import type { MetadataRoute } from "next";

const getBaseUrl = () => {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/$/, "");
  }
  return "https://penguinscribe.com";
};

export default function sitemap(): MetadataRoute.Sitemap {
  const baseUrl = getBaseUrl();
  const lastModified = new Date("2026-02-24T00:00:00.000Z");

  const routes: Array<{
    path: string;
    priority: number;
    changeFrequency: "daily" | "weekly" | "monthly";
  }> = [
    { path: "/", priority: 1, changeFrequency: "daily" },
    { path: "/features", priority: 0.9, changeFrequency: "weekly" },
    { path: "/pricing", priority: 0.9, changeFrequency: "weekly" },
    { path: "/contact", priority: 0.85, changeFrequency: "weekly" },
    { path: "/about", priority: 0.8, changeFrequency: "monthly" },
    { path: "/blog", priority: 0.75, changeFrequency: "weekly" },
    { path: "/privacy-policy", priority: 0.6, changeFrequency: "monthly" },
    { path: "/terms-of-service", priority: 0.6, changeFrequency: "monthly" },
    { path: "/ai-transcription", priority: 0.85, changeFrequency: "weekly" },
    { path: "/hands-free-voice-recording", priority: 0.85, changeFrequency: "weekly" },
    { path: "/solutions/transcription-software-for-doctors", priority: 0.8, changeFrequency: "weekly" },
    { path: "/solutions/transcription-for-lawyers", priority: 0.8, changeFrequency: "weekly" },
    { path: "/enterprise", priority: 0.8, changeFrequency: "weekly" },
    { path: "/refer-and-earn/terms-and-conditions", priority: 0.5, changeFrequency: "monthly" },
  ];

  return routes.map((route) => ({
    url: `${baseUrl}${route.path}`,
    lastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
}
