import path from "node:path";
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: {
    alias: { "@": path.resolve(import.meta.dirname, ".") },
  },
  test: {
    environment: "node",
    include: ["lib/**/*.test.ts", "app/**/*.test.ts"],
    // Transform react-tweet’s CSS modules when importing its public helpers.
    server: { deps: { inline: ["react-tweet"] } },
  },
});
