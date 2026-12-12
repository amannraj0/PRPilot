// Vercel adapter: runs the framework-free API handler inside a Vercel Node function.
// Bundled into .vercel/output/functions/api.func/index.mjs by deploy/vercel/build.mjs.
import type { IncomingMessage, ServerResponse } from "node:http";
import { handle } from "../../src/server/api.ts";

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", "http://localhost");
  // The route rewrite passes the original path in ?__path=…
  const sub = url.searchParams.get("__path");
  url.searchParams.delete("__path");
  const path = sub !== null ? `/api/${sub}` : url.pathname;
  const chunks: Buffer[] = [];
  for await (const c of req) chunks.push(c as Buffer);
  const out = await handle({
    method: req.method ?? "GET",
    path,
    query: url.searchParams,
    headers: req.headers as Record<string, string>,
    body: Buffer.concat(chunks).toString("utf8"),
  });
  res.writeHead(out.status, out.headers);
  res.end(out.body);
}
