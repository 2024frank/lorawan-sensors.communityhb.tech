import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  async headers() {
    // Only this site may ask for location, and nobody may put it in a frame.
    return [{ source: "/:path*", headers: [
      { key: "Permissions-Policy", value: "geolocation=(self), camera=(), microphone=()" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    ] }];
  },
};
export default nextConfig;
