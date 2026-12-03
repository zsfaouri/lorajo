import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  // Client components are server-rendered in a few tests; the automatic JSX runtime matches Next.
  esbuild: { jsx: "automatic" },
  test: { environment: "node", include: ["src/**/*.test.ts", "src/**/*.test.tsx"], exclude: ["node_modules/**", "bridge/**", "pc-sender/**"] },
});
