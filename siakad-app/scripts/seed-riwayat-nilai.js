/**
 * Script Seeder Idempoten: Riwayat Nilai Rapor TP 2026/2027
 *
 * Fitur:
 * - Tidak menyertakan kolom `nis` sesuai instruksi terbaru.
 * - Memetakan `nisn` (10 digit string) ke `master_user.id_user`.
 * - Menyeragamkan format rombel menjadi angka Latin ('Kelas 1A' - 'Kelas 6B')
 *   dan menyinkronkan dengan `master_user.rombel` bila berbeda agar tidak crash.
 * - Menambahkan 40 siswa baru Kelas 1A/1B dari `master_user` dengan 0 semester.
 * - Menggunakan UPSERT berbasis unique constraint (`nisn` & `(student_id, tahun_ajaran, semester_kode)`)
 *   sehingga aman dijalankan berulang kali tanpa duplikasi.
 *
 * Penggunaan:
 *   node scripts/seed-riwayat-nilai.js [--dry-run]
 */

const fs = require('fs');
const path = require('path');
const csv = require('csv-parser');
const { createClient } = require('@supabase/supabase-js');
require('dotenv').config({ path: path.resolve(__dirname, '../.env.local') });

const DRY_RUN = process.argv.includes('--dry-run');

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('❌ Pastikan NEXT_PUBLIC_SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY ada di siakad-app/.env.local');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey, {
  auth: { autoRefreshToken: false, persistSession: false },
});

const DATA_DIR = path.resolve(__dirname, '../../data/seed');
const STUDENTS_CSV = path.join(DATA_DIR, 'students_aktif_2026_2027.csv');
const GRADES_CSV = path.join(DATA_DIR, 'student_semester_grades_aktif_2026_2027.csv');

const ROMAN_TO_LATIN = {
  I: '1',
  II: '2',
  III: '3',
  IV: '4',
  V: '5',
  VI: '6',
};

function normalizeRombel(rawValue) {
  if (!rawValue) return '';
  const cleaned = String(rawValue).trim();
  if (!cleaned || cleaned === '-') return '';

  const romanMatch = cleaned.match(/^(?:Kelas\s+)?(I|II|III|IV|V|VI)[\.\s-]*([A-Z])$/i);
  if (romanMatch) {
    const num = ROMAN_TO_LATIN[romanMatch[1].toUpperCase()];
    return `Kelas ${num}${romanMatch[2].toUpperCase()}`;
  }

  const latinMatch = cleaned.match(/^(?:Kelas\s+)?([1-6])[\.\s-]*([A-Z])$/i);
  if (latinMatch) {
    return `Kelas ${latinMatch[1]}${latinMatch[2].toUpperCase()}`;
  }

  return cleaned;
}

function parseStr(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  return s === '' ? null : s;
}

function parseNumeric(val) {
  if (val === undefined || val === null) return null;
  const s = String(val).trim();
  if (s === '') return null;
  const n = Number(s.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

function parseIntSafe(val, fallback = null) {
  if (val === undefined || val === null) return fallback;
  const s = String(val).trim();
  if (s === '') return fallback;
  const n = parseInt(s, 10);
  return Number.isFinite(n) ? n : fallback;
}

function readCsvFile(filePath) {
  return new Promise((resolve, reject) => {
    if (!fs.existsSync(filePath)) {
      return reject(new Error(`File tidak ditemukan: ${filePath}`));
    }
    const rows = [];
    fs.createReadStream(filePath, { encoding: 'utf8' })
      .pipe(csv())
      .on('data', (row) => rows.push(row))
      .on('end', () => resolve(rows))
      .on('error', reject);
  });
}

async function upsertInBatches(table, rows, onConflict, batchSize = 100) {
  let processed = 0;
  for (let i = 0; i < rows.length; i += batchSize) {
    const chunk = rows.slice(i, i + batchSize);
    const { error } = await supabase.from(table).upsert(chunk, { onConflict });
    if (error) {
      throw new Error(`Gagal upsert batch ${i}-${i + chunk.length} ke ${table}: ${error.message}`);
    }
    processed += chunk.length;
  }
  return processed;
}

async function main() {
  console.log(`🚀 Memulai Seeder Riwayat Nilai Rapor${DRY_RUN ? ' [DRY RUN MODE]' : ''}...`);

  // 1. Baca CSV
  const [rawStudents, rawGrades] = await Promise.all([
    readCsvFile(STUDENTS_CSV),
    readCsvFile(GRADES_CSV),
  ]);
  console.log(`📄 CSV Master Siswa terbaca: ${rawStudents.length} baris`);
  console.log(`📄 CSV Nilai Semester terbaca: ${rawGrades.length} baris`);

  // 2. Ambil Master User aktif (role = 'Murid') untuk sinkronisasi rombel + siswa baru Kelas 1
  const { data: masterMurids, error: errMaster } = await supabase
    .from('master_user')
    .select('id_user, nama, rombel, status_aktif')
    .eq('role', 'Murid')
    .eq('status_aktif', 'Aktif');

  if (errMaster) {
    throw new Error(`Gagal membaca master_user: ${errMaster.message}`);
  }

  const masterByNisn = new Map();
  for (const m of masterMurids || []) {
    const nisn = parseStr(m.id_user);
    if (nisn) masterByNisn.set(nisn, m);
  }
  console.log(`👥 Total Murid Aktif di master_user: ${masterByNisn.size}`);

  // 3. Transformasi Master Siswa dari CSV (tanpa kolom `nis`)
  const studentPayloads = [];
  const studentIdToNisn = new Map();
  const csvNisnSet = new Set();
  const rombelSyncLogs = [];

  for (const row of rawStudents) {
    const studentId = parseStr(row.student_id);
    const nisn = parseStr(row.nisn);
    if (!studentId || !nisn) continue;

    csvNisnSet.add(nisn);
    studentIdToNisn.set(studentId, nisn);

    const csvRombelNorm = normalizeRombel(row.kelas_2026_2027);
    const liveUser = masterByNisn.get(nisn);
    const liveRombelNorm = liveUser ? normalizeRombel(liveUser.rombel) : '';

    // Gunakan master_user.rombel sebagai acuan kelas aktif jika tersedia agar selaras dengan presensi/asesmen
    const activeKelas = liveRombelNorm || csvRombelNorm;
    if (liveRombelNorm && csvRombelNorm && liveRombelNorm !== csvRombelNorm) {
      rombelSyncLogs.push(`${studentId} (${row.nama_siswa}): CSV=${csvRombelNorm} -> DB=${liveRombelNorm}`);
    }

    studentPayloads.push({
      student_id: studentId,
      nisn,
      nama_siswa: parseStr(row.nama_siswa),
      jenis_kelamin: parseStr(row.jenis_kelamin),
      status_2026_2027: parseStr(row.status_2026_2027) || 'Aktif',
      kelas_2026_2027: activeKelas,
      total_semester_tercatat: parseIntSafe(row.total_semester_tercatat, 0),
      tahun_ajaran_awal: parseStr(row.tahun_ajaran_awal),
      tahun_ajaran_akhir: parseStr(row.tahun_ajaran_akhir),
      kelas_historis_terakhir: normalizeRombel(row.kelas_historis_terakhir) || null,
      rata_rata_kumulatif: parseNumeric(row.rata_rata_kumulatif),
    });
  }

  if (rombelSyncLogs.length > 0) {
    console.log(`ℹ️ Sinkronisasi rombel mengikuti master_user (${rombelSyncLogs.length} siswa):`);
    rombelSyncLogs.forEach((l) => console.log(`   - ${l}`));
  }

  // 4. Tambahkan siswa aktif di master_user yang belum ada di CSV (40 siswa baru Kelas 1A & 1B)
  let newStudentCount = 0;
  for (const [nisn, m] of masterByNisn.entries()) {
    if (!csvNisnSet.has(nisn)) {
      newStudentCount++;
      studentPayloads.push({
        student_id: `NEW-${nisn}`,
        nisn,
        nama_siswa: parseStr(m.nama),
        jenis_kelamin: null,
        status_2026_2027: 'Aktif',
        kelas_2026_2027: normalizeRombel(m.rombel) || 'Kelas 1A',
        total_semester_tercatat: 0,
        tahun_ajaran_awal: null,
        tahun_ajaran_akhir: null,
        kelas_historis_terakhir: null,
        rata_rata_kumulatif: null,
      });
    }
  }
  console.log(`🆕 Siswa baru (Kelas 1 tanpa riwayat historis) ditambahkan: ${newStudentCount}`);
  console.log(`📦 Total payload students siap upsert: ${studentPayloads.length}`);

  // 5. Transformasi Riwayat Nilai Semester (1.283 baris)
  const gradePayloads = [];
  for (const row of rawGrades) {
    const studentId = parseStr(row.student_id);
    const nisn = studentIdToNisn.get(studentId);
    if (!studentId || !nisn) {
      console.warn(`⚠️ Baris nilai dilewati karena student_id tidak ditemukan di master siswa: ${row.student_id}`);
      continue;
    }

    gradePayloads.push({
      grade_record_id: parseIntSafe(row.grade_record_id),
      student_id: studentId,
      nisn,
      tahun_ajaran: parseStr(row.tahun_ajaran),
      semester: parseStr(row.semester),
      semester_kode: parseIntSafe(row.semester_kode, 1),
      kelas_historis: normalizeRombel(row.kelas_historis),
      tingkat_kelas: parseIntSafe(row.tingkat_kelas, 1),
      rombel: parseStr(row.rombel),
      kurikulum: parseStr(row.kurikulum),
      qh: parseNumeric(row.qh),
      aa: parseNumeric(row.aa),
      fik: parseNumeric(row.fik),
      ski: parseNumeric(row.ski),
      pp: parseNumeric(row.pp),
      bindo: parseNumeric(row.bindo),
      ba: parseNumeric(row.ba),
      mtk: parseNumeric(row.mtk),
      ipas: parseNumeric(row.ipas),
      ipa: parseNumeric(row.ipa),
      ips: parseNumeric(row.ips),
      pjok: parseNumeric(row.pjok),
      seni_sbdp: parseNumeric(row.seni_sbdp),
      bing: parseNumeric(row.bing),
      aswaj: parseNumeric(row.aswaj),
      b_jawa: parseNumeric(row.b_jawa),
      btq: parseNumeric(row.btq),
      jml_mapel: parseIntSafe(row.jml_mapel, 0),
      total_nilai: parseNumeric(row.total_nilai) ?? 0.0,
      rata_rata_semester: parseNumeric(row.rata_rata_semester), // NULL untuk SIS-219 2022/2023 Ganjil
      rata_ki3: parseNumeric(row.rata_ki3),
      rata_ki4: parseNumeric(row.rata_ki4),
      nama_di_legger_asli: parseStr(row.nama_di_legger_asli),
      sumber_file: parseStr(row.sumber_file),
    });
  }
  console.log(`📦 Total payload student_semester_grades siap upsert: ${gradePayloads.length}`);

  // Validasi sampel SIS-219
  const sis219Empty = gradePayloads.find(
    (g) => g.student_id === 'SIS-219' && g.tahun_ajaran === '2022/2023' && g.semester_kode === 1
  );
  console.log('🔍 Cek Edge Case SIS-219 (2022/2023 Ganjil):', {
    jml_mapel: sis219Empty?.jml_mapel,
    rata_rata_semester: sis219Empty?.rata_rata_semester,
    kelas_historis: sis219Empty?.kelas_historis,
  });

  if (DRY_RUN) {
    console.log('✅ DRY RUN selesai dengan sukses. Tidak ada perubahan ke database.');
    return;
  }

  // 6. Cek ketersediaan tabel di Supabase sebelum upsert
  const { error: checkStudentsErr } = await supabase.from('students').select('student_id').limit(1);
  if (checkStudentsErr) {
    console.error('❌ Tabel `students` belum tersedia di Supabase:', checkStudentsErr.message);
    console.error('👉 Silakan jalankan file SQL `siakad-app/create_riwayat_nilai_rapor.sql` di Supabase Dashboard -> SQL Editor terlebih dahulu.');
    process.exit(2);
  }

  const { error: checkGradesErr } = await supabase.from('student_semester_grades').select('id').limit(1);
  if (checkGradesErr) {
    console.error('❌ Tabel `student_semester_grades` belum tersedia di Supabase:', checkGradesErr.message);
    console.error('👉 Silakan jalankan file SQL `siakad-app/create_riwayat_nilai_rapor.sql` di Supabase Dashboard -> SQL Editor terlebih dahulu.');
    process.exit(2);
  }

  // 7. Upsert Batch Idempoten
  const upsertedStudents = await upsertInBatches('students', studentPayloads, 'nisn', 100);
  console.log(`✅ Berhasil upsert ${upsertedStudents} siswa ke tabel students.`);

  const upsertedGrades = await upsertInBatches(
    'student_semester_grades',
    gradePayloads,
    'student_id,tahun_ajaran,semester_kode',
    100
  );
  console.log(`✅ Berhasil upsert ${upsertedGrades} baris nilai semester ke tabel student_semester_grades.`);
  console.log('🎉 Seeding selesai!');
}

main().catch((err) => {
  console.error('❌ Fatal Error:', err.message);
  process.exit(1);
});
