import type { NextConfig } from "next";

// No GitHub Pages o site fica em /nome-do-repo; com domínio próprio, na raiz.
// O workflow preenche NEXT_PUBLIC_BASE_PATH sozinho.
const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";

const nextConfig: NextConfig = {
  output: "export",
  basePath,
  trailingSlash: true,
  images: { unoptimized: true },
};

export default nextConfig;
