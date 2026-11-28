export const CLASSES_LATIN = [
  'Kelas 1A',
  'Kelas 1B',
  'Kelas 2A',
  'Kelas 2B',
  'Kelas 3A',
  'Kelas 3B',
  'Kelas 4A',
  'Kelas 4B',
  'Kelas 5A',
  'Kelas 5B',
  'Kelas 6A',
  'Kelas 6B',
];

export const MAPEL_META = [
  { key: 'qh', label: "Al-Qur'an Hadits", short: 'QH', group: 'PAI' },
  { key: 'aa', label: 'Akidah Akhlak', short: 'AA', group: 'PAI' },
  { key: 'fik', label: 'Fiqih', short: 'FIK', group: 'PAI' },
  { key: 'ski', label: 'Sejarah Kebudayaan Islam (SKI)', short: 'SKI', group: 'PAI' },
  { key: 'pp', label: 'Pendidikan Pancasila', short: 'PP', group: 'Umum' },
  { key: 'bindo', label: 'Bahasa Indonesia', short: 'B.Indo', group: 'Umum' },
  { key: 'ba', label: 'Bahasa Arab', short: 'B.Arab', group: 'PAI' },
  { key: 'mtk', label: 'Matematika', short: 'MTK', group: 'Umum' },
  { key: 'ipas', label: 'Ilmu Pengetahuan Alam & Sosial (IPAS)', short: 'IPAS', group: 'Umum' },
  { key: 'ipa', label: 'Ilmu Pengetahuan Alam (IPA)', short: 'IPA', group: 'Umum' },
  { key: 'ips', label: 'Ilmu Pengetahuan Sosial (IPS)', short: 'IPS', group: 'Umum' },
  { key: 'pjok', label: 'Pendidikan Jasmani, Olahraga & Kesehatan', short: 'PJOK', group: 'Umum' },
  { key: 'seni_sbdp', label: 'Seni Budaya & Prakarya (SBdP)', short: 'SBdP', group: 'Umum' },
  { key: 'bing', label: 'Bahasa Inggris', short: 'B.Ing', group: 'Umum' },
  { key: 'aswaj', label: 'Ke-NU-an / Aswaja', short: 'Aswaja', group: 'Mulok' },
  { key: 'b_jawa', label: 'Bahasa Jawa', short: 'B.Jawa', group: 'Mulok' },
  { key: 'btq', label: "Baca Tulis Al-Qur'an (BTQ)", short: 'BTQ', group: 'Mulok' },
];

const ROMAN_TO_LATIN = {
  I: '1',
  II: '2',
  III: '3',
  IV: '4',
  V: '5',
  VI: '6',
};

/**
 * Menyeragamkan format nama kelas menjadi angka Latin aplikasi (cth: "Kelas 2A").
 * Mendukung input "II.A", "Kelas II.A", "2A", "Kelas 2 A", "Kelas 2A".
 */
export function normalizeRombel(rawValue) {
  if (!rawValue) return '';
  const cleaned = String(rawValue).trim();
  if (!cleaned || cleaned === '-') return '';

  // Match Roman numeral: "II.A", "Kelas III.B", "I A"
  const romanMatch = cleaned.match(/^(?:Kelas\s+)?(I|II|III|IV|V|VI)[\.\s-]*([A-Z])$/i);
  if (romanMatch) {
    const num = ROMAN_TO_LATIN[romanMatch[1].toUpperCase()];
    const section = romanMatch[2].toUpperCase();
    return `Kelas ${num}${section}`;
  }

  // Match Latin numeral: "2A", "Kelas 2A", "Kelas 2 A", "2.A"
  const latinMatch = cleaned.match(/^(?:Kelas\s+)?([1-6])[\.\s-]*([A-Z])$/i);
  if (latinMatch) {
    return `Kelas ${latinMatch[1]}${latinMatch[2].toUpperCase()}`;
  }

  return cleaned;
}

/**
 * Memeriksa apakah record semester termasuk kasus kosong / belum tersedia (misal SIS-219 2022/2023 Ganjil).
 */
export function isGradeEmptyRecord(gradeRecord) {
  if (!gradeRecord) return true;
  const jml = Number(gradeRecord.jml_mapel ?? 0);
  return (
    jml === 0 ||
    gradeRecord.rata_rata_semester === null ||
    gradeRecord.rata_rata_semester === undefined
  );
}

/**
 * Mengambil daftar mapel yang benar-benar memiliki nilai pada satu semester secara dinamis.
 */
export function getActiveSubjectsForGrade(gradeRecord) {
  if (!gradeRecord || isGradeEmptyRecord(gradeRecord)) return [];
  return MAPEL_META.filter((meta) => {
    const val = gradeRecord[meta.key];
    return val !== null && val !== undefined && val !== '' && !Number.isNaN(Number(val));
  }).map((meta) => ({
    ...meta,
    nilai: Number(gradeRecord[meta.key]),
  }));
}

/**
 * Format angka desimal 2 digit dengan fallback aman tanpa pembagian nol / NaN.
 */
export function formatNilai(val) {
  if (val === null || val === undefined || val === '' || Number.isNaN(Number(val))) {
    return '-';
  }
  return Number(val).toFixed(2);
}

/**
 * Menentukan badge status & warna berbasis acuan nilai rata-rata (tanpa KKM statis).
 */
export function getAverageBenchmarkBadge(score, referenceAvg) {
  if (score === null || score === undefined || Number.isNaN(Number(score))) {
    return {
      label: 'Belum Ada Nilai',
      tone: 'slate',
      badgeClass: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300 border-slate-200 dark:border-white/10',
    };
  }

  const numScore = Number(score);
  const ref = referenceAvg !== null && referenceAvg !== undefined && !Number.isNaN(Number(referenceAvg))
    ? Number(referenceAvg)
    : numScore;

  const diff = numScore - ref;

  if (diff >= 2) {
    return {
      label: 'Di Atas Rata-Rata',
      tone: 'emerald',
      badgeClass: 'bg-emerald-100 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300 border-emerald-200 dark:border-emerald-500/30',
    };
  }
  if (diff >= -2) {
    return {
      label: 'Sesuai Rata-Rata',
      tone: 'sky',
      badgeClass: 'bg-sky-100 text-sky-700 dark:bg-sky-500/20 dark:text-sky-300 border-sky-200 dark:border-sky-500/30',
    };
  }
  return {
    label: 'Di Bawah Rata-Rata',
    tone: 'amber',
    badgeClass: 'bg-amber-100 text-amber-700 dark:bg-amber-500/20 dark:text-amber-300 border-amber-200 dark:border-amber-500/30',
  };
}

/**
 * Format tanggal cetak resmi Indonesia, cth: "27 November 2026".
 */
export function formatTanggalCetak(date = new Date()) {
  try {
    return new Intl.DateTimeFormat('id-ID', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'Asia/Jakarta',
    }).format(date);
  } catch {
    return new Date().toISOString().split('T')[0];
  }
}
