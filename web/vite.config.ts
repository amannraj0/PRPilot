import react from "@vitejs/plugin-react";
import tailwind from "@tailwindcss/vite";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));

/** `npm run dev:web` serves /api/* with the real handler, so the site runs against local data. */
function localApi(): Plugin {
  return {
    name: "prpilot-local-api",
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        if (!req.url?.startsWith("/api/")) return next();
        try {
          const { handle } = await server.ssrLoadModule("/../src/server/api.ts");
          const url = new URL(req.url, "http://localhost");
          const chunks: Buffer[] = [];
          for await (const c of req) chunks.push(c as Buffer);
          const out = await handle({ method: req.method ?? "GET", path: url.pathname, query: url.searchParams, headers: req.headers, body: Buffer.concat(chunks).toString("utf8") });
          res.writeHead(out.status, out.headers);
          res.end(out.body);
        } catch (e) {
          next(e);
        }
      });
    },
  };
}

export default defineConfig({
  root,
  plugins: [react(), tailwind(), localApi()],
  server: { fs: { allow: [".."] } },
  build: { outDir: "dist", emptyOutDir: true, target: "es2022" },
});
