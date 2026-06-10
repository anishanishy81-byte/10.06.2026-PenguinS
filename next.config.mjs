/** @type {import('next').NextConfig} */
const nextConfig = {
  experimental: {
    // Allow large desktop draft uploads to pass through Next proxy.
    proxyClientMaxBodySize: 512 * 1024 * 1024,
    serverActions: {
      bodySizeLimit: "30mb",
    },
  },
  async redirects() {
    return [
      { source: "/marketing", destination: "/", permanent: true },
      { source: "/marketing/index", destination: "/", permanent: true },
      { source: "/marketing/features", destination: "/features", permanent: true },
      { source: "/marketing/pricing", destination: "/pricing", permanent: true },
      { source: "/marketing/about", destination: "/about", permanent: true },
      { source: "/marketing/contact", destination: "/contact", permanent: true },
      { source: "/marketing/blog", destination: "/blog", permanent: true },
      { source: "/marketing/privacy-policy", destination: "/privacy-policy", permanent: true },
      { source: "/marketing/terms-of-service", destination: "/terms-of-service", permanent: true },
      { source: "/formatting", destination: "/formating", permanent: true },
      { source: "/marketing/index.html", destination: "/", permanent: true },
      { source: "/marketing/features.html", destination: "/features", permanent: true },
      { source: "/marketing/pricing.html", destination: "/pricing", permanent: true },
      { source: "/marketing/about.html", destination: "/about", permanent: true },
      { source: "/marketing/contact.html", destination: "/contact", permanent: true },
      { source: "/marketing/blog.html", destination: "/blog", permanent: true },
      { source: "/marketing/privacy-policy.html", destination: "/privacy-policy", permanent: true },
      { source: "/marketing/terms-of-service.html", destination: "/terms-of-service", permanent: true },
      { source: "/features/ai-transcription.html", destination: "/ai-transcription", permanent: true },
      {
        source: "/features/hands-free-voice-recording.html",
        destination: "/hands-free-voice-recording",
        permanent: true,
      },
      {
        source: "/solutions/transcription-software-for-doctors.html",
        destination: "/solutions/transcription-software-for-doctors",
        permanent: true,
      },
      {
        source: "/solutions/transcription-for-lawyers.html",
        destination: "/solutions/transcription-for-lawyers",
        permanent: true,
      },
      { source: "/enterprise.html", destination: "/enterprise", permanent: true },
    ];
  },
  async rewrites() {
    return [
      {
        source: "/api/formatting",
        destination: "/api/formating",
      },
      {
        source: "/",
        destination: "/marketing/index.html",
      },
      {
        source: "/features",
        destination: "/marketing/features.html",
      },
      {
        source: "/pricing",
        destination: "/marketing/pricing.html",
      },
      {
        source: "/about",
        destination: "/marketing/about.html",
      },
      {
        source: "/contact",
        destination: "/marketing/contact.html",
      },
      {
        source: "/blog",
        destination: "/marketing/blog.html",
      },
      {
        source: "/privacy-policy",
        destination: "/marketing/privacy-policy.html",
      },
      {
        source: "/terms-of-service",
        destination: "/marketing/terms-of-service.html",
      },
      {
        source: "/ai-transcription",
        destination: "/features/ai-transcription.html",
      },
      {
        source: "/hands-free-voice-recording",
        destination: "/features/hands-free-voice-recording.html",
      },
      {
        source: "/solutions/transcription-software-for-doctors",
        destination: "/solutions/transcription-software-for-doctors.html",
      },
      {
        source: "/solutions/transcription-for-lawyers",
        destination: "/solutions/transcription-for-lawyers.html",
      },
      {
        source: "/enterprise",
        destination: "/enterprise.html",
      },
    ];
  },
};

export default nextConfig;