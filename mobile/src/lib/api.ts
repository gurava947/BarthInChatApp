import { Platform } from "react-native";
import type { Session } from "@supabase/supabase-js";

export function getApiBaseUrl() {
  const configuredUrl = process.env.EXPO_PUBLIC_API_URL?.trim();
  const origin = configuredUrl || (
    Platform.OS === "android"
      ? "http://10.0.2.2:3005"
      : "http://localhost:3005"
  );

  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new Error("EXPO_PUBLIC_API_URL must be an absolute http:// or https:// URL.");
  }

  if ((url.protocol !== "http:" && url.protocol !== "https:") || url.username || url.password || url.search || url.hash) {
    throw new Error("EXPO_PUBLIC_API_URL must be an absolute http:// or https:// URL without credentials or query parameters.");
  }

  const path = url.pathname.replace(/\/+$/, "");
  const apiPath = path.endsWith("/api") ? path : `${path}/api`;
  return `${url.origin}${apiPath}`;
}

export async function apiRequest<T>(
  session: Session,
  path: string,
  init: RequestInit = {},
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${session.access_token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");

  let response: Response;
  try {
    response = await fetch(`${getApiBaseUrl()}${path}`, { ...init, headers });
  } catch {
    throw new Error("Cannot reach the INChat API. Check the server and EXPO_PUBLIC_API_URL.");
  }

  let result: (T & { error?: string }) | undefined;
  try {
    result = await response.json() as T & { error?: string };
  } catch {
    throw new Error(`The INChat API returned an invalid response (${response.status}).`);
  }

  if (!response.ok) throw new Error(result.error ?? `INChat API request failed (${response.status}).`);
  if (!result) throw new Error("The INChat API returned an empty response.");
  return result;
}
