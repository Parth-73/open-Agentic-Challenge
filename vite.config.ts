import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return undefined;
          if (id.includes("@xyflow") || id.includes("dagre")) return "flow-vendor";
          if (
            /node_modules[/\\](react|react-dom|scheduler)[/\\]/.test(id)
          ) {
            return "react-vendor";
          }
          return undefined;
        },
      },
    },
  },
  server: {
    proxy: {
      "/nvidia-api": {
        target: "https://integrate.api.nvidia.com",
        changeOrigin: true,
        rewrite: (path) => path.replace(/^\/nvidia-api/, "/v1"),
      },
    },
  },
});
