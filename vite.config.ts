import { defineConfig } from "vite";

// The Archive ships as a static site; base is relative so it can be hosted
// from any subpath (e.g. GitHub Pages).
export default defineConfig({
  base: "./",
  build: {
    target: "es2020",
    outDir: "dist",
  },
});
