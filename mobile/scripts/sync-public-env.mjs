import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectDirectory = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rootEnvPath = resolve(projectDirectory, "..", ".env.local");
const mobileEnvPath = resolve(projectDirectory, ".env.local");

function parseEnv(contents) {
  const values = new Map();
  for (const line of contents.split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match) continue;
    let value = match[2];
    if (
      value.length >= 2 &&
      ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'")))
    ) {
      value = value.slice(1, -1);
    }
    values.set(match[1], value);
  }
  return values;
}

let rootContents;
try {
  rootContents = await readFile(rootEnvPath, "utf8");
} catch (error) {
  if (error.code === "ENOENT") {
    throw new Error("Root .env.local is missing. Add the Supabase public config first.");
  }
  throw error;
}

const rootValues = parseEnv(rootContents);
const supabaseUrl = rootValues.get("VITE_SUPABASE_URL");
const publishableKey = rootValues.get("VITE_SUPABASE_PUBLISHABLE_KEY");
if (!supabaseUrl || !publishableKey) {
  throw new Error("Root .env.local must define VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.");
}

let mobileValues = new Map();
try {
  mobileValues = parseEnv(await readFile(mobileEnvPath, "utf8"));
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}

const allowedNames = new Set([
  "EXPO_PUBLIC_API_URL",
  "EXPO_PUBLIC_SUPABASE_URL",
  "EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY",
]);
for (const name of mobileValues.keys()) {
  if (!allowedNames.has(name)) {
    throw new Error("mobile/.env.local contains custom settings; merge the Supabase public values manually.");
  }
}

const output = [
  `EXPO_PUBLIC_SUPABASE_URL=${supabaseUrl}`,
  `EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY=${publishableKey}`,
];
const apiUrl = mobileValues.get("EXPO_PUBLIC_API_URL");
if (apiUrl) output.push(`EXPO_PUBLIC_API_URL=${apiUrl}`);
await writeFile(mobileEnvPath, `${output.join("\n")}\n`, "utf8");
console.log("Synced Supabase URL and publishable key to mobile/.env.local; values were not printed.");
