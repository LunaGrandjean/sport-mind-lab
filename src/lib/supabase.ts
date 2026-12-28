import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env["VITE_SUPABASE_URL"];
const key = import.meta.env["VITE_SUPABASE_PUBLISHABLE_KEY"];

export const isSupabaseConfigured = Boolean(url && key);
let client: SupabaseClient | undefined;

// Created in the browser only: an SSR request must never share a user's session.
export function getSupabase(): SupabaseClient {
  if (typeof window === "undefined") throw new Error("Connexion disponible dans le navigateur.");
  if (!isSupabaseConfigured) throw new Error("Configuration Supabase manquante.");
  client ??= createClient(url, key, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
  });
  return client;
}

export function createAccountClient(userId: string): SupabaseClient {
  return createClient(url, key, {
    // Bind every request to the account that mounted the store, including requests
    // finishing after sign-out or a cross-tab account switch.
    accessToken: async () => {
      const { data, error } = await getSupabase().auth.getSession();
      if (error || data.session?.user.id !== userId) {
        throw new Error("Session expirée. Reconnecte-toi pour enregistrer tes modifications.");
      }
      return data.session.access_token;
    },
  });
}
