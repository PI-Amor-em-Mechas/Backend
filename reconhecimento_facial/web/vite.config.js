import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// O build vai para dentro do Flask, que serve a tela na mesma porta (5000).
export default defineConfig({
  base: "/static/app/",
  plugins: [react()],
  build: { outDir: "../src/static/app", emptyOutDir: true },
});
