import type { MetadataRoute } from "next";

const getBaseUrl = () => {
  const envUrl = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (envUrl) {
    return envUrl.replace(/\/$/, "");
  }
  return "https://penguinscribe.com";
};

export default function robots(): MetadataRoute.Robots {
  const baseUrl = getBaseUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: [
          "/api/",
          "/admin",
          "/superadmin",
          "/dashboard",
          "/record",
          "/recordings",
          "/sessions",
          "/transcriptions",
          "/usage",
          "/billing",
          "/notifications",
          "/profile",
          "/audit",
          "/updates",
          "/login",
        ],
      },
    ],
    host: baseUrl,
    sitemap: `${baseUrl}/sitemap.xml`,
  };
}
