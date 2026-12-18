import { offlineShell } from "./server/offlineShell.ts";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import { api } from "./server/api.ts";
export default defineConfig(({ mode }) => {
  Object.assign(process.env, loadEnv(mode, process.cwd(), "DATABASE_URL"));
  return {
    plugins: [
      react(),
      offlineShell(),
      {
        name: "room-api",
        configureServer(server) {
          server.middlewares.use(api);
        },
        configurePreviewServer(server) {
          server.middlewares.use(api);
        },
      },
    ],
  };
});
