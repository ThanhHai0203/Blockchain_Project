import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  server: { host: "127.0.0.1", port: 5173, strictPort: true, proxy: { "/api": "http://127.0.0.1:5000" } },
  build: {
    outDir: "../dist",
    emptyOutDir: true,
    rollupOptions: {
      input: {
        ui1: fileURLToPath(new URL("./ui1.html", import.meta.url)),
        ui2: fileURLToPath(new URL("./ui2.html", import.meta.url)),
      },
    },
  },
});
