import axios from "axios";

const CSRF_COOKIE = "csrf_token";
const UNSAFE_METHODS = new Set(["post", "put", "patch", "delete"]);

/** Read the double-submit CSRF cookie (readable; session cookie is httpOnly). */
export function readCsrfToken() {
  if (typeof document === "undefined") return "";
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith(`${CSRF_COOKIE}=`));
  if (!match) return "";
  return decodeURIComponent(match.slice(CSRF_COOKIE.length + 1));
}

const rawBase = (process.env.REACT_APP_BACKEND_URL || "").replace(/\/$/, "");
const baseURL = rawBase ? `${rawBase}/api` : "/api";

const client = axios.create({
  baseURL,
  withCredentials: true,
  headers: { "Content-Type": "application/json" },
});

client.interceptors.request.use((config) => {
  const method = (config.method || "get").toLowerCase();
  if (UNSAFE_METHODS.has(method)) {
    const csrf = readCsrfToken();
    if (csrf) {
      config.headers = config.headers || {};
      config.headers["X-CSRF-Token"] = csrf;
    }
  }
  return config;
});

export default client;
