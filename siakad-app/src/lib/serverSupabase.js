import 'server-only';
import { createClient } from '@supabase/supabase-js';

export function getServerSupabase({ allowAnon = false } = {}) {
  const {
    NEXT_PUBLIC_SUPABASE_URL: url,
    SUPABASE_SERVICE_ROLE_KEY: serviceKey,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: anonKey,
  } = process.env;
  const key = serviceKey?.trim() || (allowAnon ? anonKey?.trim() : undefined);

  if (!url?.trim() || !key) return null;

  try {
    return createClient(url.trim(), key);
  } catch {
    console.error('Konfigurasi Supabase server tidak valid.');
    return null;
  }
}

export function supabaseUnavailable() {
  return Response.json({ error: 'Konfigurasi Supabase belum tersedia.' }, { status: 503 });
}
