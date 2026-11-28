import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { normalizeRombel } from '@/lib/nilaiRaporUtils';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

/**
 * GET /api/nilai-rapor/me
 * Endpoint khusus role Murid — mengembalikan riwayat nilai dirinya sendiri (view-only).
 * NISN dari master_user.id_user dipakai sebagai kunci lookup ke tabel students.
 */
export async function GET(request) {
  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace('Bearer ', '').trim();

  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authUser) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: profile, error: profileError } = await supabase
    .from('master_user')
    .select('id_user, nama, role, rombel')
    .eq('user_id', authUser.id)
    .eq('status_aktif', 'Aktif')
    .single();

  if (profileError || !profile) {
    return NextResponse.json({ error: 'Profil tidak ditemukan.' }, { status: 403 });
  }

  if (profile.role !== 'Murid') {
    return NextResponse.json({ error: 'Endpoint ini hanya untuk role Murid.' }, { status: 403 });
  }

  const nisn = profile.id_user;

  try {
    const { data: student } = await supabase
      .from('students')
      .select('student_id, nisn, nama_siswa, jenis_kelamin, status_2026_2027, kelas_2026_2027, total_semester_tercatat, rata_rata_kumulatif')
      .eq('nisn', nisn)
      .maybeSingle();

      if (!student) {
        return NextResponse.json({
          student: {
            student_id: `NEW-${nisn}`,
            nisn,
            nama_siswa: profile.nama,
            jenis_kelamin: null,
            status_2026_2027: 'Aktif',
            kelas_2026_2027: normalizeRombel(profile.rombel) || 'Kelas 1A',
            total_semester_tercatat: 0,
            rata_rata_kumulatif: null,
          },
          classAvg: null,
          grades: [],
          chartData: { labels: [], datasets: [] },
          message: 'Kamu adalah siswa baru atau belum memiliki riwayat nilai semester sebelumnya.',
        });
      }

      const [gradesRes, classAvgRes] = await Promise.all([
        supabase
          .from('student_semester_grades')
          .select('*')
          .eq('student_id', student.student_id)
          .order('tahun_ajaran', { ascending: true })
          .order('semester_kode', { ascending: true }),
        supabase
          .from('students')
          .select('rata_rata_kumulatif')
          .eq('kelas_2026_2027', student.kelas_2026_2027)
          .not('rata_rata_kumulatif', 'is', null),
      ]);

      if (gradesRes.error) throw gradesRes.error;
      const grades = gradesRes.data || [];

      const validClassAvgs = (classAvgRes.data || [])
        .map((r) => Number(r.rata_rata_kumulatif))
        .filter((n) => Number.isFinite(n));
      const classAvg =
        validClassAvgs.length > 0
          ? Number((validClassAvgs.reduce((a, b) => a + b, 0) / validClassAvgs.length).toFixed(2))
          : null;

      const chartLabels = [];
      const chartValues = [];
        grades.forEach((g) => {
          chartLabels.push(`${g.kelas_historis || '-'} (${g.tahun_ajaran} ${g.semester})`);
          chartValues.push(
            g.rata_rata_semester !== null && g.rata_rata_semester !== undefined
              ? Number(g.rata_rata_semester)
              : null
          );
        });

        return NextResponse.json({
          student,
          classAvg,
          grades,
          chartData: {
            labels: chartLabels,
            datasets: [
              {
                label: 'Rata-Rata Semester',
                data: chartValues,
                spanGaps: false,
              },
            ],
          },
        });
      } catch (err) {
        console.error('[nilai-rapor/me]', err);
        return NextResponse.json({ error: err.message }, { status: 500 });
      }
    }
