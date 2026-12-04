import { NextResponse } from 'next/server';
import { supabase } from '@/lib/supabase';

export async function GET() {
  const today = new Date().toISOString().split('T')[0];
  const { data, error } = await supabase.rpc('get_rekap_absensi_nfc', {
    p_tgl_mulai: today,
    p_tgl_akhir: today,
    p_id_user: null,
  });
  return NextResponse.json(error ? { error: error.message } : data);
}
