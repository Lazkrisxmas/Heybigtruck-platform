import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: "client",
  plugins: [react()],
  build: { outDir: "../dist", emptyOutDir: true,
    // W1-W8: the public waitlist page is its own small bundle, so it can be served outside the demo lock.
    rollupOptions: { input: { app: here("client/index.html"), waitlist: here("client/waitlist.html"), policy: here("client/policy.html") } } },
});
