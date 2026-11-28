import { createClient } from '@supabase/supabase-js';
import { NextResponse } from 'next/server';
import { CLASSES_LATIN, normalizeRombel } from '@/lib/nilaiRaporUtils';

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL,
  process.env.SUPABASE_SERVICE_ROLE_KEY
);

/**
 * GET /api/nilai-rapor/students
 * Query params: kelas, search, page, limit
 *
 * RBAC:
 * - Admin / Kepala Madrasah -> semua kelas (Kelas 1A s.d. Kelas 6B)
 * - Wali Kelas              -> hanya kelas perwaliannya (user.rombel)
 * - Guru Mapel              -> kelas yang diajar (from jadwal_pelajaran)
 * - Murid                   -> ditolak (gunakan endpoint /me)
 */
export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const kelasParam = searchParams.get('kelas') || '';
  const search = (searchParams.get('search') || '').trim();
  const page = Math.max(1, parseInt(searchParams.get('page') || '1', 10));
  const limit = Math.min(100, Math.max(1, parseInt(searchParams.get('limit') || '50', 10)));
  const offset = (page - 1) * limit;

  const authHeader = request.headers.get('authorization') || '';
  const token = authHeader.replace('Bearer ', '').trim();

  if (!token) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  const { data: { user: authUser }, error: authError } = await supabase.auth.getUser(token);
  if (authError || !authUser) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // master_user memakai kolom user_id untuk auth.uid()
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
    return NextResponse.json({ error: 'Akses ditolak. Murid gunakan endpoint /me.' }, { status: 403 });
  }

  try {
    let allowedKelas = null; // null = semua kelas

    if (role === 'Wali Kelas') {
      allowedKelas = userRombel ? [userRombel] : [];
    } else if (role === 'Guru Mapel') {
      const { data: jadwal } = await supabase
        .from('jadwal_pelajaran')
        .select('rombel')
        .eq('id_guru', profile.id_user);

      if (jadwal && jadwal.length > 0) {
        const kelasSet = new Set(
          jadwal.map((j) => normalizeRombel(j.rombel)).filter(Boolean)
        );
        allowedKelas = Array.from(kelasSet).sort();
      } else {
        return NextResponse.json({
          total: 0,
          students: [],
          allowedClasses: [],
          referenceAvg: null,
          page,
          limit,
        });
      }
    }

    // Build query daftar siswa (tanpa kolom nis)
    let query = supabase
      .from('students')
      .select(
        'student_id, nisn, nama_siswa, jenis_kelamin, kelas_2026_2027, total_semester_tercatat, rata_rata_kumulatif',
        { count: 'exact' }
      )
      .order('kelas_2026_2027', { ascending: true })
      .order('nama_siswa', { ascending: true })
      .range(offset, offset + limit - 1);

    // Filter RBAC
    if (allowedKelas !== null) {
      if (allowedKelas.length === 0) {
        return NextResponse.json({
          total: 0,
          students: [],
          allowedClasses: [],
          referenceAvg: null,
          page,
          limit,
        });
      }
      if (allowedKelas.length === 1) {
        query = query.eq('kelas_2026_2027', allowedKelas[0]);
      } else {
        query = query.in('kelas_2026_2027', allowedKelas);
      }
    }

      // Filter kelas dropdown (Admin, Kepala Madrasah, atau Guru Mapel pada kelas yg diajar)
      const normalizedFilter = normalizeRombel(kelasParam);
      if (normalizedFilter) {
        if (role === 'Admin' || role === 'Kepala Madrasah') {
          query = query.eq('kelas_2026_2027', normalizedFilter);
        } else if (role === 'Guru Mapel' && allowedKelas?.includes(normalizedFilter)) {
          query = query.eq('kelas_2026_2027', normalizedFilter);
        }
      }

      // Search nama / NISN
      if (search) {
        const safeSearch = search.replace(/[%_]/g, '');
        query = query.or(`nama_siswa.ilike.%${safeSearch}%,nisn.ilike.%${safeSearch}%`);
      }

      const { data: students, count, error } = await query;
      if (error) throw error;

      // Hitung rata-rata acuan dari data siswa bernilai (pengganti KKM statis)
      let avgQuery = supabase
        .from('students')
        .select('rata_rata_kumulatif')
        .not('rata_rata_kumulatif', 'is', null);

      if (normalizedFilter && (role === 'Admin' || role === 'Kepala Madrasah' || allowedKelas?.includes(normalizedFilter))) {
        avgQuery = avgQuery.eq('kelas_2026_2027', normalizedFilter);
      } else if (allowedKelas !== null && allowedKelas.length > 0) {
        avgQuery = avgQuery.in('kelas_2026_2027', allowedKelas);
      }

      const { data: avgRows } = await avgQuery;
      const validAvgs = (avgRows || [])
        .map((r) => Number(r.rata_rata_kumulatif))
        .filter((n) => Number.isFinite(n));
      const referenceAvg =
        validAvgs.length > 0
          ? Number((validAvgs.reduce((acc, v) => acc + v, 0) / validAvgs.length).toFixed(2))
          : null;

      return NextResponse.json({
        total: count || 0,
        students: students || [],
        allowedClasses: allowedKelas !== null ? allowedKelas : CLASSES_LATIN,
        referenceAvg,
        page,
        limit,
      });
    } catch (err) {
      console.error('[nilai-rapor/students]', err);
      return NextResponse.json({ error: err.message }, { status: 500 });
    }
  }
