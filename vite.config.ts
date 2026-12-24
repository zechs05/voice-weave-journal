import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";
import { mcpPlugin } from "@lovable.dev/mcp-js/stacks/supabase/vite";

export default defineConfig(({ mode }) => ({
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [react(), mode === "development" && componentTagger(), mcpPlugin()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes("node_modules")) return;

          if (/\/node_modules\/(react|react-dom|scheduler)\//.test(id)) return "framework";
          if (/\/node_modules\/(framer-motion|motion-dom|motion-utils)\//.test(id)) return "motion";
          if (/\/node_modules\/(recharts|d3-[^/]+|victory-vendor)\//.test(id)) return "charts";
          if (/\/node_modules\/@supabase\//.test(id)) return "supabase";
          if (/\/node_modules\/(jspdf|html2canvas|canvg|dompurify|raf|rgbcolor|stackblur-canvas)\//.test(id)) return "pdf";
          if (/\/node_modules\/@radix-ui\//.test(id)) return "radix";
        },
      },
    },
  },
}));
