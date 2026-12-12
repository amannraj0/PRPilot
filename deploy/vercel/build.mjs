// Produces .vercel/output (Vercel Build Output API v3): the static site plus one Node function for /api/*.
// Run after `npm run build:web` (npm run build:vercel does both).
import { build } from "esbuild";
import { cpSync, mkdirSync, rmSync, writeFileSync } from "node:fs";

const out = ".vercel/output";
const fn = `${out}/functions/api.func`;
rmSync(out, { recursive: true, force: true });
mkdirSync(fn, { recursive: true });
cpSync("web/dist", `${out}/static`, { recursive: true });

await build({
  entryPoints: ["deploy/vercel/handler.mts"],
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  outfile: `${fn}/index.mjs`,
  // Redis and the MCP SDK are not used by the web function.
  external: ["ioredis", "pg-native"],
  banner: { js: "import { createRequire as __cr } from 'module'; const require = __cr(import.meta.url);" },
  logLevel: "warning",
});
writeFileSync(`${fn}/package.json`, JSON.stringify({ type: "module" }));
writeFileSync(`${fn}/.vc-config.json`, JSON.stringify({ runtime: "nodejs22.x", handler: "index.mjs", launcherType: "Nodejs", maxDuration: 30, memory: 1024 }, null, 2));

const security = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
  "Content-Security-Policy": "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; form-action 'self' https://github.com; frame-ancestors 'none'; base-uri 'self'",
};
writeFileSync(`${out}/config.json`, JSON.stringify({
  version: 3,
  routes: [
    { src: "/assets/(.*)", headers: { "Cache-Control": "public, max-age=31536000, immutable", ...security }, continue: true },
    { src: "/(.*)", headers: security, continue: true },
    { handle: "filesystem" },
    { src: "/api/(.*)", dest: "/api?__path=$1" },
    { src: "/(.*)", dest: "/index.html" },
  ],
}, null, 2));
console.log("Vercel output ready in .vercel/output");
