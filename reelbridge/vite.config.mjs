import { defineConfig } from "vite";
import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
export default defineConfig({
  root: realpathSync.native(fileURLToPath(new URL(".", import.meta.url))),
  build: {
    rollupOptions: {
      input: {
        website: "index.html",
        studio: "app/index.html",
        accounts: "account/index.html",
        operations: "admin/index.html",
      },
    },
  },
  server: {
    host: "127.0.0.1",
    proxy: { "/api": "http://127.0.0.1:8716" },
    fs: {
      deny: [
        ".env",
        ".env.*",
        "*.{crt,pem}",
        "**/.git/**",
        "**/.local-data*/**",
        "**/.qa/**",
        "**/private-mail/**",
        "**/objects/**",
        "**/*.db*",
        "**/*.sqlite*",
        "**/*.py",
        "**/*.pyc",
        ...(process.env.REEL_DATA
          ? [resolve(process.env.REEL_DATA).replaceAll("\\", "/") + "/**"]
          : []),
      ],
    },
  },
  esbuild: { jsx: "automatic" },
});
