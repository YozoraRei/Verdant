interface ImportMetaEnv {
  /** Supabase project URL (public). */
  readonly VITE_SUPABASE_URL?: string;
  /** Supabase publishable (anon) key (public by design; protected by Row Level Security). Never the service-role key. */
  readonly VITE_SUPABASE_PUBLISHABLE_KEY?: string;
  /** Where Supabase sends the browser after Google sign-in. Defaults to the current origin. */
  readonly VITE_AUTH_REDIRECT_URL?: string;
  /** Base URL of the FastAPI backend. Empty = same origin. */
  readonly VITE_API_BASE_URL?: string;
}
