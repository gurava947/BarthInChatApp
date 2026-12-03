export const isSupabaseChatMode = import.meta.env.VITE_CHAT_BACKEND === "supabase"
  || (import.meta.env.PROD && import.meta.env.VITE_CHAT_BACKEND !== "sqlite");

export function supabaseChatTopic(userId: string, peerId: string) {
  const [first, second] = [userId, peerId].sort();
  return `chat:${first}:${second}`;
}
