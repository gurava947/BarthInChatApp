// "supabase" switches chats to the older Supabase-only mode (text chats and settings, no Node API).
// Every other build, including Vercel, talks to the INChat API server for all features.
// That mode writes messages as plain text, so a build made with encryption on (VITE_E2EE=1) never uses it.
export const isSupabaseChatMode = import.meta.env.VITE_CHAT_BACKEND === "supabase" && import.meta.env.VITE_E2EE !== "1";

export function supabaseChatTopic(userId: string, peerId: string) {
  const [first, second] = [userId, peerId].sort();
  return `chat:${first}:${second}`;
}
