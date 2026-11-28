'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  CLASSES_LATIN,
  isGradeEmptyRecord,
  getActiveSubjectsForGrade,
  formatNilai,
  getAverageBenchmarkBadge,
  formatTanggalCetak,
} from '@/lib/nilaiRaporUtils';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  Tooltip,
  Legend,
  Filler,
} from 'chart.js';
import { Line } from 'react-chartjs-2';

ChartJS.register(CategoryScale, LinearScale, PointElement, LineElement, Tooltip, Legend, Filler);

const PAGE_LIMIT = 50;

// ─────────────────────────────────────────────────────────────────────────────
// Icon helpers
// ─────────────────────────────────────────────────────────────────────────────
function Icon({ d, className = 'w-5 h-5' }) {
  return (
    <svg className={className} fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Fetcher helper dengan auth token
// ─────────────────────────────────────────────────────────────────────────────
async function fetchWithAuth(url) {
  const session = await supabase.auth.getSession();
  const token = session?.data?.session?.access_token || '';
  const res = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || `HTTP ${res.status}`);
  }
  return res.json();
}

// ─────────────────────────────────────────────────────────────────────────────
// Badge Komponen
// ─────────────────────────────────────────────────────────────────────────────
function RataBadge({ score, referenceAvg, size = 'sm' }) {
  const badge = getAverageBenchmarkBadge(score, referenceAvg);
  const sizeClass =
    size === 'lg'
      ? 'px-3 py-1 text-sm font-semibold'
      : 'px-2 py-0.5 text-xs font-medium';
  return (
    <span className={`inline-flex items-center rounded-full border ${badge.badgeClass} ${sizeClass}`}>
      {score !== null && score !== undefined ? Number(score).toFixed(2) : '–'}
      {score !== null && score !== undefined && (
        <span className="ml-1 opacity-75">· {badge.label}</span>
      )}
    </span>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Komponen: Kartu Identitas Siswa (Tanpa kolom NIS)
// ─────────────────────────────────────────────────────────────────────────────
function StudentIdentityCard({ student, referenceAvg = null }) {
  const jkLabel =
    student.jenis_kelamin === 'L'
      ? 'Laki-laki'
      : student.jenis_kelamin === 'P'
        ? 'Perempuan'
        : null;

  return (
    <div className="bg-gradient-to-br from-green-50 to-emerald-100 dark:from-emerald-900/20 dark:to-green-900/10 border border-emerald-200 dark:border-emerald-700/40 rounded-2xl p-5 flex flex-wrap gap-4 items-start">
      <div className="flex-shrink-0 w-14 h-14 rounded-xl bg-emerald-600 flex items-center justify-center text-white text-2xl font-bold shadow">
        {student.nama_siswa?.charAt(0) || '?'}
      </div>
      <div className="flex-1 min-w-0">
        <h2 className="text-lg font-bold text-slate-800 dark:text-white leading-tight truncate">
          {student.nama_siswa}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          NISN: <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{student.nisn}</span>
          <span className="mx-2">·</span>{jkLabel}
          {jkLabel && (
            <>
              <span className="mx-2">·</span>
              {jkLabel}
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2 mt-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white dark:bg-white/10 border border-emerald-200 dark:border-emerald-700/40 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <Icon d="M4.26 10.147a60.438 60.438 0 0 0-.491 6.347A48.627 48.627 0 0 1 12 20.904a48.627 48.627 0 0 1 8.232-4.41 60.46 60.46 0 0 0-.491-6.347m-15.482 0a50.57 50.57 0 0 0-2.658-.813A59.906 59.906 0 0 1 12 3.493a59.903 59.903 0 0 1 10.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0 1 12 13.489a50.702 50.702 0 0 1 7.74-3.342M6.75 15a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm0 0v-3.675A55.378 55.378 0 0 1 12 8.443m-7.007 11.55A5.981 5.981 0 0 0 6.75 15.75v-1.5" className="w-3.5 h-3.5" />
            <Icon
              d="M4.26 10.147a60.438 60.438 0 0 0-.491 6.347A48.627 48.627 0 0 1 12 20.904a48.627 48.627 0 0 1 8.232-4.41 60.46 60.46 0 0 0-.491-6.347m-15.482 0a50.57 50.57 0 0 0-2.658-.813A59.906 59.906 0 0 1 12 3.493a59.903 59.903 0 0 1 10.399 5.84c-.896.248-1.783.52-2.658.814m-15.482 0A50.697 50.697 0 0 1 12 13.489a50.702 50.702 0 0 1 7.74-3.342M6.75 15a.75.75 0 1 0 0-1.5.75.75 0 0 0 0 1.5Zm0 0v-3.675A55.378 55.378 0 0 1 12 8.443m-7.007 11.55A5.981 5.981 0 0 0 6.75 15.75v-1.5"
              className="w-3.5 h-3.5"
            />
            {student.kelas_2026_2027}
          </span>
          <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-white dark:bg-white/10 border border-slate-200 dark:border-slate-700/40 text-xs text-slate-600 dark:text-slate-300">
            {student.total_semester_tercatat || 0} semester tercatat
          </span>
        </div>
      </div>
      <div className="flex-shrink-0 text-right">
        <p className="text-xs text-slate-500 dark:text-slate-400 mb-1">Rata-Rata Kumulatif</p>
        <RataBadge score={student.rata_rata_kumulatif} referenceAvg={null} size="lg" />
        <RataBadge score={student.rata_rata_kumulatif} referenceAvg={referenceAvg} size="lg" />
        {referenceAvg !== null && student.rata_rata_kumulatif !== null && (
          <p className="text-[11px] text-slate-400 dark:text-slate-500 mt-1">
            Acuan rata-rata kelas: {Number(referenceAvg).toFixed(2)}
          </p>
        )}
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Komponen: Grafik Tren Nilai
// ─────────────────────────────────────────────────────────────────────────────
function TrendChart({ chartData }) {
  const hasData = chartData?.datasets?.[0]?.data?.some((v) => v !== null);
  if (!hasData) return null;

  const data = {
    labels: chartData.labels,
    datasets: [
      {
        label: 'Rata-Rata Semester',
        data: chartData.datasets[0].data,
        borderColor: 'rgb(16, 185, 129)',
        backgroundColor: 'rgba(16, 185, 129, 0.08)',
        tension: 0.3,
        pointRadius: 5,
        pointHoverRadius: 7,
        pointBackgroundColor: 'rgb(16, 185, 129)',
        fill: true,
        spanGaps: false,
      },
    ],
  };

  const options = {
    responsive: true,
    maintainAspectRatio: false,
    plugins: {
      legend: { display: false },
      tooltip: {
        callbacks: {
          label: (ctx) => ctx.parsed.y !== null ? ` ${Number(ctx.parsed.y).toFixed(2)}` : ' (tidak ada data)',
          label: (ctx) =>
            ctx.parsed.y !== null
              ? ` Rata-rata: ${Number(ctx.parsed.y).toFixed(2)}`
              : ' Data nilai belum tersedia',
        },
      },
    },
    scales: {
      y: {
        min: 0,
        suggestedMin: 65,
        max: 100,
        ticks: { font: { size: 11 } },
        grid: { color: 'rgba(0,0,0,0.05)' },
        grid: { color: 'rgba(148, 163, 184, 0.15)' },
      },
      x: {
        ticks: { font: { size: 10 }, maxRotation: 35 },
        ticks: { font: { size: 10 }, maxRotation: 30 },
        grid: { display: false },
      },
    },
  };

  return (
    <div className="bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-white/10 rounded-2xl p-4">
      <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-3 flex items-center gap-2">
        <Icon d="M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941" className="w-4 h-4 text-emerald-500" />
        Tren Perkembangan Nilai
        <Icon
          d="M2.25 18 9 11.25l4.306 4.306a11.95 11.95 0 0 1 5.814-5.518l2.74-1.22m0 0-5.94-2.281m5.94 2.28-2.28 5.941"
          className="w-4 h-4 text-emerald-500"
        />
        Tren Perkembangan Nilai Semester
      </h3>
      <div className="h-52">
        <Line data={data} options={options} />
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Komponen: Empty State Edukatif (Kelas 1 / Belum Ada Riwayat)
// ─────────────────────────────────────────────────────────────────────────────
function EmptyGradesState({ message }) {
  return (
    <div className="text-center py-12 px-4 bg-slate-50/70 dark:bg-slate-800/40 rounded-2xl border border-dashed border-slate-200 dark:border-white/10">
      <div className="w-16 h-16 mx-auto rounded-2xl bg-emerald-50 dark:bg-emerald-900/30 flex items-center justify-center mb-4">
        <Icon
          d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z"
          className="w-8 h-8 text-emerald-500"
        />
      </div>
      <p className="font-semibold text-slate-700 dark:text-slate-200">
        Riwayat Nilai Rapor Belum Tersedia
      </p>
      <p className="text-sm text-slate-500 dark:text-slate-400 mt-1 max-w-md mx-auto">
        {message ||
          'Siswa baru Kelas 1A / 1B TP 2026/2027 belum memiliki rekaman riwayat nilai rapor dari semester sebelumnya.'}
      </p>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Komponen: Tabel Nilai Per Semester
// ─────────────────────────────────────────────────────────────────────────────
function SemesterGradeTable({ grade }) {
  function SemesterGradeTable({ grade, cumulativeAvg = null }) {
    if (isGradeEmptyRecord(grade)) {
      return (
        <div className="flex items-center gap-2 px-4 py-3 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 rounded-xl text-amber-700 dark:text-amber-300 text-sm">
          <Icon d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z" className="w-5 h-5 flex-shrink-0" />
          <span className="font-medium">Data Nilai Belum Tersedia</span>
          <span className="text-xs opacity-75">— semester ini belum memiliki rekaman nilai.</span>
          <div className="flex items-start gap-3 px-4 py-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-700/40 rounded-xl text-amber-800 dark:text-amber-300 text-sm">
            <Icon
              d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126ZM12 15.75h.007v.008H12v-.008Z"
              className="w-5 h-5 flex-shrink-0 mt-0.5"
            />
            <div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold bg-amber-100 dark:bg-amber-800/40 text-amber-800 dark:text-amber-200 mb-1">
                Data Nilai Belum Tersedia
              </span>
              <p className="text-xs opacity-90">
                Semester {grade.tahun_ajaran} {grade.semester} ({grade.kelas_historis}) tercatat memiliki 0 mata pelajaran pada legger sumber.
              </p>
            </div>
          </div>
          );
  }

          const subjects = getActiveSubjectsForGrade(grade);
          const isK13 = grade.kurikulum === 'K13';
          const semBadge = getAverageBenchmarkBadge(grade.rata_rata_semester, cumulativeAvg);

          return (
          <div className="space-y-3">
            {/* Meta info semester */}
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-600 dark:text-slate-300 font-mono">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
                    {grade.kurikulum}
                  </span>
                  {isK13 && grade.rata_ki3 !== null && (
                    <span className="px-2 py-0.5 rounded-full bg-sky-100 dark:bg-sky-800/40 text-sky-700 dark:text-sky-300 font-semibold">
                      KI-3: {formatNilai(grade.rata_ki3)}
                      <span className="px-2.5 py-1 rounded-full bg-sky-100 dark:bg-sky-800/40 text-sky-700 dark:text-sky-300 font-semibold">
                        Rata-Rata KI-3 (Pengetahuan): {formatNilai(grade.rata_ki3)}
                      </span>
        )}
                      {isK13 && grade.rata_ki4 !== null && (
                        <span className="px-2 py-0.5 rounded-full bg-violet-100 dark:bg-violet-800/40 text-violet-700 dark:text-violet-300 font-semibold">
                          KI-4: {formatNilai(grade.rata_ki4)}
                          <span className="px-2.5 py-1 rounded-full bg-violet-100 dark:bg-violet-800/40 text-violet-700 dark:text-violet-300 font-semibold">
                            Rata-Rata KI-4 (Keterampilan): {formatNilai(grade.rata_ki4)}
                          </span>
        )}
                          <span className={`px-2.5 py-1 rounded-full border font-medium ${semBadge.badgeClass}`}>
                            {semBadge.label}
                          </span>
                        </div>

      {/* Tabel mapel */}
                      <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
                        <table className="w-full text-sm">
                          <thead className="bg-slate-50 dark:bg-slate-800/80">
                            <tr>
                              <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 w-8">#</th>
                              <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 w-10">No</th>
                              <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400">Mata Pelajaran</th>
                              <th className="text-center px-3 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 w-20">Nilai</th>
                              <th className="text-center px-3 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 w-24">Nilai</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                            {subjects.map((subj, idx) => (
                              <tr key={subj.key} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                                <td className="px-3 py-2 text-xs text-slate-400">{idx + 1}</td>
                                <td className="px-3 py-2 text-slate-700 dark:text-slate-200">
                                  <span className="font-medium">{subj.label}</span>
                                  <span className="ml-1.5 text-xs text-slate-400">({subj.short})</span>
                                </td>
                                <td className="px-3 py-2 text-center font-mono font-semibold text-slate-800 dark:text-white">
                                  {formatNilai(subj.nilai)}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                          <tfoot className="bg-slate-50 dark:bg-slate-800/80 border-t border-slate-200 dark:border-white/10">
                            <tr>
                              <td colSpan={2} className="px-3 py-2 text-xs font-semibold text-slate-600 dark:text-slate-300 text-right">
                                Total Nilai ({grade.jml_mapel} mapel)
                              </td>
                              <td className="px-3 py-2 text-center font-mono font-bold text-slate-800 dark:text-white">
                                {formatNilai(grade.total_nilai)}
                              </td>
                            </tr>
                            <tr className="bg-emerald-50 dark:bg-emerald-900/20">
                              <td colSpan={2} className="px-3 py-2 text-xs font-bold text-emerald-700 dark:text-emerald-300 text-right">
                                <td colSpan={2} className="px-3 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 text-right">
                                  Rata-Rata Semester
                                </td>
                                <td className="px-3 py-2 text-center font-mono font-bold text-emerald-700 dark:text-emerald-300 text-lg">
                                  <td className="px-3 py-2.5 text-center font-mono font-bold text-emerald-700 dark:text-emerald-300 text-base">
                                    {formatNilai(grade.rata_rata_semester)}
                                  </td>
                                </tr>
                              </tfoot>
                            </table>
                          </div>
                      </div>
                      );
}

                      // ─────────────────────────────────────────────────────────────────────────────
                      // Komponen: Modal / Detail Riwayat Siswa
                      // ─────────────────────────────────────────────────────────────────────────────
                      function StudentDetailModal({studentId, onClose, canPrint, onPrint}) {
  const [data, setData] = useState(null);
                      const [loading, setLoading] = useState(true);
                      const [error, setError] = useState('');
                      const [activeSem, setActiveSem] = useState(0);

  useEffect(() => {
    if (!studentId) return;
                      setLoading(true);
                      setError('');
                      setActiveSem(0);
                      fetchWithAuth(`/api/nilai-rapor/detail?student_id=${encodeURIComponent(studentId)}`)
      .then((res) => {setData(res); setLoading(false); })
      .catch((err) => {setError(err.message); setLoading(false); });
      .then((res) => {
                        setData(res);
                      setLoading(false);
      })
      .catch((err) => {
                        setError(err.message);
                      setLoading(false);
      });
  }, [studentId]);

  // Trap scroll
  useEffect(() => {
                        document.body.style.overflow = 'hidden';
    return () => {document.body.style.overflow = ''; };
    return () => {
                        document.body.style.overflow = '';
    };
  }, []);

                      return (
                      <div
                        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
                        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
                        role="dialog"
                        aria-modal="true"
                      >
                        {/* Backdrop */}
                        <div
                          className="absolute inset-0 bg-black/40 backdrop-blur-sm"
                          onClick={onClose}
                        />
                        <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

                        {/* Panel */}
                        <div className="relative w-full sm:max-w-3xl max-h-[94dvh] sm:max-h-[90vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
                          {/* Header */}
                          <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10 flex-shrink-0">
                            <h2 className="text-base font-bold text-slate-800 dark:text-white">Riwayat Nilai Rapor</h2>
                            <h2 className="text-base font-bold text-slate-800 dark:text-white">Detail Riwayat Nilai Rapor</h2>
                            <div className="flex items-center gap-2">
                              {canPrint && data?.student && (
                                <button
                                  onClick={() => onPrint(data)}
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors"
                                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors shadow-sm"
                                >
                                  <Icon d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Zm-3 0h.008v.008H15V10.5Z" className="w-4 h-4" />
                                  Cetak Transkrip
                                  <Icon
                                    d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Zm-3 0h.008v.008H15V10.5Z"
                                    className="w-4 h-4"
                                  />
                                  Cetak Transkrip (F4)
                                </button>
                              )}
                              <button
                                onClick={onClose}
                                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-white/10 text-slate-500 transition-colors"
                                aria-label="Tutup"
                              >
                                <Icon d="M6 18 18 6M6 6l12 12" className="w-5 h-5" />
                              </button>
                            </div>
                          </div>

                          {/* Body */}
                          <div className="flex-1 overflow-y-auto p-5 space-y-5">
                            {loading && (
                              <div className="flex items-center justify-center py-16">
                                <div className="animate-spin w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full" />
                              </div>
                            )}

                            {error && !loading && (
                              <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-700/40 text-red-600 dark:text-red-400 text-sm">
                                {error}
                              </div>
                            )}

                            {!loading && !error && data && (
                              <>
                                {/* Kartu identitas */}
                                {data.student && <StudentIdentityCard student={data.student} />}
                                {data.student && (
                                  <StudentIdentityCard student={data.student} referenceAvg={data.classAvg} />
                                )}

                                {/* Grafik tren */}
                                {data.grades?.length > 0 && <TrendChart chartData={data.chartData} />}

                                {/* Daftar semester */}
                                {data.grades?.length === 0 ? (
                <div className="text-center py-12">
                  <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-4">
                    <Icon d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z" className="w-8 h-8 text-slate-400" />
                  </div>
                  <p className="font-semibold text-slate-600 dark:text-slate-300">Belum Ada Riwayat Nilai</p>
                  <p className="text-sm text-slate-400 dark:text-slate-500 mt-1">
                    Siswa ini belum memiliki rekaman nilai pada semester sebelumnya.
                  </p>
                </div>
                <EmptyGradesState />
                                ) : (
                                  <div className="space-y-4">
                                    <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                                      Riwayat Per Semester ({data.grades.length} semester)
                                    </h3>

                                    {/* Pill selector */}
                                    <div className="flex flex-wrap gap-2">
                                      {data.grades.map((g, idx) => (
                                        <button
                                          key={g.grade_record_id}
                                          key={g.grade_record_id || `${g.tahun_ajaran}-${g.semester_kode}`}
                                          onClick={() => setActiveSem(idx)}
                                          className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${activeSem === idx
                                            ? 'bg-emerald-600 text-white shadow-sm'
                                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/20'
                                            }`}
                                        >
                                          {g.kelas_historis} · {g.tahun_ajaran} {g.semester}
                                        </button>
                                      ))}
                                    </div>

                                    {/* Konten semester aktif */}
                                    {data.grades[activeSem] && (
                    <SemesterGradeTable grade={data.grades[activeSem]} />
                    <SemesterGradeTable
                      grade={data.grades[activeSem]}
                      cumulativeAvg={data.student?.rata_rata_kumulatif}
                    />
                                    )}
                                  </div>
                                )}
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                      );
}

                      // ─────────────────────────────────────────────────────────────────────────────
                      // Komponen: Halaman Cetak Transkrip F4
                      // Komponen: Halaman Cetak Transkrip F4 (Tanpa NIS, Tanpa NIP, Kota Karangrejo)
                      // ─────────────────────────────────────────────────────────────────────────────
                      function PrintTranscript({data, onClose}) {
  const {student, grades} = data;
                      const {student, grades, signers} = data;
                      const tanggal = formatTanggalCetak();
                      const kepalaNama = signers?.kepalaMadrasah || "Nur Su'ud, S.Pd.I.";
                      const waliNama = signers?.waliKelas || '_______________________';

  useEffect(() => {
    // Trigger print setelah komponen mount
    const timer = setTimeout(() => window.print(), 400);
    const timer = setTimeout(() => window.print(), 350);
    return () => clearTimeout(timer);
  }, []);

                      return (
    <>
                        {/* Print overlay — hanya tampil di screen, sembunyi saat print */}
                        <div className="fixed inset-0 z-[100] bg-white dark:bg-slate-900 flex flex-col items-center print:static print:block">
                          {/* Toolbar (non-print) */}
                          <div className="no-print w-full flex items-center justify-between px-6 py-3 border-b border-slate-200 bg-white dark:bg-slate-900 dark:border-white/10">
                            <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                              Preview Transkrip — klik Cetak atau gunakan Ctrl+P
                            </span>
                            <div className="flex gap-2">
                              <button
                                onClick={() => window.print()}
                                className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
                              >
                                Cetak (Ctrl+P)
                              </button>
                              <button
                                onClick={onClose}
                                className="px-4 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors"
                              >
                                Tutup
                              </button>
                            </div>
                            <div className="fixed inset-0 z-[100] bg-white dark:bg-slate-900 flex flex-col items-center print:static print:block print:bg-white">
                              {/* Toolbar (non-print) */}
                              <div className="print:hidden w-full flex items-center justify-between px-6 py-3 border-b border-slate-200 bg-white dark:bg-slate-900 dark:border-white/10">
                                <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                                  Preview Transkrip Sementara (F4) — klik Cetak atau tekan Ctrl+P
                                </span>
                                <div className="flex gap-2">
                                  <button
                                    onClick={() => window.print()}
                                    className="px-4 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
                                  >
                                    Cetak (Ctrl+P)
                                  </button>
                                  <button
                                    onClick={onClose}
                                    className="px-4 py-1.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors"
                                  >
                                    Tutup
                                  </button>
                                </div>
                              </div>

                              {/* Konten cetak */}
                              <div className="print-area overflow-y-auto w-full flex-1 flex justify-center bg-gray-100 dark:bg-slate-950 print:bg-white print:block">
                                <div
                                  id="cetak-transkrip"
                                  className="bg-white print:shadow-none shadow-xl my-6 print:my-0"
                                  style={{ width: '215mm', minHeight: '330mm', padding: '15mm 15mm 20mm', fontSize: '10pt', fontFamily: 'serif', color: '#111' }}
                                >
                                  {/* KOP Madrasah */}
                                  <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '8px' }}>
                                    {/* eslint-disable-next-line @next/next/no-img-element */}
                                    <img src="/logo.png" alt="Logo MI" style={{ width: '64px', height: '64px', objectFit: 'contain' }} />
                                    <div style={{ flex: 1, textAlign: 'center' }}>
                                      <div style={{ fontSize: '9pt', fontWeight: 'normal' }}>YAYASAN NU MIFTAKHUL KHOIR DAMARJATI</div>
                                      <div style={{ fontSize: '16pt', fontWeight: 'bold', color: '#15803d', lineHeight: 1.2 }}>MI MIFTAHUL KHOIR 1 KARANGREJO</div>
                                      <div style={{ fontSize: '8.5pt' }}>NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan</div>
                                      {/* Konten cetak */}
                                      <div className="overflow-y-auto w-full flex-1 flex justify-center bg-gray-100 dark:bg-slate-950 print:bg-white print:block print:overflow-visible">
                                        <div
                                          id="cetak-transkrip"
                                          className="bg-white print:shadow-none shadow-xl my-6 print:my-0"
                                          style={{
                                            width: '215mm',
                                            minHeight: '330mm',
                                            padding: '12mm 15mm 18mm',
                                            fontSize: '9.5pt',
                                            fontFamily: 'serif',
                                            color: '#111',
                                          }}
                                        >
                                          {/* KOP Madrasah */}
                                          <div style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '6px' }}>
                                            {/* eslint-disable-next-line @next/next/no-img-element */}
                                            <img src="/logo.png" alt="Logo MI" style={{ width: '60px', height: '60px', objectFit: 'contain' }} />
                                            <div style={{ flex: 1, textAlign: 'center' }}>
                                              <div style={{ fontSize: '9pt' }}>YAYASAN NU MIFTAKHUL KHOIR DAMARJATI</div>
                                              <div style={{ fontSize: '15pt', fontWeight: 'bold', color: '#15803d', lineHeight: 1.2 }}>
                                                MI MIFTAHUL KHOIR 1 KARANGREJO
                                              </div>
                                              <div style={{ fontSize: '8pt' }}>
                                                NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan
                                              </div>
                                            </div>
                                            <hr style={{ borderTop: '2.5px solid #15803d', marginBottom: '4px' }} />
                                            <hr style={{ borderTop: '1px solid #15803d', marginBottom: '10px' }} />
                                          </div>
                                          <hr style={{ borderTop: '2.5px solid #15803d', marginBottom: '3px' }} />
                                          <hr style={{ borderTop: '1px solid #15803d', marginBottom: '10px' }} />

                                          {/* Judul */}
                                          <div style={{ textAlign: 'center', marginBottom: '10px' }}>
                                            <div style={{ fontSize: '12pt', fontWeight: 'bold', textDecoration: 'underline', textTransform: 'uppercase', letterSpacing: '1px' }}>
                                              Transkrip Riwayat Nilai Rapor
                                            </div>
                                            <div style={{ fontSize: '9pt', marginTop: '2px' }}>Tahun Pelajaran 2022/2023 s.d. 2025/2026</div>
                                            {/* Judul */}
                                            <div style={{ textAlign: 'center', marginBottom: '10px' }}>
                                              <div
                                                style={{
                                                  fontSize: '11.5pt',
                                                  fontWeight: 'bold',
                                                  textDecoration: 'underline',
                                                  textTransform: 'uppercase',
                                                  letterSpacing: '0.8px',
                                                }}
                                              >
                                                Rekap Transkrip Riwayat Nilai Rapor Sementara
                                              </div>
                                              <div style={{ fontSize: '8.5pt', marginTop: '2px' }}>
                                                Tahun Pelajaran 2022/2023 s.d. 2025/2026 (Status Aktif TP 2026/2027)
                                              </div>
                                            </div>

                                            {/* Identitas Siswa */}
                                            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '10px', fontSize: '9.5pt' }}>
                                              <tbody>
                                                <tr>
                                                  <td style={{ width: '130px', padding: '2px 4px' }}>Nama Siswa</td>
                                                  <td style={{ width: '12px' }}>:</td>
                                                  <td style={{ fontWeight: 'bold' }}>{student.nama_siswa}</td>
                                                </tr>
                                                <tr>
                                                  <td style={{ padding: '2px 4px' }}>NISN</td>
                                                  <td>:</td>
                                                  <td style={{ fontFamily: 'monospace' }}>{student.nisn}</td>
                                                </tr>
                                                <tr>
                                                  <td style={{ padding: '2px 4px' }}>Kelas Aktif 2026/2027</td>
                                                  <td>:</td>
                                                  <td>{student.kelas_2026_2027}</td>
                                                </tr>
                                                <tr>
                                                  <td style={{ padding: '2px 4px' }}>Rata-Rata Kumulatif</td>
                                                  <td>:</td>
                                                  <td style={{ fontWeight: 'bold' }}>
                                                    {student.rata_rata_kumulatif !== null ? Number(student.rata_rata_kumulatif).toFixed(2) : '–'}
                                                  </td>
                                                </tr>
                                              </tbody>
                                            </table>
                                            {/* Identitas Siswa (Tanpa NIS) */}
                                            <table style={{ width: '100%', borderCollapse: 'collapse', marginBottom: '10px', fontSize: '9pt' }}>
                                              <tbody>
                                                <tr>
                                                  <td style={{ width: '140px', padding: '2px 4px' }}>Nama Siswa</td>
                                                  <td style={{ width: '12px' }}>:</td>
                                                  <td style={{ fontWeight: 'bold' }}>{student.nama_siswa}</td>
                                                </tr>
                                                <tr>
                                                  <td style={{ padding: '2px 4px' }}>NISN</td>
                                                  <td>:</td>
                                                  <td style={{ fontFamily: 'monospace' }}>{student.nisn}</td>
                                                </tr>
                                                <tr>
                                                  <td style={{ padding: '2px 4px' }}>Kelas Aktif 2026/2027</td>
                                                  <td>:</td>
                                                  <td>{student.kelas_2026_2027}</td>
                                                </tr>
                                                <tr>
                                                  <td style={{ padding: '2px 4px' }}>Rata-Rata Kumulatif</td>
                                                  <td>:</td>
                                                  <td style={{ fontWeight: 'bold' }}>
                                                    {student.rata_rata_kumulatif !== null ? Number(student.rata_rata_kumulatif).toFixed(2) : '–'}
                                                  </td>
                                                </tr>
                                              </tbody>
                                            </table>

                                            {/* Tabel Rekapitulasi Nilai Per Semester */}
                                            {grades.map((g, idx) => {
                                              {/* Tabel Rekapitulasi Nilai Per Semester */ }
                                              {
                                                grades.length === 0 ? (
                                                  <div
                                                    style={{
                                                      padding: '12px',
                                                      border: '1px dashed #cbd5e1',
                                                      textAlign: 'center',
                                                      fontSize: '9pt',
                                                      fontStyle: 'italic',
                                                      color: '#475569',
                                                      marginBottom: '14px',
                                                    }}
                                                  >
                                                    Belum memiliki riwayat nilai rapor dari semester sebelumnya.
                                                  </div>
                                                ) : (
                                                  grades.map((g, idx) => {
                                                    const subjects = getActiveSubjectsForGrade(g);
                                                    const isEmpty = isGradeEmptyRecord(g);
                                                    return (
                                                      <div key={g.grade_record_id} style={{ marginBottom: '10px', pageBreakInside: 'avoid' }}>
                                                        <div style={{ backgroundColor: '#f0fdf4', border: '1px solid #bbf7d0', borderRadius: '4px', padding: '3px 8px', marginBottom: '4px', fontWeight: 'bold', fontSize: '9pt' }}>
                                                          {idx + 1}. {g.kelas_historis} — {g.tahun_ajaran} Semester {g.semester} ({g.kurikulum})
                                                          <div key={g.grade_record_id || idx} style={{ marginBottom: '9px', pageBreakInside: 'avoid' }}>
                                                            <div
                                                              style={{
                                                                backgroundColor: '#f0fdf4',
                                                                border: '1px solid #bbf7d0',
                                                                borderRadius: '3px',
                                                                padding: '3px 8px',
                                                                marginBottom: '3px',
                                                                fontWeight: 'bold',
                                                                fontSize: '8.5pt',
                                                              }}
                                                            >
                                                              {idx + 1}. {g.kelas_historis} — Tahun Ajaran {g.tahun_ajaran} Semester {g.semester} ({g.kurikulum})
                                                            </div>
                                                            {isEmpty ? (
                                                              <div style={{ padding: '4px 8px', fontSize: '8.5pt', fontStyle: 'italic', color: '#92400e' }}>
                                                                <div style={{ padding: '4px 8px', fontSize: '8pt', fontStyle: 'italic', color: '#92400e' }}>
                                                                  Data Nilai Belum Tersedia
                                                                </div>
                                                                ) : (
                                                                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8.5pt' }}>
                                                                  <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '8pt' }}>
                                                                    <thead>
                                                                      <tr style={{ backgroundColor: '#f8fafc' }}>
                                                                        <th style={{ border: '0.5px solid #cbd5e1', padding: '2px 4px', textAlign: 'left', width: '20px' }}>No</th>
                                                                        <th style={{ border: '0.5px solid #cbd5e1', padding: '2px 4px', textAlign: 'left' }}>Mata Pelajaran</th>
                                                                        <th style={{ border: '0.5px solid #cbd5e1', padding: '2px 4px', textAlign: 'center', width: '55px' }}>Nilai</th>
                                                                        <th style={{ border: '0.5px solid #94a3b8', padding: '2px 4px', textAlign: 'center', width: '24px' }}>No</th>
                                                                        <th style={{ border: '0.5px solid #94a3b8', padding: '2px 4px', textAlign: 'left' }}>Mata Pelajaran</th>
                                                                        <th style={{ border: '0.5px solid #94a3b8', padding: '2px 4px', textAlign: 'center', width: '60px' }}>Nilai</th>
                                                                      </tr>
                                                                    </thead>
                                                                    <tbody>
                                                                      {subjects.map((s, si) => (
                                                                        <tr key={s.key}>
                                                                          <td style={{ border: '0.5px solid #cbd5e1', padding: '1.5px 4px', textAlign: 'center' }}>{si + 1}</td>
                                                                          <td style={{ border: '0.5px solid #cbd5e1', padding: '1.5px 4px' }}>{s.label}</td>
                                                                          <td style={{ border: '0.5px solid #cbd5e1', padding: '1.5px 4px', textAlign: 'center', fontFamily: 'monospace' }}>{formatNilai(s.nilai)}</td>
                                                                          <td style={{ border: '0.5px solid #94a3b8', padding: '1.5px 4px', textAlign: 'center' }}>{si + 1}</td>
                                                                          <td style={{ border: '0.5px solid #94a3b8', padding: '1.5px 4px' }}>{s.label}</td>
                                                                          <td style={{ border: '0.5px solid #94a3b8', padding: '1.5px 4px', textAlign: 'center', fontFamily: 'monospace' }}>
                                                                            {formatNilai(s.nilai)}
                                                                          </td>
                                                                        </tr>
                                                                      ))}
                                                                      <tr style={{ fontWeight: 'bold', backgroundColor: '#f0fdf4' }}>
                                                                        <td colSpan={2} style={{ border: '0.5px solid #cbd5e1', padding: '2px 4px', textAlign: 'right' }}>
                                                                          <td colSpan={2} style={{ border: '0.5px solid #94a3b8', padding: '2px 4px', textAlign: 'right' }}>
                                                                            Rata-Rata Semester
                                                                            {g.kurikulum === 'K13' && g.rata_ki3 !== null && ` (KI-3: ${formatNilai(g.rata_ki3)}, KI-4: ${formatNilai(g.rata_ki4)})`}
                                                                            {g.kurikulum === 'K13' &&
                                                                              g.rata_ki3 !== null &&
                                                                              ` (KI-3: ${formatNilai(g.rata_ki3)}, KI-4: ${formatNilai(g.rata_ki4)})`}
                                                                          </td>
                                                                          <td style={{ border: '0.5px solid #cbd5e1', padding: '2px 4px', textAlign: 'center', fontFamily: 'monospace' }}>
                                                                            <td style={{ border: '0.5px solid #94a3b8', padding: '2px 4px', textAlign: 'center', fontFamily: 'monospace' }}>
                                                                              {formatNilai(g.rata_rata_semester)}
                                                                            </td>
                                                                          </tr>
                                                                        </tbody>
                                                                      </table>
                  )}
                                                                    </div>
                                                                    );
            })}
            })
          )}

                                                                    {/* Tanda Tangan */}
                                                                    <div style={{ marginTop: '20px', display: 'flex', justifyContent: 'space-between', fontSize: '9.5pt' }}>
                                                                      {/* Wali Kelas */}
                                                                      <div style={{ textAlign: 'center', width: '45%' }}>
                                                                        <div>Wali Kelas,</div>
                                                                        <div style={{ height: '48px' }} />
                                                                        <div style={{ borderTop: '1px solid #000', paddingTop: '3px' }}>_______________________</div>
                                                                        {/* Tanda Tangan (Karangrejo + Tanggal Cetak, Tanpa NIP) */}
                                                                        <div style={{ marginTop: '18px', display: 'flex', justifyContent: 'space-between', fontSize: '9pt', pageBreakInside: 'avoid' }}>
                                                                          <div style={{ textAlign: 'center', width: '44%' }}>
                                                                            <div style={{ visibility: 'hidden' }}>Karangrejo, {tanggal}</div>
                                                                            <div>Wali Kelas {student.kelas_2026_2027},</div>
                                                                            <div style={{ height: '48px' }} />
                                                                            <div>
                                                                              <strong>
                                                                                <u>{waliNama}</u>
                                                                              </strong>
                                                                            </div>
                                                                            {/* Kepala Madrasah */}
                                                                            <div style={{ textAlign: 'center', width: '45%' }}>
                                                                              <div>Karangrejo, {tanggal}</div>
                                                                              <div>Mengetahui Kepala Madrasah,</div>
                                                                              <div style={{ height: '32px' }} />
                                                                              <div style={{ borderTop: '1px solid #000', paddingTop: '3px' }}>
                                                                                <strong><u>Nur Su&apos;ud, S.Pd.I.</u></strong>
                                                                              </div>
                                                                            </div>
                                                                            <div style={{ textAlign: 'center', width: '44%' }}>
                                                                              <div>Karangrejo, {tanggal}</div>
                                                                              <div>Mengetahui Kepala Madrasah,</div>
                                                                              <div style={{ height: '48px' }} />
                                                                              <div>
                                                                                <strong>
                                                                                  <u>{kepalaNama}</u>
                                                                                </strong>
                                                                              </div>
                                                                            </div>
                                                                          </div>
                                                                        </div>
                                                                      </div>

                                                                      {/* Print styles */}
                                                                      {/* Print styles — DashboardLayout already applies print:hidden to Sidebar & Header */}
                                                                      <style>{`
        @media print {
          @page { size: 215mm 330mm; margin: 0; }
          body > * { display: none !important; }
          .print-area, #cetak-transkrip { display: block !important; }
          .no-print { display: none !important; }
          #cetak-transkrip { margin: 0 !important; box-shadow: none !important; }
          body { background: #fff !important; }
          #cetak-transkrip { margin: 0 !important; box-shadow: none !important; width: 215mm !important; }
        }
      `}</style>
                                                                    </>
                                                                  </div>
                                                                  );
}

                                                                  // ─────────────────────────────────────────────────────────────────────────────
                                                                  // Komponen: Tabel Daftar Siswa
                                                                  // ─────────────────────────────────────────────────────────────────────────────
                                                                  function StudentListTable({students, onSelect, loading}) {
                                                                    function StudentListTable({ students, onSelect, loading, referenceAvg, offset = 0 }) {
                                                                      if (loading) {
                                                                        return (
                                                                          <div className="flex justify-center py-16">
                                                                            <div className="animate-spin w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full" />
                                                                          </div>
                                                                        );
                                                                      }

                                                                      if (!students || students.length === 0) {
                                                                        return (
                                                                          <div className="text-center py-14 text-slate-400 dark:text-slate-500">
                                                                            <Icon d="M15.75 15.75l-2.489-2.489m0 0a3.375 3.375 0 1 0-4.773-4.773 3.375 3.375 0 0 0 4.774 4.774ZM21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" className="w-10 h-10 mx-auto mb-3" />
                                                                            <p className="font-medium">Tidak ada siswa ditemukan</p>
                                                                            <p className="text-sm mt-1">Coba ubah filter atau kata pencarian.</p>
                                                                            <div className="text-center py-14 text-slate-400 dark:text-slate-500 bg-white dark:bg-slate-900/40 rounded-2xl border border-slate-200 dark:border-white/10">
                                                                              <Icon
                                                                                d="M15.75 15.75l-2.489-2.489m0 0a3.375 3.375 0 1 0-4.773-4.773 3.375 3.375 0 0 0 4.774 4.774ZM21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z"
                                                                                className="w-10 h-10 mx-auto mb-3"
                                                                              />
                                                                              <p className="font-medium text-slate-600 dark:text-slate-300">Tidak ada siswa ditemukan</p>
                                                                              <p className="text-sm mt-1">Coba ubah filter kelas atau kata kunci pencarian.</p>
                                                                            </div>
                                                                            );
  }

                                                                            return (
                                                                            <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10">
                                                                              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/40">
                                                                                <table className="w-full text-sm">
                                                                                  <thead className="bg-slate-50 dark:bg-slate-800/80">
                                                                                    <tr>
                                                                                      <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 w-10">No</th>
                                                                                      <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">Nama Siswa</th>
                                                                                      <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 hidden sm:table-cell">NISN</th>
                                                                                      <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400 hidden md:table-cell">L/P</th>
                                                                                      <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 hidden lg:table-cell">Kelas</th>
                                                                                      <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">Kelas</th>
                                                                                      <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400 hidden lg:table-cell">Sem.</th>
                                                                                      <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">Rata-Rata</th>
                                                                                      <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400 w-20">Aksi</th>
                                                                                      <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400 w-24">Aksi</th>
                                                                                    </tr>
                                                                                  </thead>
                                                                                  <tbody className="divide-y divide-slate-100 dark:divide-white/5">
                                                                                    {students.map((s, idx) => {
                                                                                      const badge = getAverageBenchmarkBadge(s.rata_rata_kumulatif, null);
                                                                                      const badge = getAverageBenchmarkBadge(s.rata_rata_kumulatif, referenceAvg);
                                                                                      return (
                                                                                        <tr key={s.student_id} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                                                                                          <td className="px-3 py-2.5 text-xs text-slate-400">{idx + 1}</td>
                                                                                          <td className="px-3 py-2.5 text-xs text-slate-400">{offset + idx + 1}</td>
                                                                                          <td className="px-3 py-2.5">
                                                                                            <span className="font-semibold text-slate-800 dark:text-white">{s.nama_siswa}</span>
                                                                                            <span className="block sm:hidden text-xs text-slate-400 font-mono">{s.nisn}</span>
                                                                                          </td>
                                                                                          <td className="px-3 py-2.5 font-mono text-xs text-slate-500 dark:text-slate-400 hidden sm:table-cell">{s.nisn}</td>
                                                                                          <td className="px-3 py-2.5 font-mono text-xs text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                                                                                            {s.nisn}
                                                                                          </td>
                                                                                          <td className="px-3 py-2.5 text-center hidden md:table-cell">
                                                                                            <span className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${s.jenis_kelamin === 'L' ? 'bg-sky-100 text-sky-700 dark:bg-sky-800/40 dark:text-sky-300' : 'bg-pink-100 text-pink-700 dark:bg-pink-800/40 dark:text-pink-300'}`}>
                                                                                              {s.jenis_kelamin}
                                                                                            </span>
                                                                                            {s.jenis_kelamin ? (
                                                                                              <span
                                                                                                className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${s.jenis_kelamin === 'L'
                                                                                                  ? 'bg-sky-100 text-sky-700 dark:bg-sky-800/40 dark:text-sky-300'
                                                                                                  : 'bg-pink-100 text-pink-700 dark:bg-pink-800/40 dark:text-pink-300'
                                                                                                  }`}
                                                                                              >
                                                                                                {s.jenis_kelamin}
                                                                                              </span>
                                                                                            ) : (
                                                                                              <span className="text-xs text-slate-400">–</span>
                                                                                            )}
                                                                                          </td>
                                                                                          <td className="px-3 py-2.5 text-xs text-slate-600 dark:text-slate-300 hidden lg:table-cell">{s.kelas_2026_2027}</td>
                                                                                          <td className="px-3 py-2.5 text-center text-xs text-slate-500 hidden lg:table-cell">{s.total_semester_tercatat || 0}</td>
                                                                                          <td className="px-3 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                                                                                            {s.kelas_2026_2027}
                                                                                          </td>
                                                                                          <td className="px-3 py-2.5 text-center text-xs text-slate-500 hidden lg:table-cell">
                                                                                            {s.total_semester_tercatat || 0}
                                                                                          </td>
                                                                                          <td className="px-3 py-2.5 text-center">
                                                                                            <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${badge.badgeClass}`}>
                                                                                              {s.rata_rata_kumulatif !== null ? Number(s.rata_rata_kumulatif).toFixed(2) : '–'}
                                                                                              <span
                                                                                                className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-semibold border ${badge.badgeClass}`}
                                                                                                title={badge.label}
                                                                                              >
                                                                                                {s.rata_rata_kumulatif !== null ? Number(s.rata_rata_kumulatif).toFixed(2) : 'Belum Ada'}
                                                                                              </span>
                                                                                          </td>
                                                                                          <td className="px-3 py-2.5 text-center">
                                                                                            <button
                                                                                              onClick={() => onSelect(s.student_id)}
                                                                                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-900/30 dark:hover:bg-emerald-900/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold transition-colors"
                                                                                            >
                                                                                              <Icon d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.964-7.178Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z" className="w-3.5 h-3.5" />
                                                                                              <Icon
                                                                                                d="M2.036 12.322a1.012 1.012 0 0 1 0-.639C3.423 7.51 7.36 4.5 12 4.5c4.638 0 8.573 3.007 9.963 7.178.07.207.07.431 0 .639C20.577 16.49 16.64 19.5 12 19.5c-4.638 0-8.573-3.007-9.964-7.178Z M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z"
                                                                                                className="w-3.5 h-3.5"
                                                                                              />
                                                                                              Lihat
                                                                                            </button>
                                                                                          </td>
                                                                                        </tr>
                                                                                      );
                                                                                    })}
                                                                                  </tbody>
                                                                                </table>
                                                                              </div>
                                                                              );
}

                                                                              // ─────────────────────────────────────────────────────────────────────────────
                                                                              // Komponen Utama: NilaiRaporPage
                                                                              // ─────────────────────────────────────────────────────────────────────────────
                                                                              export default function NilaiRaporPage() {
  const {user} = useAuth();
                                                                              const isMurid = user?.role === 'Murid';
                                                                              const isWaliKelas = user?.role === 'Wali Kelas';
                                                                              const canPrint = !isMurid; // Murid tidak boleh cetak
                                                                              const canPrint = !isMurid;

                                                                              // State untuk mode non-Murid (daftar siswa)
                                                                              const [kelasFilter, setKelasFilter] = useState(isWaliKelas ? (user?.rombel || '') : '');
                                                                              const [kelasFilter, setKelasFilter] = useState(isWaliKelas ? user?.rombel || '' : '');
                                                                              const [allowedClasses, setAllowedClasses] = useState(CLASSES_LATIN);
                                                                              const [referenceAvg, setReferenceAvg] = useState(null);
                                                                              const [search, setSearch] = useState('');
                                                                              const [debouncedSearch, setDebouncedSearch] = useState('');
                                                                              const [page, setPage] = useState(1);
                                                                              const [students, setStudents] = useState([]);
                                                                              const [total, setTotal] = useState(0);
                                                                              const [listLoading, setListLoading] = useState(false);
                                                                              const [listError, setListError] = useState('');

                                                                              // State untuk modal detail
                                                                              // State untuk modal detail & print
                                                                              const [selectedStudentId, setSelectedStudentId] = useState(null);

                                                                              // State untuk cetak
                                                                              const [printData, setPrintData] = useState(null);

                                                                              // State untuk mode Murid
                                                                              // State untuk mode Murid (view-only)
                                                                              const [muridData, setMuridData] = useState(null);
                                                                              const [muridLoading, setMuridLoading] = useState(false);
                                                                              const [muridError, setMuridError] = useState('');
                                                                              const [muridActiveSem, setMuridActiveSem] = useState(0);

                                                                              // Debounce search
                                                                              // Debounce search & reset page
                                                                              const debounceRef = useRef(null);
  useEffect(() => {
                                                                                clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => setDebouncedSearch(search), 400);
    debounceRef.current = setTimeout(() => {
                                                                                setDebouncedSearch(search);
                                                                              setPage(1);
    }, 400);
    return () => clearTimeout(debounceRef.current);
  }, [search]);

  // Fetch daftar siswa (non-Murid)
  const fetchStudents = useCallback(async () => {
    if (isMurid) return;
                                                                              if (!user || isMurid) return;
                                                                              setListLoading(true);
                                                                              setListError('');
                                                                              try {
      const params = new URLSearchParams();
                                                                              if (kelasFilter) params.set('kelas', kelasFilter);
                                                                              if (debouncedSearch) params.set('search', debouncedSearch);
                                                                              params.set('page', String(page));
                                                                              params.set('limit', String(PAGE_LIMIT));
                                                                              const data = await fetchWithAuth(`/api/nilai-rapor/students?${params.toString()}`);
                                                                              setStudents(data.students || []);
                                                                              setTotal(data.total || 0);
                                                                              if (Array.isArray(data.allowedClasses)) setAllowedClasses(data.allowedClasses);
                                                                              setReferenceAvg(data.referenceAvg ?? null);
    } catch (err) {
                                                                                setListError(err.message);
    } finally {
                                                                                setListLoading(false);
    }
  }, [isMurid, kelasFilter, debouncedSearch]);
  }, [user, isMurid, kelasFilter, debouncedSearch, page]);

  useEffect(() => {
    if (!isMurid) fetchStudents();
  }, [isMurid, fetchStudents]);
                                                                              if (user && !isMurid) fetchStudents();
  }, [user, isMurid, fetchStudents]);

  // Fetch data Murid sendiri
  useEffect(() => {
    if (!isMurid) return;
                                                                              if (!user || !isMurid) return;
                                                                              setMuridLoading(true);
                                                                              fetchWithAuth('/api/nilai-rapor/me')
      .then((res) => {setMuridData(res); setMuridLoading(false); })
      .catch((err) => {setMuridError(err.message); setMuridLoading(false); });
  }, [isMurid]);
      .then((res) => {
                                                                                setMuridData(res);
                                                                              setMuridLoading(false);
      })
      .catch((err) => {
                                                                                setMuridError(err.message);
                                                                              setMuridLoading(false);
      });
  }, [user, isMurid]);

  // Handler cetak
  const handlePrint = useCallback((data) => {
                                                                                setPrintData(data);
  }, []);

                                                                              // ── Render mode Murid ──────────────────────────────────────────────────────
                                                                              // ── Render mode Murid (View-Only, Tanpa Cetak) ────────────────────────────
                                                                              if (isMurid) {
    return (
                                                                              <div className="max-w-2xl mx-auto px-4 py-6 space-y-5">
                                                                                <div className="mb-2">
                                                                                  <h1 className="text-xl font-bold text-slate-800 dark:text-white">Nilai Rapor Saya</h1>
                                                                                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">Riwayat nilai semester dari tahun ajaran 2022/2023</p>
                                                                                  <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                                                                                    Riwayat nilai rapor semester (tampilan lihat saja)
                                                                                  </p>
                                                                                </div>

                                                                                {muridLoading && (
                                                                                  <div className="flex justify-center py-16">
                                                                                    <div className="animate-spin w-8 h-8 border-4 border-emerald-500 border-t-transparent rounded-full" />
                                                                                  </div>
                                                                                )}

                                                                                {muridError && (
          <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 text-red-600 text-sm">{muridError}</div>
          <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 text-red-600 text-sm">
            {muridError}
          </div>
                                                                                )}

                                                                                {!muridLoading && !muridError && muridData && (
                                                                                  <>
                                                                                    {muridData.student ? (
                                                                                      <StudentIdentityCard student={muridData.student} />
                                                                                    ) : (
                                                                                      <div className="text-center py-14">
                                                                                        <div className="w-16 h-16 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center mb-4">
                                                                                          <Icon d="M9 12h3.75M9 15h3.75M9 18h3.75m3 .75H18a2.25 2.25 0 0 0 2.25-2.25V6.108c0-1.135-.845-2.098-1.976-2.192a48.424 48.424 0 0 0-1.123-.08m-5.801 0c-.065.21-.1.433-.1.664 0 .414.336.75.75.75h4.5a.75.75 0 0 0 .75-.75 2.25 2.25 0 0 0-.1-.664m-5.8 0A2.251 2.251 0 0 1 13.5 2.25H15c1.012 0 1.867.668 2.15 1.586m-5.8 0c-.376.023-.75.05-1.124.08C9.095 4.01 8.25 4.973 8.25 6.108V8.25m0 0H4.875c-.621 0-1.125.504-1.125 1.125v11.25c0 .621.504 1.125 1.125 1.125h9.75c.621 0 1.125-.504 1.125-1.125V9.375c0-.621-.504-1.125-1.125-1.125H8.25ZM6.75 12h.008v.008H6.75V12Zm0 3h.008v.008H6.75V15Zm0 3h.008v.008H6.75V18Z" className="w-8 h-8 text-slate-400" />
                                                                                        </div>
                                                                                        <p className="font-semibold text-slate-600 dark:text-slate-300">Riwayat Nilai Belum Tersedia</p>
                                                                                        <p className="text-sm text-slate-400 dark:text-slate-500 mt-1">
                                                                                          {muridData.message || 'Data nilai kamu belum tercatat pada sistem ini.'}
                                                                                        </p>
                                                                                      </div>
            {muridData.student && (
                                                                                      <StudentIdentityCard student={muridData.student} referenceAvg={muridData.classAvg} />
                                                                                    )}

                                                                                    {muridData.grades?.length > 0 && <TrendChart chartData={muridData.chartData} />}

                                                                                    {muridData.grades?.length > 0 && (
                                                                                      <div className="space-y-4">
                                                                                        <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                                                                                          Riwayat Per Semester
                                                                                        </h3>
                                                                                        <div className="flex flex-wrap gap-2">
                                                                                          {muridData.grades.map((g, idx) => (
                                                                                            <button
                                                                                              key={g.grade_record_id}
                                                                                              onClick={() => setMuridActiveSem(idx)}
                                                                                              className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${muridActiveSem === idx
                                                                                                ? 'bg-emerald-600 text-white'
                                                                                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                                                                                }`}
                                                                                            >
                                                                                              {g.kelas_historis} · {g.tahun_ajaran} {g.semester}
                                                                                            </button>
                                                                                          ))}
                                                                                          {muridData.grades?.length > 0 ? (
                                                                                            <>
                                                                                              <TrendChart chartData={muridData.chartData} />
                                                                                              <div className="space-y-4">
                                                                                                <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                                                                                                  Riwayat Per Semester ({muridData.grades.length} semester)
                                                                                                </h3>
                                                                                                <div className="flex flex-wrap gap-2">
                                                                                                  {muridData.grades.map((g, idx) => (
                                                                                                    <button
                                                                                                      key={g.grade_record_id || `${g.tahun_ajaran}-${g.semester_kode}`}
                                                                                                      onClick={() => setMuridActiveSem(idx)}
                                                                                                      className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${muridActiveSem === idx
                                                                                                        ? 'bg-emerald-600 text-white'
                                                                                                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                                                                                                        }`}
                                                                                                    >
                                                                                                      {g.kelas_historis} · {g.tahun_ajaran} {g.semester}
                                                                                                    </button>
                                                                                                  ))}
                                                                                                </div>
                                                                                                {muridData.grades[muridActiveSem] && (
                                                                                                  <SemesterGradeTable
                                                                                                    grade={muridData.grades[muridActiveSem]}
                                                                                                    cumulativeAvg={muridData.student?.rata_rata_kumulatif}
                                                                                                  />
                                                                                                )}
                                                                                              </div>
                                                                                              {muridData.grades[muridActiveSem] && (
                                                                                                <SemesterGradeTable grade={muridData.grades[muridActiveSem]} />
                                                                                              )}
                                                                                            </div>
                                                                                        </>
                                                                                        ) : (
                                                                                        <EmptyGradesState message={muridData.message} />
            )}
                                                                                      </>
                                                                                    )}
                                                                                  </div>
                                                                                );
  }

                                                                                const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

                                                                                // ── Render mode Guru/Admin/Wali Kelas/Kepala Madrasah ─────────────────────
                                                                                return (
                                                                                <div className="px-4 py-6 space-y-5 max-w-5xl mx-auto">
                                                                                  {/* Judul */}
                                                                                  <div>
                                                                                    <h1 className="text-xl font-bold text-slate-800 dark:text-white">Riwayat Nilai Rapor</h1>
                                                                                    <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                                                                                      Data riwayat nilai siswa aktif TP 2026/2027 — kelas {isWaliKelas ? user?.rombel : '2A s.d. 6B'}
                                                                                    </p>
                                                                                  </div>
                                                                                  <>
                                                                                    <div className={`px-4 py-6 space-y-5 max-w-5xl mx-auto ${printData ? 'print:hidden' : ''}`}>
                                                                                      <div>
                                                                                        <h1 className="text-xl font-bold text-slate-800 dark:text-white">Riwayat Nilai Rapor</h1>
                                                                                        <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
                                                                                          Rekam jejak nilai rapor siswa aktif TP 2026/2027 —{' '}
                                                                                          {isWaliKelas ? user?.rombel : user?.role === 'Guru Mapel' ? 'Kelas yang diajar' : 'Kelas 1A s.d. 6B'}
                                                                                        </p>
                                                                                      </div>

                                                                                      {/* Filter Bar */}
                                                                                      <div className="flex flex-wrap gap-3 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-white/10">
                                                                                        {/* Filter kelas — hanya untuk Admin & Kepala Madrasah (Wali Kelas locked) */}
                                                                                        {!isWaliKelas && user?.role !== 'Guru Mapel' && (
                                                                                          <select
                                                                                            value={kelasFilter}
                                                                                            onChange={(e) => setKelasFilter(e.target.value)}
                                                                                            className="flex-1 min-w-[140px] px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-emerald-400 focus:outline-none"
                                                                                          >
                                                                                            <option value="">Semua Kelas</option>
                                                                                            {CLASSES_LATIN.filter((k) => !k.startsWith('Kelas 1')).map((k) => (
                                                                                              <option key={k} value={k}>{k}</option>
                                                                                            ))}
                                                                                          </select>
                                                                                        )}
                                                                                        {/* Filter Bar */}
                                                                                        <div className="flex flex-wrap items-center gap-3 p-4 bg-slate-50 dark:bg-slate-800/50 rounded-xl border border-slate-200 dark:border-white/10">
                                                                                          {!isWaliKelas && allowedClasses.length > 0 && (
                                                                                            <select
                                                                                              value={kelasFilter}
                                                                                              onChange={(e) => {
                                                                                                setKelasFilter(e.target.value);
                                                                                                setPage(1);
                                                                                              }}
                                                                                              className="flex-1 min-w-[150px] px-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-emerald-400 focus:outline-none"
                                                                                            >
                                                                                              <option value="">Semua Kelas</option>
                                                                                              {allowedClasses.map((k) => (
                                                                                                <option key={k} value={k}>
                                                                                                  {k}
                                                                                                </option>
                                                                                              ))}
                                                                                            </select>
                                                                                          )}

                                                                                          {/* Search */}
                                                                                          <div className="flex-1 min-w-[200px] relative">
                                                                                            <input
                                                                                              type="text"
                                                                                              value={search}
                                                                                              onChange={(e) => setSearch(e.target.value)}
                                                                                              placeholder="Cari nama / NISN..."
                                                                                              className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-emerald-400 focus:outline-none"
                                                                                            />
                                                                                            <Icon d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z" className="absolute left-2.5 top-2.5 w-4 h-4 text-slate-400" />
                                                                                            <div className="flex-1 min-w-[200px] relative">
                                                                                              <input
                                                                                                type="text"
                                                                                                value={search}
                                                                                                onChange={(e) => setSearch(e.target.value)}
                                                                                                placeholder="Cari nama siswa / NISN..."
                                                                                                className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 text-sm text-slate-700 dark:text-slate-200 focus:ring-2 focus:ring-emerald-400 focus:outline-none"
                                                                                              />
                                                                                              <Icon
                                                                                                d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 1 0 5.196 5.196a7.5 7.5 0 0 0 10.607 10.607Z"
                                                                                                className="absolute left-2.5 top-2.5 w-4 h-4 text-slate-400"
                                                                                              />
                                                                                            </div>

                                                                                            <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400 font-medium">
                                                                                              <span>{total} siswa</span>
                                                                                              {referenceAvg !== null && (
                                                                                                <span className="px-2 py-1 rounded-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-white/10">
                                                                                                  Acuan rata-rata: <strong>{Number(referenceAvg).toFixed(2)}</strong>
                                                                                                </span>
                                                                                              )}
                                                                                            </div>
                                                                                          </div>

                                                                                          <span className="flex items-center text-xs text-slate-500 dark:text-slate-400 font-medium">
                                                                                            {total} siswa
                                                                                          </span>
                                                                                        </div>
                                                                                        {listError && (
                                                                                          <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 text-red-600 text-sm">
                                                                                            {listError}
                                                                                          </div>
                                                                                        )}

                                                                                        {/* Error */}
                                                                                        {listError && (
                                                                                          <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 text-red-600 text-sm">{listError}</div>
                                                                                        )}
                                                                                        <StudentListTable
                                                                                          students={students}
                                                                                          loading={listLoading}
                                                                                          referenceAvg={referenceAvg}
                                                                                          offset={(page - 1) * PAGE_LIMIT}
                                                                                          onSelect={(id) => setSelectedStudentId(id)}
                                                                                        />

                                                                                        {/* Tabel */}
                                                                                        <StudentListTable
                                                                                          students={students}
                                                                                          loading={listLoading}
                                                                                          onSelect={(id) => setSelectedStudentId(id)}
                                                                                        />
                                                                                        {/* Pagination */}
                                                                                        {total > PAGE_LIMIT && (
                                                                                          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 pt-1">
                                                                                            <span>
                                                                                              Halaman {page} dari {totalPages} ({total} siswa)
                                                                                            </span>
                                                                                            <div className="flex gap-2">
                                                                                              <button
                                                                                                disabled={page <= 1}
                                                                                                onClick={() => setPage((p) => Math.max(1, p - 1))}
                                                                                                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors font-medium"
                                                                                              >
                                                                                                Sebelumnya
                                                                                              </button>
                                                                                              <button
                                                                                                disabled={page >= totalPages}
                                                                                                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                                                                                                className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 disabled:opacity-40 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors font-medium"
                                                                                              >
                                                                                                Berikutnya
                                                                                              </button>
                                                                                            </div>
                                                                                          </div>
                                                                                        )}
                                                                                      </div>

                                                                                      {/* Modal detail */}
                                                                                      {selectedStudentId && (
                                                                                        <StudentDetailModal
                                                                                          studentId={selectedStudentId}
                                                                                          onClose={() => setSelectedStudentId(null)}
                                                                                          canPrint={canPrint}
                                                                                          onPrint={handlePrint}
                                                                                        />
                                                                                      )}

                                                                                      {/* Print overlay */}
                                                                                      {printData && (
        <PrintTranscript
          data={printData}
          onClose={() => setPrintData(null)}
        />
        <PrintTranscript data={printData} onClose={() => setPrintData(null)} />
                                                                                      )}
                                                                                    </div>
                                                                                  </>
                                                                                  );
}
