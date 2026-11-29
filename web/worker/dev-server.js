import { createReadStream } from "node:fs";
import { access, stat } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import worker from "./src/index.js";
import { createMemoryStore } from "./src/store.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../pwa");
const port = Number(process.env.PORT || 8787);
const store = createMemoryStore();

function currentEnv() {
  return {
    SESSION_SECRET: process.env.SESSION_SECRET || "dev-only-secret-change-me",
    ALLOW_MEMORY_STORE: "1",
    ACADEMIC_BASE: process.env.ACADEMIC_BASE || "https://jwgl.zznu.edu.cn/jwglxt/",
    RATE_LIMIT: process.env.RATE_LIMIT || "1",
    store,
  };
}

const types = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".json": "application/json; charset=utf-8",
};

function readRequest(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on("data", (chunk) => chunks.push(chunk));
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

async function serveStatic(url, res) {
  const requested = decodeURIComponent(url.pathname);
  const relative = requested === "/" ? "index.html" : requested.replace(/^\/+/, "");
  const file = path.resolve(root, relative);
  if (!file.startsWith(root)) {
    res.writeHead(403);
    res.end("forbidden");
    return;
  }
  try {
    await access(file);
    const info = await stat(file);
    if (!info.isFile()) throw new Error("not a file");
    res.writeHead(200, { "Content-Type": types[path.extname(file)] || "application/octet-stream", "Cache-Control": "no-cache" });
    createReadStream(file).pipe(res);
  } catch {
    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    createReadStream(path.join(root, "index.html")).pipe(res);
  }
}

export function startDevServer() {
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://127.0.0.1:${port}`);
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/calendar/")) {
      const body = req.method === "GET" || req.method === "HEAD" ? undefined : await readRequest(req);
      const headers = new Headers();
      for (const [key, value] of Object.entries(req.headers)) {
        if (value == null) continue;
        headers.set(key, Array.isArray(value) ? value.join(", ") : value);
      }
      const response = await worker.fetch(new Request(url, { method: req.method, headers, body }), currentEnv());
      const bytes = Buffer.from(await response.arrayBuffer());
      const out = {};
      response.headers.forEach((value, key) => {
        out[key] = value;
      });
      res.writeHead(response.status, out);
      res.end(bytes);
      return;
    }
    await serveStatic(url, res);
  });
  server.listen(port, "127.0.0.1");
  return server;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  startDevServer();
  console.log(`泥石开发服务 http://127.0.0.1:${port}`);
  if (!process.env.SESSION_SECRET) console.log("当前使用本地开发密钥，不要把它部署到线上。");
}
