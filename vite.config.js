import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

const apiTarget = "http://localhost:5000";

const proxyOptions = {
  target: apiTarget,
  changeOrigin: true,
  timeout: 120000,
  proxyTimeout: 120000
};

export default defineConfig({
  plugins: [react()],
  server: {
    port: process.env.PORT ? Number(process.env.PORT) : 5174,
    proxy: {
      "/dashboard": proxyOptions,
      "/contracts": proxyOptions,
      "/audits": proxyOptions,
      "/nexora-ai": proxyOptions,
      "/tickets": proxyOptions,
      "/insights": proxyOptions,
      "/auth": proxyOptions,
      "/emails": proxyOptions,
      "/integrations": proxyOptions
    }
  }
});
