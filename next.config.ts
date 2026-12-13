import type { NextConfig } from "next";

const dev = process.env.NODE_ENV === "development";
const csp = [
  "default-src 'self'", `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`, "style-src 'self' 'unsafe-inline'", "img-src 'self' data: blob:", "media-src 'self' blob:",
  "font-src 'self' data:", `connect-src 'self'${dev ? " ws:" : ""}`, "object-src 'none'", "frame-src 'self' blob:", "frame-ancestors 'self'", "base-uri 'self'", "form-action 'self'",
].join("; ");
const config: NextConfig = {
  distDir: process.env.NEXT_DIST ?? ".next",
  poweredByHeader: false,
  serverExternalPackages: ["pdfkit", "exceljs", "pg", "nodemailer", "embedded-postgres"],
  headers: async () => [{
    source: "/:path*",
    headers: [
      { key: "Content-Security-Policy", value: csp }, { key: "X-Content-Type-Options", value: "nosniff" }, { key: "X-Frame-Options", value: "SAMEORIGIN" },
      { key: "Referrer-Policy", value: "same-origin" }, { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" }, { key: "X-Robots-Tag", value: "noindex, nofollow" },
      { key: "Strict-Transport-Security", value: "max-age=31536000" },
    ],
  }],
};
export default config;
