import { getServerSupabase, supabaseUnavailable } from '@/lib/serverSupabase';
import { NextResponse } from 'next/server';

const SUBJECTS = new Set(['qh','aa','fik','ski','pp','bindo','ba','mtk','ipas','ipa','ips','pjok','seni_sbdp','bing','aswaj','b_jawa','btq']);
const SUBJECT_KEYS = [...SUBJECTS];

async function getAdmin(request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const supabase = getServerSupabase();
  if (!supabase) return { error: supabaseUnavailable() };
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { data: profile } = await supabase.from('master_user').select('user_id,id_user,nama,role,status_aktif').eq('user_id', user.id).single();
  if (profile?.role !== 'Admin' || profile.status_aktif !== 'Aktif') return { error: NextResponse.json({ error: 'Hanya Admin aktif yang diizinkan.' }, { status: 403 }) };
  return { user, profile, supabase };
}

export async function GET(request) {
  const auth = await getAdmin(request);
  if (auth.error) return auth.error;
  const { supabase } = auth;
  const studentId = new URL(request.url).searchParams.get('student_id');
  if (!studentId) return NextResponse.json({ error: 'student_id wajib diisi.' }, { status: 400 });
  const { data, error } = await supabase.from('student_grade_change_logs').select('*').eq('student_id', studentId).order('changed_at', { ascending: false }).limit(300);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  return NextResponse.json({ logs: data || [], subjects: SUBJECT_KEYS });
}

export async function POST(request) {
  const auth = await getAdmin(request);
  if (auth.error) return auth.error;
  const { supabase } = auth;
  try {
    const body = await request.json();
    const { rows, note = '', source = 'edit' } = body;
    if (source === 'impor') return NextResponse.json({ error: 'Gunakan endpoint impor global /api/nilai-rapor/import.' }, { status: 400 });
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 1000 || !['edit','impor'].includes(source)) {
      return NextResponse.json({ error: 'Data perubahan tidak valid.' }, { status: 400 });
    }
    const groups = new Map();
    for (const row of rows) {
      const studentId = String(row.student_id || '').trim();
      const year = String(row.tahun_ajaran || '').trim();
      const semester = Number(row.semester_kode);
      const subject = String(row.subject || '');
      const value = row.value === '' || row.value === null || row.value === undefined ? null : Number(row.value);
      if (!studentId || !/^\d{4}\/\d{4}$/.test(year) || ![1,2].includes(semester) || !SUBJECTS.has(subject) || (value !== null && (!Number.isFinite(value) || value < 0 || value > 100))) {
        return NextResponse.json({ error: `Baris tidak valid untuk ${studentId || 'siswa tanpa ID'}, ${year}.` }, { status: 400 });
      }
      const key = `${studentId}|${year}|${semester}`;
      if (!groups.has(key)) groups.set(key, { studentId, year, semester, changes: [] });
      groups.get(key).changes.push({ subject, value });
    }
    const studentIds = [...new Set([...groups.values()].map(({ studentId }) => studentId))];
    const { data: students, error: studentError } = await supabase.from('students').select('student_id').in('student_id', studentIds);
    if (studentError) throw studentError;
    if ((students || []).length !== studentIds.length) return NextResponse.json({ error: 'Ada student_id yang tidak ditemukan.' }, { status: 400 });
    const { data: existingGrades, error: gradeError } = await supabase.from('student_semester_grades').select('student_id,tahun_ajaran,semester_kode').in('student_id', studentIds);
    if (gradeError) throw gradeError;
    const available = new Set((existingGrades || []).map((grade) => `${grade.student_id}|${grade.tahun_ajaran}|${grade.semester_kode}`));
    for (const key of groups.keys()) if (!available.has(key)) return NextResponse.json({ error: `Rekaman semester tidak ditemukan: ${key.replaceAll('|', ' · ')}` }, { status: 400 });
    const results = [];
    for (const group of groups.values()) {
      const { data, error } = await supabase.rpc('apply_student_grade_changes', {
        p_access_token: (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim(),
        p_actor_user_id: auth.user.id,
        p_actor_id_user: auth.profile.id_user,
        p_actor_name: auth.profile.nama,
        p_student_id: group.studentId,
        p_tahun_ajaran: group.year,
        p_semester_kode: group.semester,
        p_changes: group.changes,
        p_source: source,
        p_note: String(note).slice(0, 500),
      });
      if (error) throw error;
      results.push(data);
    }
    return NextResponse.json({ ok: true, records: results.length, changed: results.reduce((sum, item) => sum + (item.changed || 0), 0) });
  } catch (error) {
    console.error('[nilai-rapor/changes]', error);
    return NextResponse.json({ error: error.message || 'Gagal menyimpan nilai.' }, { status: 400 });
  }
}