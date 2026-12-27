// What a page of INChat may load and run. No inline scripts and nobody else's scripts: one injected script could read every
// open chat. Vercel serves the page itself, so the same words stand in vercel.json; tests/csp.test.mjs keeps the two alike.
const storage = "https://*.supabase.co https://*.amazonaws.com https://*.r2.cloudflarestorage.com https://*.vercel-storage.com";
export const contentSecurityPolicy = [
  "default-src 'none'",
  // 'wasm-unsafe-eval' lets the encryption library start; it does not let text be run as a script.
  "script-src 'self' 'wasm-unsafe-eval'",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' data: blob: https:",
  `media-src 'self' data: blob: ${storage} https://*.giphy.com`,
  `connect-src 'self' data: blob: wss://*.supabase.co ${storage} https://vercel.com https://*.giphy.com`,
  "frame-src https:",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
