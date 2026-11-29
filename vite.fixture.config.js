import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "node:path";

// Production build of the UID 1738 render fixture. publicDir points at the app's own public/ so the
// fixture resolves /kozman-logo.png exactly as the shipped app does.
export default defineConfig({
  plugins: [react()],
  root: path.resolve("docs/uid1738-logo-fixture"),
  publicDir: path.resolve("public"),
  build: { outDir: path.resolve("docs/uid1738-logo-fixture/dist"), emptyOutDir: true },
});
