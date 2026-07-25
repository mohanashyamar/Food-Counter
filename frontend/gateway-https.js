/**
 * HTTPS LAN gateway for PWA install testing (`npm run gateway:https`).
 * Serves `build/` over mkcert TLS and proxies `/api` → FastAPI (same-origin cookies).
 *
 * Prerequisites: run `npm run setup:lan-https` once (or after your LAN IP changes).
 * Phone must trust the mkcert root CA — open the printed CA URL over HTTP once.
 */
const https = require("https");
const http = require("http");
const fs = require("fs");
const path = require("path");
const os = require("os");
const { createProxyMiddleware } = require("http-proxy-middleware");

const PORT = Number(process.env.PORT || 3443);
const CA_PORT = Number(process.env.CA_PORT || 3444);
const API_TARGET = process.env.API_TARGET || "http://localhost:8001";
const BUILD = path.join(__dirname, "build");
const CERT_DIR = path.join(__dirname, "certs");
const CERT_FILE = path.join(CERT_DIR, "lan.pem");
const KEY_FILE = path.join(CERT_DIR, "lan-key.pem");
const ROOT_CA_FILE = path.join(CERT_DIR, "rootCA.pem");

const readLanIpv4 = () => {
  const nets = os.networkInterfaces();
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === "IPv4" && !net.internal && net.address.startsWith("192.168.")) {
        return net.address;
      }
    }
  }
  for (const entries of Object.values(nets)) {
    if (!entries) continue;
    for (const net of entries) {
      if (net.family === "IPv4" && !net.internal) return net.address;
    }
  }
  return "127.0.0.1";
};

if (!fs.existsSync(CERT_FILE) || !fs.existsSync(KEY_FILE)) {
  console.error(
    "Missing TLS certs. Run: npm run setup:lan-https\n" +
      `Expected: ${CERT_FILE} and ${KEY_FILE}`
  );
  process.exit(1);
}

if (!fs.existsSync(path.join(BUILD, "index.html"))) {
  console.error("Missing production build. Run: npm run build");
  process.exit(1);
}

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
    ".pem": "application/x-pem-file",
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
        "default-src 'self'; script-src 'self' https://assets.emergent.sh; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' https://ap.emergent.sh; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; publickey-credentials-get=(self); publickey-credentials-create=(self)",
    };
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

const handleAppRequest = (req, res) => {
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
};

const tls = {
  cert: fs.readFileSync(CERT_FILE),
  key: fs.readFileSync(KEY_FILE),
};

const lanIp = readLanIpv4();
const httpsServer = https.createServer(tls, handleAppRequest);

httpsServer.on("error", (err) => {
  console.error(`HTTPS listen failed on port ${PORT}:`, err.message);
  process.exit(1);
});

httpsServer.listen(PORT, "0.0.0.0", () => {
  console.log(`HTTPS SPA gateway on https://${lanIp}:${PORT} (also https://localhost:${PORT})`);
  console.log(`API proxy → ${API_TARGET}`);
  console.log("On Android Chrome: ⋮ → Install app (after trusting the mkcert CA below).");
});

if (fs.existsSync(ROOT_CA_FILE)) {
  // Cleartext on purpose: the phone cannot trust HTTPS until this CA is installed.
  // Serves only rootCA.pem, LAN-bound, with a tiny per-IP rate limit.
  const caHits = new Map();
  const CA_WINDOW_MS = 60_000;
  const CA_MAX_HITS = 10;
  const allowCaDownload = (ip) => {
    const now = Date.now();
    const entry = caHits.get(ip);
    if (!entry || now - entry.windowStart > CA_WINDOW_MS) {
      caHits.set(ip, { windowStart: now, count: 1 });
      return true;
    }
    if (entry.count >= CA_MAX_HITS) return false;
    entry.count += 1;
    return true;
  };
  const caPem = fs.readFileSync(ROOT_CA_FILE);
  const caServer = http.createServer((req, res) => {
    const clientIp = req.socket.remoteAddress || "unknown";
    if (!allowCaDownload(clientIp)) {
      res.writeHead(429, { Connection: "close" });
      res.end("Too many requests");
      return;
    }
    const urlPath = (req.url || "/").split("?")[0];
    if (req.method === "GET" && (urlPath === "/" || urlPath === "/rootCA.pem")) {
      res.writeHead(200, {
        "Content-Type": "application/x-pem-file",
        "Content-Disposition": 'attachment; filename="mkcert-rootCA.pem"',
        "Content-Length": String(caPem.length),
        Connection: "close",
        "Cache-Control": "no-store",
      });
      res.end(caPem);
      return;
    }
    res.writeHead(404, { Connection: "close" });
    res.end("Not found. Use /rootCA.pem");
  });
  caServer.listen(CA_PORT, "0.0.0.0", () => {
    console.log("");
    console.log("Trust this CA on your phone (one-time):");
    console.log(`  1. On phone Wi‑Fi, open http://${lanIp}:${CA_PORT}/rootCA.pem`);
    console.log("  2. Android: Settings → Security → Install a certificate → CA certificate");
    console.log("  3. iOS: open the file → Settings → Profile Downloaded → Install, then");
    console.log("     Settings → General → About → Certificate Trust Settings → enable mkcert");
    console.log(`  4. Then open https://${lanIp}:${PORT}`);
  });
} else {
  console.warn(`No ${ROOT_CA_FILE} — phone will show a certificate warning until you re-run setup:lan-https`);
}
