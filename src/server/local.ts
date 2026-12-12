/**
 * Local / self-hosted server: the API plus the built website, and an
 * optional in-process worker (WORKER=inline) for single-box setups.
 *
 *   npm start            # http://localhost:8787
 */
import http from "node:http";
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { handle } from "./api.ts";

const PORT = Number(process.env.PORT ?? 8787);
const WEB = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../web/dist");
const TYPES: Record<string, string> = { ".html": "text/html; charset=utf-8", ".js": "text/javascript", ".css": "text/css", ".svg": "image/svg+xml", ".png": "image/png", ".json": "application/json", ".woff2": "font/woff2", ".ico": "image/x-icon", ".webp": "image/webp", ".gif": "image/gif" };

async function serveStatic(urlPath: string, res: http.ServerResponse) {
  let file = path.join(WEB, decodeURIComponent(urlPath));
  if (!file.startsWith(WEB) || !existsSync(file) || (await fs.stat(file)).isDirectory()) file = path.join(WEB, "index.html");
  if (!existsSync(file)) { res.writeHead(404).end("web/dist not built: run npm run build:web"); return; }
  res.writeHead(200, { "content-type": TYPES[path.extname(file)] ?? "application/octet-stream" });
  res.end(await fs.readFile(file));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", `http://${req.headers.host}`);
  if (!url.pathname.startsWith("/api/")) return serveStatic(url.pathname, res);
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const out = await handle({ method: req.method ?? "GET", path: url.pathname, query: url.searchParams, headers: req.headers as Record<string, string>, body: Buffer.concat(chunks).toString("utf8") });
  res.writeHead(out.status, out.headers);
  res.end(out.body);
});

server.listen(PORT, () => console.log(`PR Pilot listening on http://localhost:${PORT}`));

if (process.env.WORKER === "inline") {
  const { getQueue } = await import("../queue/index.ts");
  const { processJob } = await import("../worker/process.ts");
  const q = await getQueue();
  (async function loop() {
    for (;;) {
      const job = await q.claim("inline", 3000).catch(() => null);
      if (!job) { await new Promise((r) => setTimeout(r, 2000)); continue; }
      try { await processJob(job); await q.complete(job); } catch (e) { await q.fail(job, String(e)); console.error(e); }
    }
  })();
}
