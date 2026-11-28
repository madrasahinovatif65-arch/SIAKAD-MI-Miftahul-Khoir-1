'use client';

import { useState, useCallback, useEffect, useRef } from 'react';
import useSWR from 'swr';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import {
  CLASSES_LATIN,
  MAPEL_META,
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
import * as XLSX from 'xlsx';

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
          {jkLabel && (
            <>
              <span className="mx-2">·</span>
              {jkLabel}
            </>
          )}
        </p>
        <div className="flex flex-wrap gap-2 mt-2">
          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full bg-white dark:bg-white/10 border border-emerald-200 dark:border-emerald-700/40 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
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
          label: (ctx) =>
            ctx.parsed.y !== null
              ? ` Rata-rata: ${Number(ctx.parsed.y).toFixed(2)}`
              : ' Data nilai belum tersedia',
        },
      },
    },
    scales: {
      y: {
        suggestedMin: 65,
        max: 100,
        ticks: { font: { size: 11 } },
        grid: { color: 'rgba(148, 163, 184, 0.15)' },
      },
      x: {
        ticks: { font: { size: 10 }, maxRotation: 30 },
        grid: { display: false },
      },
    },
  };

  return (
    <div className="bg-white dark:bg-slate-800/60 border border-slate-200 dark:border-white/10 rounded-2xl p-4">
      <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200 mb-3 flex items-center gap-2">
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

function SubjectTrendModal({ subject, grades, onClose }) {
  const history = grades
    .map((grade) => {
      const value = grade[subject.key];
      return {
        label: `${grade.tahun_ajaran} ${grade.semester}`,
        value: value === null || value === undefined || value === '' ? null : Number(value),
      };
    })
    .filter(({ value }) => value !== null && Number.isFinite(value));
  const chartData = {
    labels: history.map(({ label }) => label),
    datasets: [{
      label: subject.label,
      data: history.map(({ value }) => value),
      borderColor: 'rgb(16, 185, 129)',
      backgroundColor: 'rgba(16, 185, 129, 0.12)',
      tension: 0.3,
      pointRadius: 5,
      fill: true,
    }],
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section role="dialog" aria-modal="true" aria-labelledby="subject-trend-title" className="w-full max-w-2xl rounded-2xl bg-white p-5 shadow-xl dark:bg-slate-900">
        <div className="mb-4 flex items-center justify-between gap-3">
          <div>
            <h2 id="subject-trend-title" className="font-bold text-slate-800 dark:text-white">Tren Nilai {subject.label}</h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">Riwayat nilai per semester</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup grafik" className="rounded-lg px-3 py-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800">Tutup</button>
        </div>
        {history.length ? (
          <div className="h-72"><Line data={chartData} options={{ responsive: true, maintainAspectRatio: false, scales: { y: { suggestedMin: 0, suggestedMax: 100 } } }} /></div>
        ) : <p className="py-10 text-center text-sm text-slate-500">Belum ada riwayat nilai untuk mata pelajaran ini.</p>}
      </section>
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
function SemesterGradeTable({ grade, cumulativeAvg, onSubjectSelect }) {
  if (isGradeEmptyRecord(grade)) {
    return (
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
      <div className="flex flex-wrap items-center gap-2 text-xs">
        <span className="px-2.5 py-1 rounded-full bg-slate-100 dark:bg-slate-700 text-slate-700 dark:text-slate-200 font-semibold">
          {grade.kurikulum}
        </span>
        {isK13 && grade.rata_ki3 !== null && (
          <span className="px-2.5 py-1 rounded-full bg-sky-100 dark:bg-sky-800/40 text-sky-700 dark:text-sky-300 font-semibold">
            Rata-Rata KI-3 (Pengetahuan): {formatNilai(grade.rata_ki3)}
          </span>
        )}
        {isK13 && grade.rata_ki4 !== null && (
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
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400 w-10">No</th>
              <th className="text-left px-3 py-2.5 text-xs font-semibold text-slate-500 dark:text-slate-400">Mata Pelajaran</th>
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
                  <button type="button" disabled={subj.nilai === null || subj.nilai === undefined || subj.nilai === ''} onClick={() => onSubjectSelect?.(subj)} className="rounded px-2 py-1 text-emerald-700 underline decoration-dotted underline-offset-4 hover:bg-emerald-50 disabled:cursor-default disabled:text-slate-800 disabled:no-underline dark:text-emerald-300 dark:disabled:text-white dark:hover:bg-emerald-900/30" title="Lihat tren nilai mata pelajaran">
                    {formatNilai(subj.nilai)}
                  </button>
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
              <td colSpan={2} className="px-3 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300 text-right">
                Rata-Rata Semester
              </td>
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
function StudentDetailModal({ studentId, onClose, canPrint, onPrint, canEdit = false, getToken }) {
  const [activeSem, setActiveSem] = useState(0);
  const [editing, setEditing] = useState(false);
  const [editValues, setEditValues] = useState({});
  const [editNote, setEditNote] = useState('');
  const [saveMessage, setSaveMessage] = useState('');
  const [saveError, setSaveError] = useState('');

  const {
    data,
    error: swrError,
    isLoading: loading,
  } = useSWR(
    studentId ? `/api/nilai-rapor/detail?student_id=${encodeURIComponent(studentId)}` : null,
    fetchWithAuth,
    { revalidateOnFocus: false }
  );
  const error = swrError?.message || '';
  const { data: auditData, mutate: mutateAudit } = useSWR(
    canEdit && data?.student?.student_id ? `/api/nilai-rapor/changes?student_id=${encodeURIComponent(data.student.student_id)}` : null,
    fetchWithAuth,
    { revalidateOnFocus: false }
  );

  const saveChanges = async (rows, source, note) => {
    setSaveError('');
    setSaveMessage('');
    try {
      const token = await getToken();
      const response = await fetch('/api/nilai-rapor/changes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ rows, source, note }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Gagal menyimpan perubahan.');
      setSaveMessage(`${result.changed} perubahan nilai tersimpan.`);
      setEditing(false);
      await Promise.all([mutate(), mutateAudit()]);
    } catch (err) { setSaveError(err.message); }
  };

  useEffect(() => {
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = '';
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 print:hidden"
      role="dialog"
      aria-modal="true"
    >
      <div className="absolute inset-0 bg-black/40 backdrop-blur-sm" onClick={onClose} />

      <div className="relative w-full sm:max-w-3xl max-h-[94dvh] sm:max-h-[90vh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-2xl shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-white/10 flex-shrink-0">
          <h2 className="text-base font-bold text-slate-800 dark:text-white">Detail Riwayat Nilai Rapor</h2>
          <div className="flex items-center gap-2">
            {canPrint && data?.student && (
              <button
                onClick={() => onPrint(data)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold transition-colors shadow-sm"
              >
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
              {data.student && (
                <StudentIdentityCard student={data.student} referenceAvg={data.classAvg} />
              )}

              {data.grades?.length > 0 && <TrendChart chartData={data.chartData} />}

              {data.grades?.length === 0 ? (
                <EmptyGradesState />
              ) : (
                <div className="space-y-4">
                  <h3 className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Riwayat Per Semester ({data.grades.length} semester)
                  </h3>

                  {canEdit && (
                    <div className="flex flex-wrap gap-2 rounded-xl border border-amber-200 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-900/10">
                      <button type="button" onClick={() => { setEditing((value) => !value); setEditValues({}); setSaveMessage(''); }} className="rounded-lg bg-amber-600 px-3 py-2 text-xs font-semibold text-white">{editing ? 'Batal edit' : 'Edit nilai semester ini'}</button>
                    </div>
                  )}

                  {editing && data.grades[activeSem] && (() => {
                    const grade = data.grades[activeSem];
                    const activeSubjects = MAPEL_META;
                    return <div className="space-y-3 rounded-xl border border-amber-200 p-4 dark:border-amber-800">
                      <h4 className="text-sm font-bold">Edit {grade.tahun_ajaran} · {grade.semester}</h4>
                      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {activeSubjects.map((subject) => <label key={subject.key} className="text-xs font-medium">{subject.label}<input type="number" min="0" max="100" step="0.01" placeholder={formatNilai(grade[subject.key])} value={editValues[subject.key] ?? ''} onChange={(event) => setEditValues((current) => ({ ...current, [subject.key]: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-slate-900" /></label>)}
                      </div>
                      <textarea value={editNote} onChange={(event) => setEditNote(event.target.value)} maxLength={500} placeholder="Catatan koreksi (opsional)" className="w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm dark:bg-slate-900" />
                      <button type="button" onClick={() => saveChanges(Object.entries(editValues).map(([subject, value]) => ({ student_id: data.student.student_id, tahun_ajaran: grade.tahun_ajaran, semester_kode: grade.semester_kode, subject, value })), 'edit', editNote)} disabled={!Object.keys(editValues).length} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Simpan perubahan</button>
                    </div>;
                  })()}

                  {(saveMessage || saveError) && <p role="status" className={`text-sm ${saveError ? 'text-red-600' : 'text-emerald-700'}`}>{saveError || saveMessage}</p>}

                  {canEdit && <details className="rounded-xl border border-slate-200 p-3 dark:border-white/10"><summary className="cursor-pointer text-sm font-semibold">Log riwayat perubahan ({auditData?.logs?.length || 0})</summary><div className="mt-3 max-h-64 space-y-2 overflow-auto">{auditData?.logs?.length ? auditData.logs.map((log) => <div key={log.id} className="rounded-lg bg-slate-50 p-3 text-xs dark:bg-slate-800"><div className="font-semibold">{log.actor_name} · {new Date(log.changed_at).toLocaleString('id-ID')}</div><div>{log.tahun_ajaran} semester kode {log.semester_kode} · {MAPEL_META.find((subject) => subject.key === log.subject_key)?.label || log.subject_key}: {log.old_value ?? '–'} → {log.new_value ?? '–'} · {log.source}</div>{log.note && <div>Catatan: {log.note}</div>}</div>) : <p className="text-xs text-slate-500">Belum ada perubahan tercatat.</p>}</div></details>}

                  <div className="flex flex-wrap gap-2">
                    {data.grades.map((g, idx) => (
                      <button
                        key={g.grade_record_id || `${g.tahun_ajaran}-${g.semester_kode}`}
                        onClick={() => setActiveSem(idx)}
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                          activeSem === idx
                            ? 'bg-emerald-600 text-white shadow-sm'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-emerald-50 dark:hover:bg-emerald-900/20'
                        }`}
                      >
                        {g.kelas_historis} · {g.tahun_ajaran} {g.semester}
                      </button>
                    ))}
                  </div>

                  {data.grades[activeSem] && (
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
// Komponen: Halaman Cetak Transkrip F4 (Tanpa NIS, Tanpa NIP, Kota Karangrejo)
// ─────────────────────────────────────────────────────────────────────────────
function PrintTranscript({ data, onClose, studentCopy = false }) {
  const { student, grades, signers } = data;
  const tanggal = formatTanggalCetak();
  const issuedAt = new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'long',
    timeStyle: 'medium',
    timeZone: 'Asia/Jakarta',
  }).format(new Date());
  const kepalaNama = signers?.kepalaMadrasah || "Nur Su'ud, S.Pd.I.";
  const subjects = [...new Set(grades.flatMap((grade) =>
    getActiveSubjectsForGrade(grade).map(({ key, label }) => JSON.stringify([key, label]))
  ))].map((subject) => {
    const [key, label] = JSON.parse(subject);
    return { key, label };
  });
  const semesters = Array.from({ length: 12 }, (_, index) => {
    const number = index + 1;
    const grade = grades.find((item) => (Number(item.tingkat_kelas) - 1) * 2 + Number(item.semester_kode) === number);
    return { number, grade };
  });
  const semesterPages = [semesters.slice(0, 6), semesters.slice(6, 12)];

  useEffect(() => {
    if (studentCopy) return undefined;
    const timer = setTimeout(() => window.print(), 350);
    return () => clearTimeout(timer);
  }, [studentCopy]);

  const openPrintDialog = () => window.print();

  return (
      <div className="fixed inset-0 z-[100] bg-white dark:bg-slate-900 flex flex-col items-stretch print:static print:block print:bg-white">
      {/* Toolbar (non-print) */}
        <div className="print:hidden w-full flex flex-col gap-3 px-4 py-3 border-b border-slate-200 bg-white dark:bg-slate-900 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
          {studentCopy ? 'Unduh transkrip sebagai PDF melalui dialog browser' : 'Preview Transkrip (F4) — klik Cetak atau tekan Ctrl+P'}
          </span>
        <div className="flex gap-2">
          <button
            onClick={openPrintDialog}
            className="min-h-11 flex-1 sm:flex-none px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-semibold transition-colors"
          >
            {studentCopy ? 'Unduh PDF' : 'Cetak (Ctrl+P)'}
          </button>
          <button
            onClick={onClose}
            className="min-h-11 flex-1 sm:flex-none px-4 py-2 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-sm font-semibold transition-colors"
          >
            Tutup
          </button>
        </div>
      </div>

      {/* Konten cetak */}
      <div className="w-full flex-1 overflow-auto bg-gray-100 p-2 dark:bg-slate-950 print:block print:overflow-visible print:bg-white print:p-0">
        <div
          className={`mx-auto bg-white shadow-xl print:shadow-none${studentCopy ? ' transkrip-student-copy' : ''}`}
          id="cetak-transkrip"
          data-student-copy={studentCopy ? 'true' : undefined}
          style={{
            width: 'min(215mm, 100%)',
            minHeight: '330mm',
            padding: 'clamp(8mm, 4vw, 15mm)',
            fontSize: '9.5pt',
            fontFamily: 'serif',
            color: '#111',
          }}
        >
          {/* KOP Madrasah */}
          <div className="transkrip-header transkrip-header-first" style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '6px' }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/logo.png" alt="Logo MI" style={{ width: '78px', height: '78px', objectFit: 'contain' }} />
            <div style={{ flex: 1, textAlign: 'center' }}>
              <div style={{ fontSize: '11pt' }}>YAYASAN NU MIFTAKHUL KHOIR DAMARJATI</div>
              <div style={{ fontSize: '19pt', fontWeight: 'bold', color: '#15803d', lineHeight: 1.2 }}>
                MI MIFTAHUL KHOIR 1 KARANGREJO
              </div>
              <div style={{ fontSize: '9pt' }}>
                NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan
              </div>
            </div>
          </div>
          <div className="transkrip-header transkrip-header-rules" aria-hidden="true">
            <hr style={{ borderTop: '2.5px solid #15803d', marginBottom: '3px' }} />
            <hr style={{ borderTop: '1px solid #15803d', marginBottom: '10px' }} />
          </div>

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
              Rekap Transkrip Riwayat Nilai Rapor
            </div>
            <div style={{ fontSize: '8.5pt', marginTop: '2px' }}>
              Tahun Pelajaran 2022/2023 s.d. 2025/2026 (Status Aktif TP 2026/2027)
            </div>
          </div>

          {/* Rekapitulasi nilai dalam dua halaman semester */}
          {grades.length === 0 ? (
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
          ) : semesterPages.map((pageSemesters, pageIndex) => (
            <section key={pageIndex} className={`transkrip-semester-page${pageIndex ? ' transkrip-page-break' : ''}`}>
              {pageIndex > 0 && (
                <>
                  <div className="transkrip-header transkrip-header-repeat" style={{ display: 'flex', alignItems: 'center', gap: '16px', marginBottom: '6px' }}>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/logo.png" alt="Logo MI" style={{ width: '78px', height: '78px', objectFit: 'contain' }} />
                    <div style={{ flex: 1, textAlign: 'center' }}>
                      <div style={{ fontSize: '11pt' }}>YAYASAN NU MIFTAKHUL KHOIR DAMARJATI</div>
                      <div style={{ fontSize: '19pt', fontWeight: 'bold', color: '#15803d', lineHeight: 1.2 }}>MI MIFTAHUL KHOIR 1 KARANGREJO</div>
                      <div style={{ fontSize: '9pt' }}>NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan</div>
                    </div>
                  </div>
                  <div className="transkrip-header transkrip-header-repeat-rules" aria-hidden="true">
                    <hr style={{ borderTop: '2.5px solid #15803d', marginBottom: '3px' }} />
                    <hr style={{ borderTop: '1px solid #15803d', marginBottom: '10px' }} />
                  </div>
                  <div style={{ textAlign: 'center', marginBottom: '12px' }}>
                    <strong style={{ fontSize: '12pt' }}>Rekap Transkrip Riwayat Nilai Rapor</strong>
                    <div style={{ fontSize: '9pt' }}>Tahun Pelajaran 2022/2023 s.d. 2025/2026 (Status Aktif TP 2026/2027)</div>
                  </div>
                </>
              )}
              <div style={{ textAlign: 'center', fontWeight: 'bold', margin: '0 0 10px', fontSize: '12pt' }}>
                TRANSKRIP NILAI — SEMESTER {pageSemesters[0].number}–{pageSemesters[5].number}
              </div>
              <div style={{ marginBottom: '10px', fontSize: '10pt' }}>
                <div><strong>Nama:</strong> {student.nama_siswa}</div>
                <div><strong>NISN:</strong> {student.nisn}</div>
              </div>
              <table style={{ width: '100%', borderCollapse: 'collapse', tableLayout: 'fixed', fontSize: '10pt' }}>
                <thead>
                  <tr style={{ backgroundColor: '#f0fdf4' }}>
                    <th style={{ border: '0.5px solid #94a3b8', padding: '7px 5px', textAlign: 'left', width: '34%' }}>Mata Pelajaran</th>
                    {pageSemesters.map(({ number }) => <th key={number} style={{ border: '0.5px solid #94a3b8', padding: '7px 4px', textAlign: 'center' }}>Sem. {number}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {subjects.map((subject) => (
                    <tr key={subject.key}>
                      <td style={{ border: '0.5px solid #94a3b8', padding: '7px 5px' }}>{subject.label}</td>
                      {pageSemesters.map(({ number, grade }) => (
                        <td key={number} style={{ border: '0.5px solid #94a3b8', padding: '7px 3px', textAlign: 'center', fontFamily: 'monospace' }}>
                          {grade && !isGradeEmptyRecord(grade) ? formatNilai(grade[subject.key]) : '–'}
                        </td>
                      ))}
                    </tr>
                  ))}
                  <tr style={{ fontWeight: 'bold', backgroundColor: '#f0fdf4' }}>
                    <td style={{ border: '0.5px solid #94a3b8', padding: '7px 5px' }}>Rata-Rata Semester</td>
                    {pageSemesters.map(({ number, grade }) => (
                      <td key={number} style={{ border: '0.5px solid #94a3b8', padding: '7px 3px', textAlign: 'center', fontFamily: 'monospace' }}>
                        {grade ? formatNilai(grade.rata_rata_semester) : '–'}
                      </td>
                    ))}
                  </tr>
                </tbody>
              </table>
              {studentCopy ? (
                <div className="transkrip-electronic-note">
                  Dokumen diterbitkan secara elektronik oleh SIAKAD MI Miftahul Khoir 1 pada {issuedAt} WIB dan tidak memerlukan tanda tangan basah.
                </div>
              ) : (
                <div className="transkrip-signature" style={{ marginTop: '18px', display: 'flex', justifyContent: 'flex-end', fontSize: '10pt', pageBreakInside: 'avoid' }}>
                  <div style={{ textAlign: 'center', width: '44%' }}>
                    <div>Karangrejo, {tanggal}</div>
                    <div>Mengetahui Kepala Madrasah,</div>
                    <div style={{ height: '55px' }} />
                    <strong><u>{kepalaNama}</u></strong>
                  </div>
                </div>
              )}
            </section>
          ))}
        </div>
      </div>

      {/* Print styles */}
      <style>{`
        @media screen and (max-width: 600px) {
          #cetak-transkrip { min-height: 0 !important; padding: 16px !important; }
          #cetak-transkrip .transkrip-header { gap: 8px !important; }
          #cetak-transkrip .transkrip-header img { width: 48px !important; height: 48px !important; }
          #cetak-transkrip .transkrip-header div[style*="font-size: 19pt"] { font-size: 12pt !important; }
          #cetak-transkrip .transkrip-header div[style*="font-size: 11pt"] { font-size: 8pt !important; }
          #cetak-transkrip .transkrip-header div[style*="font-size: 9pt"] { font-size: 6.5pt !important; }
          #cetak-transkrip .transkrip-semester-page { overflow-x: auto; }
          #cetak-transkrip .transkrip-semester-page table { min-width: 560px; }
        }
        @media print {
          @page { size: 215mm 330mm; margin: 10mm 0; }
          body { background: #fff !important; }
          #cetak-transkrip { margin: 0 !important; padding: 0 15mm !important; box-sizing: border-box !important; box-shadow: none !important; width: 215mm !important; min-height: 0 !important; }
          #cetak-transkrip .transkrip-header { margin: 0 0 4px !important; }
          #cetak-transkrip .transkrip-header img { width: 78px !important; height: 78px !important; }
          #cetak-transkrip .transkrip-page-break { break-before: page; page-break-before: always; }
          #cetak-transkrip .transkrip-page-break .transkrip-header { margin-top: 0 !important; }
          #cetak-transkrip .transkrip-signature { break-inside: avoid; page-break-inside: avoid; }
          #cetak-transkrip.transkrip-student-copy .transkrip-semester-page { position: relative; isolation: isolate; }
          #cetak-transkrip.transkrip-student-copy .transkrip-semester-page::before { content: 'SALINAN RESMI — SIAKAD MI MIFTAHUL KHOIR 1'; position: absolute; z-index: -1; top: 48%; left: 8%; width: 84%; color: rgba(15, 118, 110, 0.12); font: bold 22pt Arial, sans-serif; text-align: center; transform: rotate(-28deg); pointer-events: none; }
          #cetak-transkrip .transkrip-electronic-note { margin-top: 22px; text-align: center; font-size: 8pt; font-style: italic; }
        }
      `}</style>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Komponen: Tabel Daftar Siswa
// ─────────────────────────────────────────────────────────────────────────────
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
    <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900/40">
      <table className="w-full text-sm">
        <thead className="bg-slate-50 dark:bg-slate-800/80">
          <tr>
            <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 w-10">No</th>
            <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">Nama Siswa</th>
            <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400 hidden sm:table-cell">NISN</th>
            <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400 hidden md:table-cell">L/P</th>
            <th className="px-3 py-3 text-left text-xs font-semibold text-slate-500 dark:text-slate-400">Kelas</th>
            <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400 hidden lg:table-cell">Sem.</th>
            <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400">Rata-Rata</th>
            <th className="px-3 py-3 text-center text-xs font-semibold text-slate-500 dark:text-slate-400 w-24">Aksi</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100 dark:divide-white/5">
          {students.map((s, idx) => {
            const badge = getAverageBenchmarkBadge(s.rata_rata_kumulatif, referenceAvg);
            return (
              <tr key={s.student_id} className="hover:bg-slate-50 dark:hover:bg-white/5 transition-colors">
                <td className="px-3 py-2.5 text-xs text-slate-400">{offset + idx + 1}</td>
                <td className="px-3 py-2.5">
                  <span className="font-semibold text-slate-800 dark:text-white">{s.nama_siswa}</span>
                  <span className="block sm:hidden text-xs text-slate-400 font-mono">{s.nisn}</span>
                </td>
                <td className="px-3 py-2.5 font-mono text-xs text-slate-500 dark:text-slate-400 hidden sm:table-cell">
                  {s.nisn}
                </td>
                <td className="px-3 py-2.5 text-center hidden md:table-cell">
                  {s.jenis_kelamin ? (
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold ${
                        s.jenis_kelamin === 'L'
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
                <td className="px-3 py-2.5 text-xs font-medium text-slate-600 dark:text-slate-300">
                  {s.kelas_2026_2027}
                </td>
                <td className="px-3 py-2.5 text-center text-xs text-slate-500 hidden lg:table-cell">
                  {s.total_semester_tercatat || 0}
                </td>
                <td className="px-3 py-2.5 text-center">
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
  const { user } = useAuth();
  const isMurid = user?.role === 'Murid';
  const isWaliKelas = user?.role === 'Wali Kelas';
  const canPrint = !isMurid;

  const [kelasFilter, setKelasFilter] = useState(isWaliKelas ? user?.rombel || '' : '');
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [page, setPage] = useState(1);

  const [selectedStudentId, setSelectedStudentId] = useState(null);
  const [printData, setPrintData] = useState(null);
  const [muridActiveSem, setMuridActiveSem] = useState(0);
  const [selectedSubject, setSelectedSubject] = useState(null);
  const [printRequested, setPrintRequested] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [importYear, setImportYear] = useState('2026/2027');
  const [importSemester, setImportSemester] = useState('1');
  const [importClass, setImportClass] = useState('Kelas 1A');
  const [importCurriculum, setImportCurriculum] = useState('Kurikulum Merdeka');
  const [importNote, setImportNote] = useState('');
  const [importRows, setImportRows] = useState(null);
  const [importPreview, setImportPreview] = useState(null);
  const [importError, setImportError] = useState('');
  const [importBusy, setImportBusy] = useState(false);

  const debounceRef = useRef(null);
  useEffect(() => {
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 400);
    return () => clearTimeout(debounceRef.current);
  }, [search]);

  const listParams = new URLSearchParams();
  if (kelasFilter) listParams.set('kelas', kelasFilter);
  if (debouncedSearch) listParams.set('search', debouncedSearch);
  listParams.set('page', String(page));
  listParams.set('limit', String(PAGE_LIMIT));

  const {
    data: listData,
    error: swrListError,
    isLoading: listLoading,
  } = useSWR(
    user && !isMurid ? `/api/nilai-rapor/students?${listParams.toString()}` : null,
    fetchWithAuth,
    { revalidateOnFocus: false, keepPreviousData: true }
  );

  const students = listData?.students || [];
  const total = listData?.total || 0;
  const allowedClasses = Array.isArray(listData?.allowedClasses) ? listData.allowedClasses : CLASSES_LATIN;
  const referenceAvg = listData?.referenceAvg ?? null;
  const listError = swrListError?.message || '';

  const {
    data: muridData,
    error: swrMuridError,
    isLoading: muridLoading,
  } = useSWR(
    user && isMurid ? '/api/nilai-rapor/me' : null,
    fetchWithAuth,
    { revalidateOnFocus: false }
  );
  const muridError = swrMuridError?.message || '';

  const handlePrint = useCallback((data) => {
    setPrintData(data);
  }, []);

  const getAccessToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data?.session?.access_token || '';
  }, []);

  const downloadImportTemplate = () => {
    const example = { nisn: '1234567890' };
    MAPEL_META.forEach(({ key }) => { example[key] = ''; });
    const workbook = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet([example]), 'Nilai');
    XLSX.writeFile(workbook, 'Template_Impor_Nilai_Satu_Baris_Per_Siswa.xlsx');
  };

  const readImportFile = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    setImportError('');
    setImportPreview(null);
    if (!file) return;
    try {
      if (file.size > 5 * 1024 * 1024) throw new Error('Ukuran file maksimum 5 MB.');
      const book = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      const sheet = book.Sheets[book.SheetNames[0]];
      const rawRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
      if (!rawRows.length || rawRows.length > 1000) throw new Error('File harus memuat 1–1.000 baris siswa.');
      const rows = rawRows.map((raw, index) => {
        const normalized = Object.fromEntries(Object.entries(raw).map(([key, value]) => [key.trim().toLowerCase(), value]));
        const grades = {};
        for (const { key } of MAPEL_META) {
          const value = normalized[key];
          if (value !== '') grades[key] = value === null ? null : Number.isFinite(Number(value)) ? Number(value) : value;
        }
        return { row: index + 2, nisn: String(normalized.nisn ?? '').trim(), grades };
      });
      setImportRows(rows);
    } catch (error) { setImportError(error.message); }
  };

  const submitImport = async (action) => {
    if (!importRows) return;
    setImportBusy(true);
    setImportError('');
    try {
      const token = await getAccessToken();
      const response = await fetch('/api/nilai-rapor/import', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ action, rows: importRows, kelas: importClass, tahun_ajaran: importYear, semester_kode: Number(importSemester), kurikulum: importCurriculum, note: importNote, overwrite: action === 'commit' && importPreview?.counts.update > 0 }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'Impor gagal.');
      if (action === 'preview') setImportPreview(result);
      else {
        setImportError(`Impor selesai: ${result.result.students} siswa, ${result.result.created} rekaman baru, ${result.result.updated} diperbarui, ${result.result.changed} nilai berubah.`);
        setImportPreview(null);
        setImportRows(null);
      }
    } catch (error) {
      const issues = error.invalid || error.conflicts;
      setImportError(issues?.length ? `${error.message} ${issues.slice(0, 8).map((issue) => `Baris ${issue.row || ''}: ${issue.reason || issue.status}`).join('; ')}` : error.message);
      setImportPreview(null);
    } finally { setImportBusy(false); }
  };

  useEffect(() => {
    if (!isMurid || !printData || !printRequested) return undefined;
    const timer = setTimeout(() => {
      window.print();
      setPrintRequested(false);
    }, 500);
    return () => clearTimeout(timer);
  }, [isMurid, printData, printRequested]);

  if (isMurid) {
    return (
      <>
      <div className={`max-w-2xl mx-auto px-4 py-6 space-y-5 ${printData ? 'print:hidden' : ''}`}>
        <div className="mb-2">
          <h1 className="text-xl font-bold text-slate-800 dark:text-white">Nilai Rapor Saya</h1>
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
          <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 text-red-600 text-sm">
            {muridError}
          </div>
        )}

        {!muridLoading && !muridError && muridData && (
          <>
            {muridData.student && (
              <StudentIdentityCard student={muridData.student} referenceAvg={muridData.classAvg} />
            )}

            {muridData.grades?.length > 0 ? (
              <>
                <div className="flex justify-end">
                  <button type="button" onClick={() => { setPrintData(muridData); setPrintRequested(true); }} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-700">
                    <Icon d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0m10.5 0V3.375c0-.621-.504-1.125-1.125-1.125h-8.25c-.621 0-1.125.504-1.125 1.125v3.659M18 10.5h.008v.008H18V10.5Zm-3 0h.008v.008H15V10.5Z" className="h-4 w-4" />
                    Download Transkrip
                  </button>
                </div>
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
                        className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                          muridActiveSem === idx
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
                      onSubjectSelect={setSelectedSubject}
                    />
                  )}
                </div>
              </>
            ) : (
              <EmptyGradesState message={muridData.message} />
            )}
          </>
        )}
        {selectedSubject && <SubjectTrendModal subject={selectedSubject} grades={muridData.grades} onClose={() => setSelectedSubject(null)} />}
      </div>
      {printData && <PrintTranscript data={printData} onClose={() => { setPrintData(null); setPrintRequested(false); }} studentCopy />}
      </>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_LIMIT));

  return (
    <>
      <div className={`px-4 py-6 space-y-5 max-w-5xl mx-auto ${printData ? 'print:hidden' : ''}`}>
        <div>
          <h1 className="text-xl font-bold text-slate-800 dark:text-white">Riwayat Nilai Rapor</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400 mt-0.5">
            Rekam jejak nilai rapor siswa aktif TP 2026/2027 —{' '}
            {isWaliKelas ? user?.rombel : user?.role === 'Guru Mapel' ? 'Kelas yang diajar' : 'Kelas 1A s.d. 6B'}
          </p>
        </div>

        {user?.role === 'Admin' && <section className="rounded-xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-800 dark:bg-amber-900/10">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div><h2 className="font-bold text-slate-800 dark:text-white">Impor nilai massal</h2><p className="text-xs text-slate-600 dark:text-slate-300">Satu baris Excel per siswa; rekaman semester baru akan dibuat otomatis.</p></div>
            <button type="button" onClick={() => setImportOpen((open) => !open)} className="rounded-lg bg-amber-600 px-4 py-2 text-sm font-semibold text-white">{importOpen ? 'Tutup impor' : 'Buka impor'}</button>
          </div>
          {importOpen && <div className="mt-4 space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="text-xs font-semibold">Tahun ajaran<input value={importYear} onChange={(e) => setImportYear(e.target.value)} placeholder="2026/2027" className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900" /></label>
              <label className="text-xs font-semibold">Semester<select value={importSemester} onChange={(e) => setImportSemester(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900"><option value="1">Ganjil</option><option value="2">Genap</option></select></label>
              <label className="text-xs font-semibold">Kelas<select value={importClass} onChange={(e) => setImportClass(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900">{CLASSES_LATIN.map((name) => <option key={name}>{name}</option>)}</select></label>
              <label className="text-xs font-semibold">Kurikulum<select value={importCurriculum} onChange={(e) => setImportCurriculum(e.target.value)} className="mt-1 w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900"><option>Kurikulum Merdeka</option><option>K13</option></select></label>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" onClick={downloadImportTemplate} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-semibold dark:bg-slate-900">Unduh template</button>
              <label className="cursor-pointer rounded-lg bg-slate-700 px-3 py-2 text-sm font-semibold text-white">Pilih Excel<input type="file" accept=".xlsx,.xls" onChange={readImportFile} className="sr-only" /></label>
              {importRows && <span className="self-center text-sm">{importRows.length} siswa dimuat</span>}
            </div>
            {importRows && <>
              <textarea value={importNote} onChange={(e) => setImportNote(e.target.value)} maxLength={500} placeholder="Catatan impor (opsional)" className="w-full rounded-lg border bg-white px-3 py-2 text-sm dark:bg-slate-900" />
              <button type="button" disabled={importBusy} onClick={() => submitImport('preview')} className="rounded-lg bg-sky-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{importBusy ? 'Memproses…' : 'Validasi & pratinjau'}</button>
            </>}
            {importPreview && <div className="space-y-3 rounded-lg border bg-white p-3 dark:bg-slate-900">
              <p className="text-sm font-semibold">{importPreview.counts.total} siswa · {importPreview.counts.new} rekaman baru · {importPreview.counts.update} akan diperbarui · {importPreview.counts.conflicts} konflik</p>
              {importPreview.counts.missing > 0 && <p className="text-xs text-amber-700">{importPreview.counts.missing} siswa aktif lain di {importClass} tidak tercantum dalam file; hanya siswa di pratinjau yang diproses.</p>}
              <div className="max-h-64 overflow-auto"><table className="w-full text-xs"><thead><tr><th className="p-2 text-left">NISN</th><th className="p-2 text-left">Nama</th><th className="p-2 text-left">Kelas</th><th className="p-2 text-left">Status</th><th className="p-2 text-left">Nilai terisi</th></tr></thead><tbody>{importPreview.preview.map((row) => <tr key={row.nisn} className="border-t"><td className="p-2">{row.nisn}</td><td className="p-2">{row.nama || '—'}</td><td className="p-2">{row.kelas || '—'}</td><td className="p-2">{row.status}</td><td className="p-2">{Object.keys(row.grades).length}</td></tr>)}</tbody></table></div>
              <button type="button" disabled={importBusy || importPreview.counts.conflicts > 0} onClick={() => { const message = `Konfirmasi impor ${importPreview.counts.total} siswa? ${importPreview.counts.update} rekaman lama akan ditimpa.`; if (window.confirm(message)) submitImport('commit'); }} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Konfirmasi impor atomik</button>
            </div>}
            {importError && <p role="status" className="text-sm text-red-700">{importError}</p>}
          </div>}
        </section>}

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

        {listError && (
          <div className="px-4 py-3 rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 text-red-600 text-sm">
            {listError}
          </div>
        )}

        <StudentListTable
          students={students}
          loading={listLoading}
          referenceAvg={referenceAvg}
          offset={(page - 1) * PAGE_LIMIT}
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

      {selectedStudentId && (
        <StudentDetailModal
          key={selectedStudentId}
          studentId={selectedStudentId}
          onClose={() => setSelectedStudentId(null)}
          canPrint={canPrint}
          canEdit={user?.role === 'Admin'}
          getToken={getAccessToken}
          onPrint={handlePrint}
        />
      )}

      {printData && (
        <PrintTranscript data={printData} onClose={() => setPrintData(null)} studentCopy={isMurid} />
      )}
    </>
  );
}
