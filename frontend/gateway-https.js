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
        "default-src 'self'; script-src 'self' https://assets.emergent.sh https://ap.emergent.sh; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com data:; img-src 'self' data: blob:; connect-src 'self' https://ap.emergent.sh; worker-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; publickey-credentials-get=(self); publickey-credentials-create=(self)",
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
const lanHost = `${lanIp}.nip.io`;
const httpsServer = https.createServer(tls, handleAppRequest);

httpsServer.on("error", (err) => {
  console.error(`HTTPS listen failed on port ${PORT}:`, err.message);
  process.exit(1);
});

httpsServer.listen(PORT, "0.0.0.0", () => {
  console.log(`HTTPS SPA gateway on https://${lanHost}:${PORT}`);
  console.log(`Also: https://${lanIp}:${PORT} and https://localhost:${PORT}`);
  console.log(`API proxy → ${API_TARGET}`);
  console.log("Passkeys / biometrics: use the .nip.io URL (valid WebAuthn RP ID).");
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
  const installHtml = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Install mkcert CA</title>
  <style>
    body { font-family: system-ui, sans-serif; max-width: 36rem; margin: 2rem auto; padding: 0 1rem; line-height: 1.45; }
    code { background: #f3f4f6; padding: 0.1rem 0.35rem; border-radius: 4px; word-break: break-all; }
    a.btn { display: inline-block; margin: 0.5rem 0.5rem 0.5rem 0; padding: 0.75rem 1rem; background: #003763; color: #fff; text-decoration: none; border-radius: 6px; }
    .warn { background: #fff7ed; border-left: 4px solid #ea580c; padding: 0.75rem 1rem; margin: 1rem 0; }
  </style>
</head>
<body>
  <h1>Trust this development CA</h1>
  <p class="warn"><strong>Must be a CA certificate</strong> — not “VPN &amp; app user certificate”. Chrome only trusts CA installs for HTTPS.</p>
  <p>
    <a class="btn" href="/rootCA.crt">Download CA (.crt)</a>
    <a class="btn" href="/rootCA.pem">Download CA (.pem)</a>
  </p>
  <h2>Android</h2>
  <ol>
    <li>Download the <strong>.crt</strong> file above.</li>
    <li>Settings → Security → Encryption &amp; credentials → <strong>Install a certificate</strong> → <strong>CA certificate</strong>.</li>
    <li>Confirm the warning, select the downloaded file, name it <code>mkcert</code>.</li>
    <li>Open <a href="https://${lanHost}:${PORT}/">https://${lanHost}:${PORT}/</a> (not port 3010).</li>
  </ol>
  <h2>iPhone</h2>
  <ol>
    <li>Download in Safari, then Settings → Profile Downloaded → Install.</li>
    <li>Settings → General → About → <strong>Certificate Trust Settings</strong> → enable mkcert.</li>
    <li>Open <a href="https://${lanHost}:${PORT}/">https://${lanHost}:${PORT}/</a>.</li>
  </ol>
  <p>Still “Not secure”? You are on HTTP, or the cert was installed as VPN/user (reinstall as <strong>CA</strong>), or iOS trust toggle is off.</p>
</body>
</html>`;
  const caServer = http.createServer((req, res) => {
    const clientIp = req.socket.remoteAddress || "unknown";
    if (!allowCaDownload(clientIp)) {
      res.writeHead(429, { Connection: "close" });
      res.end("Too many requests");
      return;
    }
    const urlPath = (req.url || "/").split("?")[0];
    if (req.method === "GET" && urlPath === "/") {
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        Connection: "close",
      });
      res.end(installHtml);
      return;
    }
    if (req.method === "GET" && (urlPath === "/rootCA.pem" || urlPath === "/rootCA.crt")) {
      const asCrt = urlPath.endsWith(".crt");
      res.writeHead(200, {
        "Content-Type": asCrt ? "application/x-x509-ca-cert" : "application/x-pem-file",
        "Content-Disposition": `attachment; filename="mkcert-rootCA.${asCrt ? "crt" : "pem"}"`,
        "Content-Length": String(caPem.length),
        Connection: "close",
        "Cache-Control": "no-store",
      });
      res.end(caPem);
      return;
    }
    res.writeHead(404, { Connection: "close" });
    res.end("Not found. Open / for install steps.");
  });
  caServer.listen(CA_PORT, "0.0.0.0", () => {
    console.log("");
    console.log("Trust this CA on your phone (one-time):");
    console.log(`  1. On phone Wi‑Fi, open http://${lanIp}:${CA_PORT}/`);
    console.log("  2. Android: download .crt → Install a certificate → CA certificate (not VPN/user)");
    console.log("  3. iOS: install profile, then Certificate Trust Settings → enable mkcert");
    console.log(`  4. Then open https://${lanHost}:${PORT}  (required for Face ID / fingerprint)`);
    console.log(`     Do not use http://${lanIp}:3010 — browsers block biometrics there.`);
  });
} else {
  console.warn(`No ${ROOT_CA_FILE} — phone will show a certificate warning until you re-run setup:lan-https`);
}
