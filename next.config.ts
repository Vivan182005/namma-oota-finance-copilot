import path from "node:path";
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: path.join(__dirname),
  serverExternalPackages: ["sql.js", "jspdf", "jspdf-autotable", "docx"],
  outputFileTracingIncludes: {
    "/**": [
      "./data/namma_oota.db",
      "./node_modules/sql.js/dist/sql-wasm.wasm",
    ],
  },
};

export default nextConfig;
