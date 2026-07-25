const { createProxyMiddleware } = require("http-proxy-middleware");

/**
 * CRA dev proxy: keep session cookies first-party on the frontend origin.
 * Mirrors production gateway (`gateway.js`) behavior for `/api`.
 */
module.exports = function setupProxy(app) {
  app.use(
    "/api",
    createProxyMiddleware({
      target: process.env.API_TARGET || "http://localhost:8001",
      changeOrigin: true,
    }),
  );
};
