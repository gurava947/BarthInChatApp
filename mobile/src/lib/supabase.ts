import "react-native-url-polyfill/auto";

import * as SecureStore from "expo-secure-store";
import { createClient } from "@supabase/supabase-js";
import { Platform } from "react-native";

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL?.trim();
const supabasePublishableKey = process.env.EXPO_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

export const supabaseConfigurationError =
  !supabaseUrl || !supabasePublishableKey
    ? "Supabase is not configured. Run npm run env:sync from mobile/ and restart Expo."
    : null;

const inMemoryStorage = new Map<string, string>();
const webStorage = {
  getItem: async (key: string) => inMemoryStorage.get(key) ?? null,
  setItem: async (key: string, value: string) => {
    inMemoryStorage.set(key, value);
  },
  removeItem: async (key: string) => {
    inMemoryStorage.delete(key);
  },
};

const secureStorage = {
  getItem: (key: string) => SecureStore.getItemAsync(key),
  setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
  removeItem: (key: string) => SecureStore.deleteItemAsync(key),
};

export const supabase =
  supabaseUrl && supabasePublishableKey
    ? createClient(supabaseUrl, supabasePublishableKey, {
        auth: {
          autoRefreshToken: true,
          detectSessionInUrl: false,
          persistSession: true,
          storage: Platform.OS === "web" ? webStorage : secureStorage,
        },
      })
    : null;
