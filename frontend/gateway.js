/**
 * Same-origin gateway for production-like static builds (`npm run gateway`).
 * Serves `build/` and proxies `/api` → FastAPI so session cookies stay first-party.
 *
 * Prod nginx equivalent:
 *   location /api/ { proxy_pass http://127.0.0.1:8001/api/; }
 *   location / { try_files $uri /index.html; }
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { createProxyMiddleware } = require("http-proxy-middleware");

const PORT = Number(process.env.PORT || 3010);
const API_TARGET = process.env.API_TARGET || "http://localhost:8001";
const BUILD = path.join(__dirname, "build");

const apiProxy = createProxyMiddleware({
  target: API_TARGET,
  changeOrigin: true,
});

const contentType = (filePath) => {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    ".html": "text/html; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".png": "image/png",
    ".svg": "image/svg+xml",
    ".ico": "image/x-icon",
    ".txt": "text/plain",
    ".woff2": "font/woff2",
  };
  return map[ext] || "application/octet-stream";
};

const sendFile = (res, filePath) => {
  fs.readFile(filePath, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }
    const isHtml = path.extname(filePath).toLowerCase() === ".html";
    const headers = {
      "Content-Type": contentType(filePath),
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "X-Frame-Options": "DENY",
      "Content-Security-Policy":
        "default-src 'self'; script-src 'self' https://assets.emergent.sh https://ap.emergent.sh; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' https://ap.emergent.sh; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; publickey-credentials-get=(self); publickey-credentials-create=(self)",
    };
    // Always revalidate HTML so a rebuild cannot leave the browser on a missing main.*.js hash.
    if (isHtml) {
      headers["Cache-Control"] = "no-cache, no-store, must-revalidate";
      headers.Pragma = "no-cache";
      headers.Expires = "0";
    } else {
      headers["Cache-Control"] = "public, max-age=31536000, immutable";
    }
    res.writeHead(200, headers);
    res.end(data);
  });
};

const server = http.createServer((req, res) => {
  if (req.url && req.url.startsWith("/api")) {
    return apiProxy(req, res, () => {
      res.writeHead(502);
      res.end("Bad gateway");
    });
  }
  const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
  const safe = path.normalize(urlPath).replace(/^(\.\.[/\\])+/, "");
  const candidate = path.join(BUILD, safe === path.sep ? "index.html" : safe);
  if (candidate.startsWith(BUILD) && fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
    return sendFile(res, candidate);
  }
  return sendFile(res, path.join(BUILD, "index.html"));
});

server.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`SPA gateway on http://localhost:${PORT} (api → ${API_TARGET})`);
});
