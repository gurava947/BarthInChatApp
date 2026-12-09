// "supabase" switches chats to the older Supabase-only mode (text chats and settings, no Node API).
// Every other build, including Vercel, talks to the INChat API server for all features.
export const isSupabaseChatMode = import.meta.env.VITE_CHAT_BACKEND === "supabase";

export function supabaseChatTopic(userId: string, peerId: string) {
  const [first, second] = [userId, peerId].sort();
  return `chat:${first}:${second}`;
}
