import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";
import type { Plugin } from "vite";
import { themeById, themeVariables } from "./src/theme/themes.ts";

/**
 * The sign-in library loads only when this device may hold a sign-in (App.tsx, mayBeSignedIn). The page names its file
 * in a meta tag, so boot.js can ask for it next to the app's own file in that case, and not after it.
 */
const nameSignInFile = (): Plugin => ({
  name: "inchat-sign-in-file",
  apply: "build",
  transformIndexHtml: {
    order: "post",
    handler(html, context) {
      const chunk = Object.values(context.bundle ?? {}).find((item) => item.type === "chunk" && /[\\/]src[\\/]services[\\/]supabase\.ts$/.test(item.facadeModuleId ?? ""));
      if (!chunk) return html;
      return [{ tag: "meta", attrs: { name: "inchat-sign-in", content: `/${chunk.fileName}` }, injectTo: "head-prepend" }];
    },
  },
});

/** The install page is painted in the app's own day and night colours before any of its scripts has run. */
const paintInstallPage = (): Plugin => ({
  name: "inchat-install-colours",
  transformIndexHtml: {
    order: "pre",
    handler(_html, context) {
      if (!/[\\/]get[\\/]index\.html$/.test(context.filename)) return;
      const rules = (night: boolean) => Object.entries(themeVariables(themeById("normal"), night)).map(([name, value]) => `${name}:${value}`).join(";");
      return [{ tag: "style", children: `:root{${rules(false)}}:root.theme-dark{${rules(true)}}`, injectTo: "head-prepend" }];
    },
  },
});

// Hosts such as Vercel are often set up with Next.js-style or plain names for the Supabase
// settings. Accept the common names, but pass only these two public values to the browser.
const supabaseUrlNames = ["VITE_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_URL", "SUPABASE_URL"];
const supabaseKeyNames = [
  "VITE_SUPABASE_PUBLISHABLE_KEY",
  "VITE_SUPABASE_ANON_KEY",
  "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
  "NEXT_PUBLIC_SUPABASE_ANON_KEY",
  "SUPABASE_PUBLISHABLE_KEY",
  "SUPABASE_ANON_KEY",
];

/** True for keys that must never reach a browser: new "sb_secret_" keys and service_role JWTs. */
function isSecretSupabaseKey(key: string) {
  if (key.startsWith("sb_secret_")) return true;
  const payload = key.split(".")[1];
  if (!payload) return false;
  try {
    return JSON.parse(Buffer.from(payload, "base64url").toString("utf8")).role === "service_role";
  } catch {
    return false;
  }
}

export default defineConfig(({ mode }) => {
  // The empty prefix reads every variable from the .env files and the shell, so all the names above work.
  const env = loadEnv(mode, process.cwd(), "");
  const pick = (names: string[]) => names.map((name) => env[name]?.trim()).find(Boolean);
  const supabaseUrl = pick(supabaseUrlNames);
  const supabaseKey = pick(supabaseKeyNames);
  if (supabaseKey && isSecretSupabaseKey(supabaseKey)) {
    throw new Error("The Supabase key for the app is a secret (service_role) key. Use the publishable or anon key; the secret key must never be sent to browsers.");
  }

  // The version shown in Settings is the one in package.json.
  const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8"));
  const define: Record<string, string> = { "import.meta.env.VITE_APP_VERSION": JSON.stringify(version) };
  // Groups are out of the app unless this is set, here and for the server (groups.mjs).
  define["import.meta.env.VITE_GROUPS"] = JSON.stringify(env.INCHAT_GROUPS === "1" ? "1" : "");
  if (supabaseUrl) define["import.meta.env.VITE_SUPABASE_URL"] = JSON.stringify(supabaseUrl);
  if (supabaseKey) define["import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY"] = JSON.stringify(supabaseKey);

  return {
    plugins: [react(), nameSignInFile(), paintInstallPage()],
    define,
    // Not "assets": until 1.13.1 a missing file there was answered with something else to be kept for a year, and phones
    // that asked at the wrong moment still hold that answer under the name of a real file.
    // Two pages: the app, and the page that puts it on a phone (/get).
    build: { assetsDir: "app", rolldownOptions: { input: ["index.html", "get/index.html"].map((page) => fileURLToPath(new URL(page, import.meta.url))) } },
    // The encryption library runs in a module worker and finds its .wasm file next to itself.
    worker: { format: "es" },
    optimizeDeps: { exclude: ["@matrix-org/matrix-sdk-crypto-wasm"] },
    server: {
      host: "0.0.0.0",
      port: 3001,
      strictPort: true,
      allowedHosts: true,
      proxy: {
        "/api": { target: "http://127.0.0.1:3005", changeOrigin: true },
        "/socket.io": { target: "http://127.0.0.1:3005", changeOrigin: true, ws: true },
      },
    },
  };
});
