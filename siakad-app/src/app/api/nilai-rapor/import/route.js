import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';

const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
const SUBJECTS = new Set(['qh','aa','fik','ski','pp','bindo','ba','mtk','ipas','ipa','ips','pjok','seni_sbdp','bing','aswaj','b_jawa','btq']);

async function admin(request) {
  const token = (request.headers.get('authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { data: { user }, error } = await supabase.auth.getUser(token);
  if (error || !user) return { response: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
  const { data: profile } = await supabase.from('master_user').select('user_id,id_user,nama,role,status_aktif').eq('user_id', user.id).single();
  if (profile?.role !== 'Admin' || profile.status_aktif !== 'Aktif') return { response: NextResponse.json({ error: 'Hanya Admin aktif yang diizinkan.' }, { status: 403 }) };
  return { user, profile, token };
}

export async function POST(request) {
  const auth = await admin(request);
  if (auth.response) return auth.response;
  try {
    const body = await request.json();
    const { action, rows, tahun_ajaran: year, semester_kode: semester, kurikulum, note = '', overwrite = false } = body;
    if (!Array.isArray(rows) || rows.length < 1 || rows.length > 1000 || !/^\d{4}\/\d{4}$/.test(year || '') || ![1, 2].includes(Number(semester)) || !['K13', 'Kurikulum Merdeka'].includes(kurikulum)) return NextResponse.json({ error: 'Parameter atau jumlah baris tidak valid.' }, { status: 400 });
    const seen = new Set();
    const templateSubjects = new Set(Object.keys(rows[0]?.grades || {}));
    if (!templateSubjects.size || rows.some((row) => Object.keys(row.grades || {}).sort().join('|') !== [...templateSubjects].sort().join('|'))) return NextResponse.json({ error: 'Semua baris harus memakai kolom mapel yang sama dan memuat minimal satu mapel.' }, { status: 400 });
    const invalid = [];
    for (const [index, row] of rows.entries()) {
      const nisn = String(row.nisn || '').trim();
      const kelas = String(row.kelas || '').trim();
      if (!/^Kelas [1-6][AB]$/.test(kelas)) invalid.push({ row: index + 2, reason: 'Rombel wajib format Kelas 1A s.d. Kelas 6B' });
      if (!/^\d{10}$/.test(nisn) || seen.has(nisn)) invalid.push({ row: index + 2, reason: seen.has(nisn) ? 'NISN duplikat' : 'NISN harus 10 digit' });
      seen.add(nisn);
      const values = Object.entries(row.grades || {});
      if (!values.some(([, value]) => value !== null && value !== '')) invalid.push({ row: index + 2, reason: 'Minimal satu nilai mapel harus diisi' });
      for (const [subject, value] of values) if (!SUBJECTS.has(subject) || (value !== null && (!Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 100))) invalid.push({ row: index + 2, reason: `Nilai/mapel tidak valid: ${subject}` });
    }
    if (invalid.length) return NextResponse.json({ error: 'Workbook berisi data tidak valid.', invalid: invalid.slice(0, 100) }, { status: 400 });

    const nisns = rows.map((row) => String(row.nisn).trim());
    const { data: students, error: studentError } = await supabase.from('students').select('student_id,nisn,nama_siswa,kelas_2026_2027,status_2026_2027').in('nisn', nisns);
    if (studentError) throw studentError;
    const studentByNisn = new Map((students || []).map((student) => [student.nisn, student]));
    const { data: grades, error: gradeError } = await supabase.from('student_semester_grades').select('student_id,nisn,tahun_ajaran,semester_kode,kurikulum').in('nisn', nisns).eq('tahun_ajaran', year).eq('semester_kode', Number(semester));
    if (gradeError) throw gradeError;
    const existing = new Map((grades || []).map((grade) => [grade.nisn, grade]));
    const preview = rows.map((row) => {
      const nisn = String(row.nisn).trim();
      const student = studentByNisn.get(nisn);
      const rowClass = String(row.kelas).trim();
      return { nisn, nama: student?.nama_siswa || null, kelas: student?.kelas_2026_2027 || rowClass, status: !student ? 'siswa tidak ditemukan' : student.status_2026_2027 !== 'Aktif' ? 'siswa tidak aktif' : student.kelas_2026_2027 !== rowClass ? 'kelas tidak cocok' : existing.has(nisn) ? existing.get(nisn).kurikulum !== kurikulum ? 'konflik kurikulum' : 'akan diperbarui' : 'rekaman baru', grades: row.grades };
    });
    const conflicts = preview.filter((row) => ['siswa tidak ditemukan','siswa tidak aktif','kelas tidak cocok','konflik kurikulum'].includes(row.status));
    const classCounts = Object.fromEntries([...new Set(preview.map((row) => row.kelas))].map((className) => [className, preview.filter((row) => row.kelas === className).length]));
    if (action === 'preview') return NextResponse.json({ preview, classCounts, counts: { total: preview.length, new: preview.filter((row) => row.status === 'rekaman baru').length, update: preview.filter((row) => row.status === 'akan diperbarui').length, conflicts: conflicts.length }, conflicts });
    if (action !== 'commit') return NextResponse.json({ error: 'Action tidak valid.' }, { status: 400 });
    if (conflicts.length) return NextResponse.json({ error: 'Perbaiki konflik sebelum impor.', conflicts }, { status: 409 });
    const overwrites = preview.filter((row) => row.status === 'akan diperbarui');
    if (overwrites.length && !overwrite) return NextResponse.json({ error: 'Konfirmasi overwrite diperlukan.', conflicts: overwrites.map((row) => ({ nisn: row.nisn, nama: row.nama, status: row.status })) }, { status: 409 });
    const { data, error } = await supabase.rpc('import_student_grade_batch', {
      p_access_token: auth.token, p_actor_user_id: auth.user.id, p_actor_id_user: auth.profile.id_user,
      p_actor_name: auth.profile.nama, p_year: year, p_semester: Number(semester),
      p_curriculum: kurikulum, p_note: String(note).slice(0, 500),
      p_rows: preview.map((row) => ({ nisn: row.nisn, kelas: row.kelas, grades: row.grades })),
    });
    if (error) throw error;
    return NextResponse.json({ ok: true, result: data });
  } catch (error) {
    console.error('[nilai-rapor/import]', error);
    return NextResponse.json({ error: error.message || 'Impor gagal.' }, { status: 400 });
  }
}