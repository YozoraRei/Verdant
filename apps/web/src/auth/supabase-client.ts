import { createClient, type SupabaseClient } from "@supabase/supabase-js";

/** Supabase client built from build-time environment variables, or null when they are missing (sign-in is then reported as unavailable). */
function create(): SupabaseClient | null {
  const url = import.meta.env.VITE_SUPABASE_URL?.trim();
  const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim();
  if (!url || !key) return null;
  return createClient(url, key, {
    auth: {
      flowType: "pkce",            // authorization-code flow with PKCE; the browser never receives tokens in the URL
      persistSession: true,        // keeps the session across reloads
      autoRefreshToken: true,      // refreshes the access token before it expires
      detectSessionInUrl: true,    // completes the OAuth callback (?code=...)
    },
  });
}

export const supabase = create();
