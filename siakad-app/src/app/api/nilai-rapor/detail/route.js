import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { normalizeRombel } from '@/lib/nilaiRaporUtils';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

/**
 * GET /api/nilai-rapor/detail?student_id=SIS-xxx
 * Mengembalikan detail satu siswa beserta seluruh riwayat nilai semester,
 * diurutkan kronologis (tahun_ajaran ASC, semester_kode ASC), plus info penandatangan F4.
 */
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const studentId = searchParams.get('student_id') || '';

  if (!studentId) {
    return NextResponse.json({ error: 'Parameter student_id wajib diisi.' }, { status: 400 });
  }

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
    return NextResponse.json({ error: 'Profil user tidak ditemukan' }, { status: 403 });
  }

  const { role } = profile;
  const userRombel = normalizeRombel(profile.rombel);

  if (role === 'Murid') {
    return NextResponse.json({ error: 'Murid gunakan endpoint /me.' }, { status: 403 });
  }

  try {
    const { data: student, error: studentError } = await supabase
      .from('students')
      .select('student_id, nisn, nama_siswa, jenis_kelamin, status_2026_2027, kelas_2026_2027, total_semester_tercatat, rata_rata_kumulatif')
      .eq('student_id', studentId)
      .single();

    if (studentError || !student) {
      return NextResponse.json({ error: 'Siswa tidak ditemukan.' }, { status: 404 });
    }

    // RBAC check
    if (role === 'Wali Kelas') {
      if (student.kelas_2026_2027 !== userRombel) {
        return NextResponse.json({ error: 'Akses ditolak: siswa tidak berada di kelas perwalian Anda.' }, { status: 403 });
      }
    } else if (role === 'Guru Mapel') {
      const { data: jadwal } = await supabase
        .from('jadwal_pelajaran')
        .select('rombel')
        .eq('id_guru', profile.id_user);

      const allowedKelas = (jadwal || []).map((j) => normalizeRombel(j.rombel)).filter(Boolean);

      if (!allowedKelas.includes(student.kelas_2026_2027)) {
        return NextResponse.json({ error: 'Akses ditolak: siswa tidak berada di kelas yang Anda ajar.' }, { status: 403 });
      }
    }

    // Ambil riwayat nilai + rata-rata kelas + nama penandatangan secara paralel
    const [gradesRes, classAvgRes, kepmadRes, waliRes] = await Promise.all([
      supabase
        .from('student_semester_grades')
        .select('*')
        .eq('student_id', studentId)
        .order('tahun_ajaran', { ascending: true })
        .order('semester_kode', { ascending: true }),
      supabase
        .from('students')
        .select('rata_rata_kumulatif')
        .eq('kelas_2026_2027', student.kelas_2026_2027)
        .not('rata_rata_kumulatif', 'is', null),
      supabase
        .from('master_user')
        .select('nama')
        .eq('role', 'Kepala Madrasah')
        .eq('status_aktif', 'Aktif')
        .limit(1)
        .maybeSingle(),
      supabase
        .from('master_user')
        .select('nama')
        .eq('role', 'Wali Kelas')
        .eq('rombel', student.kelas_2026_2027)
        .eq('status_aktif', 'Aktif')
        .limit(1)
        .maybeSingle(),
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

    // Bangun data chart — skip null rata_rata_semester (edge case SIS-219)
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
        signers: {
          kepalaMadrasah: kepmadRes.data?.nama || "Nur Su'ud, S.Pd.I.",
          waliKelas: waliRes.data?.nama || null,
        },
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
      console.error('[nilai-rapor/detail]', err);
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
  }
