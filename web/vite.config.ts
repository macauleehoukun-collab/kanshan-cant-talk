import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    host: true, // 同一 Wi-Fi 下手机也能打开，方便真机看
    // 另一个会话测试时用 KS_API 指到自己的 api（比如 8002），平常还是 8000
    proxy: { "/api": (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env.KS_API || "http://127.0.0.1:8000" },
  },
});
