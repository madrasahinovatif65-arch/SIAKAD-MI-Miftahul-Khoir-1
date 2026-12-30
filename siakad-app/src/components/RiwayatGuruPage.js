'use client';

import { documentName, printDocument } from '@/lib/documentName';

import { useEffect, useState } from 'react';
import { flushSync } from 'react-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import useSWR from 'swr';
import { useIsMobile } from '@/hooks/useIsMobile';
import DatePicker, { registerLocale } from 'react-datepicker';
import 'react-datepicker/dist/react-datepicker.css';
import { id } from 'date-fns/locale/id';
import { getTahunPelajaran, formatTimeShort, getTodayDate } from '@/lib/dateUtils';

registerLocale('id', id);

export default function RiwayatGuruPage() {
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const isAdmin = user?.role === 'Admin' || user?.role === 'Kepala Madrasah';
  const [selectedHistory, setSelectedHistory] = useState(null);
  
  const [tglMulai, setTglMulai] = useState(() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-01`;
  });
  const [tglAkhir, setTglAkhir] = useState(() => {
    return getTodayDate();
  });

  const [jurnalTglMulai, setJurnalTglMulai] = useState(() => {
    const today = new Date();
    const firstDay = new Date(today.getFullYear(), today.getMonth(), 1);
    return new Date(firstDay.getTime() - (firstDay.getTimezoneOffset() * 60000)).toISOString().split('T')[0];
  });
  const [jurnalTglAkhir, setJurnalTglAkhir] = useState(() => {
    const today = new Date();
    return new Date(today.getTime() - (today.getTimezoneOffset() * 60000)).toISOString().split('T')[0];
  });
  const [jurnalRombel, setJurnalRombel] = useState('Semua');
  const [jurnalMapel, setJurnalMapel] = useState('Semua');
  const [printTarget, setPrintTarget] = useState('all');

  const { data: swrData, isLoading: loading } = useSWR(user && tglMulai && tglAkhir ? `riwayat_guru_${user.id_user}_${tglMulai}_${tglAkhir}` : null, async () => {
    
    // Ambil data libur untuk menentukan Auto-Hadir
    const { data: kalenderData } = await supabase.from('master_kalender').select('tanggal, tipe_hari').gte('tanggal', tglMulai).lte('tanggal', tglAkhir);
    const liburSet = new Set((kalenderData || []).filter(k => k.tipe_hari === 'Libur').map(k => k.tanggal));
    
    let curr = new Date(tglMulai);
    const end = new Date(tglAkhir);
    const validDates = [];
    while (curr <= end) {
       if (curr.getDay() !== 0) {
          const dStr = curr.toISOString().split('T')[0];
          if (!liburSet.has(dStr)) validDates.push(dStr);
       }
       curr.setDate(curr.getDate() + 1);
    }

    if (isAdmin) {
      // 1. Ambil data guru
      const { data: guruData } = await supabase
        .from('master_user')
        .select('*')
        .in('role', ['Wali Kelas', 'Guru Mapel', 'Kepala Madrasah'])
        .eq('status_aktif', 'Aktif')
        .order('nama');

      // 2. Ambil data dari RPC get_rekap_kehadiran_guru (pushdown tanggal ke FDW NFC)
      const { data: viewData, error: viewError } = await supabase.rpc('get_rekap_kehadiran_guru', {
        p_tgl_mulai: tglMulai,
        p_tgl_akhir: tglAkhir,
        p_id_guru: null,
      });
      if (viewError) throw viewError;

      // 3. Proses rekap
      const rekap = {};
      (guruData || []).forEach(g => {
        rekap[g.id_user] = { Hadir: 0, Sakit: 0, Izin: 0, Alfa: 0, detail: {}, history: { Sakit: [], Izin: [], Alfa: [] } };
      });

      const viewMap = new Set();

      (viewData || []).forEach(v => {
        if (rekap[v.id_guru] && rekap[v.id_guru][v.status] !== undefined) {
          rekap[v.id_guru][v.status] += 1;
          rekap[v.id_guru].detail[v.tanggal] = v.status.charAt(0);
          if (['Sakit', 'Izin', 'Alfa'].includes(v.status)) {
            rekap[v.id_guru].history[v.status].push(v);
          }
          viewMap.add(`${v.tanggal}_${v.id_guru}`);
        }
      });
      
      // Inject Auto-Hadir
      for (const date of validDates) {
         for (const guru of guruData || []) {
            if (!viewMap.has(`${date}_${guru.id_user}`)) {
               rekap[guru.id_user]['Hadir'] += 1;
               rekap[guru.id_user].detail[date] = 'H';
            }
         }
      }

      // 4. Ambil nama Admin untuk Tanda Tangan
      const { data: adminData } = await supabase.from('master_user').select('nama').eq('role', 'Admin').limit(1).maybeSingle();
      const adminName = adminData?.nama || '.......................................';

      return { guruList: guruData || [], rekapData: rekap, type: 'rekap', adminName };
    } else {
      // Guru: riwayat harian via RPC get_rekap_kehadiran_guru
      const { data: viewData, error: viewError } = await supabase.rpc('get_rekap_kehadiran_guru', {
        p_tgl_mulai: tglMulai,
        p_tgl_akhir: tglAkhir,
        p_id_guru: user.id_user,
      });
      if (viewError) throw viewError;

      const viewMap = new Map((viewData || []).map(v => [v.tanggal, v]));
      const combined = [];
      
      for (const date of validDates) {
         const v = viewMap.get(date);
         if (v) {
            combined.push({
               tanggal: date,
               nama_guru: user.nama,
               waktu: v.waktu || '-',
               status: v.status,
               metode: v.metode || '-',
               catatan: v.catatan || '-'
            });
         } else {
            combined.push({
               tanggal: date,
               nama_guru: user.nama,
               waktu: '-',
               status: 'Hadir',
               metode: 'Otomatis',
               catatan: 'Auto-verified (Belum ada data fisik)'
            });
         }
      }
      
      // Masukkan juga data di hari libur jika ternyata ada yang absen
      for (const v of viewData || []) {
         if (!validDates.includes(v.tanggal)) {
            combined.push({
               tanggal: v.tanggal,
               nama_guru: user.nama,
               waktu: v.waktu || '-',
               status: v.status,
               metode: v.metode || '-',
               catatan: (v.catatan || '-') + ' (Hari Libur)'
            });
         }
      }

      combined.sort((a, b) => b.tanggal.localeCompare(a.tanggal));
      return { history: combined, type: 'history' };
    }
  });

  const { data: masterData } = useSWR(isAdmin ? 'master_rombel_mapel' : null, async () => {
    const [rombelRes, mapelRes] = await Promise.all([
      supabase.from('master_user').select('rombel').eq('role', 'Murid').eq('status_aktif', 'Aktif'),
      supabase.from('master_mapel').select('*').order('nama_mapel')
    ]);
    const rombelCounts = {};
    (rombelRes.data || []).forEach(m => {
      rombelCounts[m.rombel] = (rombelCounts[m.rombel] || 0) + 1;
    });
    const rombel = [...new Set((rombelRes.data || []).map(d => d.rombel).filter(Boolean))].sort();
    return { rombel, rombelCounts, mapel: mapelRes.data || [] };
  });

  const { data: jurnalData, isLoading: loadingJurnal } = useSWR(
    isAdmin && jurnalTglMulai && jurnalTglAkhir ? `jurnal_admin_${jurnalTglMulai}_${jurnalTglAkhir}_${jurnalRombel}_${jurnalMapel}` : null,
    async () => {
      let query = supabase
        .from('jurnal_guru')
        .select('*, master_user(nama), data_absensi_mapel(status, master_user!data_absensi_mapel_nisn_fkey(nama))')
        .gte('tanggal', jurnalTglMulai)
        .lte('tanggal', jurnalTglAkhir)
        .order('tanggal', { ascending: false });
        
      if (jurnalRombel !== 'Semua') {
         query = query.eq('rombel', jurnalRombel);
      }
      if (jurnalMapel !== 'Semua') {
         query = query.eq('mata_pelajaran', jurnalMapel);
      }
      
      const { data } = await query;
      return data || [];
    }
  );

  const formatDate = (dateStr) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-');
    return `${d}-${m}-${y}`;
  };

  const formatDateString = (dateStr) => {
    if (!dateStr) return '';
    const date = new Date(dateStr);
    const months = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
    return `${date.getDate()} ${months[date.getMonth()]} ${date.getFullYear()}`;
  };

  const getDynamicPadding = () => {
    let count = 0;
    if (isAdmin && swrData?.type === 'rekap') count = swrData.guruList.length;
    else if (!isAdmin && swrData?.type === 'history') count = swrData.history.length;
    
    if (count === 0) return '6px';
    if (count <= 20) return '8px 6px';
    if (count <= 25) return '6px 6px';
    if (count <= 28) return '5px 6px';
    return '4px 6px';
  };

  const attendanceType = isAdmin ? 'Rekap_Presensi_Guru' : 'Riwayat_Presensi_Guru';
  const attendancePeriod = { start: tglMulai, end: tglAkhir };
  const journalPeriod = { start: jurnalTglMulai, end: jurnalTglAkhir };

  const handleExportWord = () => {
    let html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8">
        <title>Export Word</title>
        <style>
          @page { margin: 1.0cm 1.0cm 1.0cm 1.5cm; }
          body { font-family: 'Times New Roman', serif; font-size: 11pt; }
          .header { text-align: center; margin-bottom: 20px; border-bottom: 3px solid black; padding-bottom: 10px; }
          .header h3 { margin: 0; font-size: 14pt; }
          .header h2 { margin: 0; font-size: 18pt; color: #15803d; }
          .header p { margin: 5px 0 0 0; font-size: 9pt; }
          .title-doc { text-align: center; margin-bottom: 20px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th, td { border: 1px solid black; padding: 5px; text-align: center; }
          .text-left { text-align: left; }
        </style>
      </head>
      <body>
        <div class="header">
          <h3>Yayasan NU Miftakhul Khoir Damarjati</h3>
          <h2>MI Miftahul Khoir 1 Karangrejo</h2>
          <p>NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kab. Pasuruan</p>
        </div>
        
        <div class="title-doc">
          <h3>${isAdmin ? 'Laporan Rekapitulasi Presensi Guru' : 'Riwayat Presensi Guru'}</h3>
          <p style="margin: 5px 0 2px 0;">${getTahunPelajaran()}</p>
          <p style="margin: 2px 0;">Periode: ${formatDateString(tglMulai)} s.d. ${formatDateString(tglAkhir)}</p>
          ${!isAdmin ? `<p style="margin: 2px 0;">Nama Guru: <b>${user?.nama || ''}</b></p>` : ''}
        </div>
        
        <table>
          <thead>
    `;
    
    if (isAdmin) {
      html += `
        <tr>
          <th width="4%">No</th>
          <th width="48%" style="text-align: left;">Nama Guru</th>
          <th width="8%">Hadir</th>
          <th width="8%">Sakit</th>
          <th width="8%">Izin</th>
          <th width="8%">Alfa</th>
          <th width="8%">Total</th>
          <th width="8%">%</th>
        </tr>
      </thead><tbody>
      `;
      if (swrData?.guruList?.length > 0) {
        swrData.guruList.forEach((guru, idx) => {
          const r = swrData.rekapData[guru.id_user];
          const hadir = r.Hadir || 0;
          const sakit = r.Sakit || 0;
          const izin = r.Izin || 0;
          const alfa = r.Alfa || 0;
          const total = hadir + sakit + izin + alfa;
          const persen = total === 0 ? 0 : Math.round((hadir / total) * 100);
          
          html += `
            <tr>
              <td width="4%">${idx + 1}</td>
              <td width="48%" class="text-left" style="white-space: nowrap;">${guru.nama}</td>
              <td width="8%">${hadir || '-'}</td>
              <td width="8%">${sakit || '-'}</td>
              <td width="8%">${izin || '-'}</td>
              <td width="8%">${alfa || '-'}</td>
              <td width="8%">${total || '-'}</td>
              <td width="8%">${persen > 0 ? persen + '%' : '-'}</td>
            </tr>
          `;
        });
      }
    } else {
      html += `
        <tr>
          <th>Tanggal</th>
          <th>Waktu</th>
          <th>Metode</th>
          <th>Status</th>
          <th>Catatan</th>
        </tr>
      </thead><tbody>
      `;
      if (swrData?.history?.length > 0) {
        swrData.history.forEach((row) => {
          html += `
            <tr>
              <td>${formatDate(row.tanggal)}</td>
              <td>${formatTimeShort(row.waktu)}</td>
              <td>${row.metode || 'GPS'}</td>
              <td>${row.status}</td>
              <td>${row.catatan || '-'}</td>
            </tr>
          `;
        });
      }
    }

    html += `
          </tbody>
        </table>
        <br><br><br>
        <table style="width: 100%; text-align: center; border: none; font-size: 11pt;">
          <tr>
            <td style="width: 50%; border: none;">
              <p style="color: transparent;">.</p>
              <p>Disiapkan Oleh,</p>
              <p><b>STAF TATA USAHA</b></p>
              <br><br><br><br>
              <p><b><u>${swrData?.adminName || '.......................................'}</u></b></p>
              <p style="margin-top: 0;">-</p>
            </td>
            <td style="width: 50%; border: none;">
              <p>Karangrejo, ${formatDateString(new Date().toISOString())}</p>
              <p>Mengetahui Kepala Madrasah,</p>
              <p><b>MI Miftahul Khoir 1 Karangrejo</b></p>
              <br><br><br><br>
              <p><b><u>Nur Su'ud, S.Pd.I.</u></b></p>
              <p style="margin-top: 0;">-</p>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = documentName(attendanceType, { ...attendancePeriod, extension: 'doc' });
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const handleExportWordJurnal = () => {
    const titleText = jurnalRombel !== 'Semua' && jurnalMapel !== 'Semua' ? `${jurnalRombel} - ${jurnalMapel}` : (jurnalRombel !== 'Semua' ? jurnalRombel : (jurnalMapel !== 'Semua' ? jurnalMapel : 'Semua Mapel'));
    
    let html = `
      <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
      <head>
        <meta charset="utf-8">
        <title>Export Word Jurnal</title>
        <style>
          @page { margin: 1.0cm 1.0cm 1.0cm 1.5cm; }
          body { font-family: 'Times New Roman', serif; font-size: 11pt; }
          .header { text-align: center; margin-bottom: 20px; border-bottom: 3px solid black; padding-bottom: 10px; }
          .header h3 { margin: 0; font-size: 14pt; }
          .header h2 { margin: 0; font-size: 18pt; color: #15803d; }
          .header p { margin: 5px 0 0 0; font-size: 9pt; }
          .title-doc { text-align: center; margin-bottom: 20px; }
          table { width: 100%; border-collapse: collapse; margin-bottom: 20px; }
          th, td { border: 1px solid black; padding: 5px; text-align: center; }
          .text-left { text-align: left; }
        </style>
      </head>
      <body>
        <div class="header">
          <h3>Yayasan NU Miftakhul Khoir Damarjati</h3>
          <h2>MI Miftahul Khoir 1 Karangrejo</h2>
          <p>NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kab. Pasuruan</p>
        </div>
        
        <div class="title-doc">
          <h3>Rekapitulasi Jurnal Pembelajaran Guru - ${titleText}</h3>
          <p style="margin: 5px 0 2px 0;">${getTahunPelajaran()}</p>
          <p style="margin: 2px 0;">Periode: ${formatDateString(jurnalTglMulai)} s.d. ${formatDateString(jurnalTglAkhir)}</p>
        </div>
        
        <table border="1" cellpadding="5" cellspacing="0" style="border-collapse: collapse; width: 100%; font-size: 9pt; text-align: center; table-layout: auto;">
          <thead>
            <tr style="background-color: #e2e8f0;">
              <th style="width: 4%;">No</th>
              <th style="width: 14%;">Waktu</th>
              <th style="width: 8%;">Rombel</th>
              <th style="width: 28%;">Mata Pelajaran</th>
              <th style="text-align: left; width: 23%;">Materi & Catatan</th>
              <th style="text-align: center; width: 23%;">Kehadiran</th>
            </tr>
          </thead>
          <tbody>
    `;
    
    if (jurnalData && jurnalData.length > 0) {
      jurnalData.forEach((j, idx) => {
        html += `
            <tr>
              <td>${idx + 1}</td>
              <td style="font-size: 8pt;">
                <div style="font-weight: bold;">${formatDate(j.tanggal)}</div>
                <div style="margin-top: 3px;">${j.jam_pelajaran ? j.jam_pelajaran.replace(/\s*\(.*\)/, '') : '-'}</div>
              </td>
              <td>${j.rombel}</td>
              <td>
                <div style="font-weight: bold;">${j.mata_pelajaran}</div>
                <div style="margin-top: 3px; font-size: 8pt;">Guru : ${j.master_user?.nama || '-'}</div>
              </td>
              <td style="text-align: left;">${j.materi}${j.catatan && j.catatan !== '-' ? `<br><i>Catatan: ${j.catatan}</i>` : ''}</td>
              <td style="text-align: center;">
                ${(() => {
                  const totalSiswa = masterData?.rombelCounts?.[j.rombel] || 1;
                  const absenCount = j.data_absensi_mapel?.length || 0;
                  const hadirCount = Math.max(0, totalSiswa - absenCount);
                  const persentase = totalSiswa > 0 ? Math.round((hadirCount / totalSiswa) * 100) : 100;
                  return `${persentase}%`;
                })()}
              </td>
            </tr>
        `;
      });
    }

    html += `
          </tbody>
        </table>
    `;

    html += `
        <br><br><br>
        <table style="width: 100%; text-align: center; border: none; font-size: 11pt;">
          <tr>
            <td style="width: 50%; border: none;">
              <p style="color: transparent;">.</p>
              <p>Disiapkan Oleh,</p>
              <p><b>STAF TATA USAHA</b></p>
              <br><br><br><br>
              <p><b><u>${swrData?.adminName || '.......................................'}</u></b></p>
              <p style="margin-top: 0;">-</p>
            </td>
            <td style="width: 50%; border: none;">
              <p>Karangrejo, ${formatDateString(new Date().toISOString())}</p>
              <p>Mengetahui Kepala Madrasah,</p>
              <p><b>MI Miftahul Khoir 1 Karangrejo</b></p>
              <br><br><br><br>
              <p><b><u>Nur Su'ud, S.Pd.I.</u></b></p>
              <p style="margin-top: 0;">-</p>
            </td>
          </tr>
        </table>
      </body>
      </html>
    `;

    const blob = new Blob(['\ufeff', html], { type: 'application/msword' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = documentName('Rekap_Jurnal_Guru', { ...journalPeriod, extension: 'doc' });
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  useEffect(() => {
    const resetPrintTarget = () => setPrintTarget('all');
    window.addEventListener('afterprint', resetPrintTarget);
    return () => window.removeEventListener('afterprint', resetPrintTarget);
  }, []);

  const handlePrint = (target) => {
    flushSync(() => setPrintTarget(target));
    printDocument(target === 'jurnal'
      ? documentName('Rekap_Jurnal_Guru', journalPeriod)
      : documentName(attendanceType, attendancePeriod));
  };

  const statusColors = {
    'Hadir': 'bg-emerald-500/20 text-emerald-300',
    'Sakit': 'bg-amber-500/20 text-amber-300',
    'Izin': 'bg-emerald-100 dark:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300',
    'Alfa': 'bg-red-500/20 text-red-600 dark:text-red-300',
  };

  // Summary for Guru
  const guruSummary = { Hadir: 0, Sakit: 0, Izin: 0, Alfa: 0 };
  if (swrData?.type === 'history') {
    (swrData.history || []).forEach(d => { if (guruSummary[d.status] !== undefined) guruSummary[d.status]++; });
  }

  return (
    <>
    <div className="print:hidden space-y-6 sm:space-y-8 animate-in fade-in slide-in-from-bottom-4 duration-700">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 print:hidden">
        <div>
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-800 dark:text-white tracking-tight">
            {isAdmin ? 'Rekapitulasi Absen Guru' : 'Riwayat Absen Saya'}
          </h2>
          <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
            {isAdmin ? 'Laporan rekap kehadiran seluruh guru' : 'Riwayat kehadiran harian Anda'}
          </p>
        </div>
        
        <div className="flex flex-wrap gap-2">
          {isAdmin && (
            <button onClick={handleExportWord}
              className="flex items-center gap-2 px-4 py-2.5 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-500/20 rounded-xl text-sm font-semibold transition-all shadow-sm">
              <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m3.75 9v6m3-3H9m1.5-12H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
              </svg>
              Export Word
            </button>
          )}
          <button onClick={() => handlePrint('rekap')}
            disabled={loading || !swrData}
            className="disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 px-4 py-2.5 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-500/20 rounded-xl text-sm font-semibold transition-all shadow-sm">
            <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0v3.396c0 .63.508 1.141 1.141 1.141h8.218c.633 0 1.141-.51 1.141-1.141V8.25Z" />
            </svg>
            {isAdmin ? 'Cetak Rekap Presensi' : 'Cetak Riwayat Presensi'}
          </button>
        </div>
      </div>

      <div className={`${printTarget === 'jurnal' ? 'print:hidden' : ''}`}>
        {/* Header Print */}
        <div className="hidden print:block mb-4">
          <div className="flex items-center gap-4 mb-2 border-b-[3px] border-black pb-2 relative">
            <img src="/logo.png" alt="Logo" className="w-20 h-20 object-contain" />
            <div className="flex-1 text-center">
              <h3 className="text-lg font-bold text-slate-800 tracking-tight">Yayasan NU Miftakhul Khoir Damarjati</h3>
              <h2 className="text-2xl font-bold text-green-700 tracking-tight mt-0.5">MI Miftahul Khoir 1 Karangrejo</h2>
              <p className="text-[10px] text-slate-600 mt-1 tracking-wide font-medium">NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan</p>
            </div>
            <div className="absolute bottom-0 left-0 w-full border-b border-black mt-0.5"></div>
          </div>
          
          <div className="text-center mt-3 mb-3">
            <h3 className="text-base font-bold text-slate-800">{isAdmin ? 'Laporan Rekapitulasi Presensi Guru' : 'Riwayat Presensi Guru'}</h3>
            <p className="text-xs text-slate-600 mt-0.5">{getTahunPelajaran()}</p>
            <p className="text-xs text-slate-600 mt-0.5">Periode: {formatDateString(tglMulai)} s.d. {formatDateString(tglAkhir)}</p>
            {!isAdmin && <p className="text-xs text-slate-600 mt-0.5">Nama Guru: <span className="font-bold text-green-700">{user?.nama}</span></p>}
          </div>
          
          <h4 className="font-bold text-green-800 text-[11px] mb-2 flex items-center gap-2">
            <svg className="w-3.5 h-3.5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 13.5 18v-2.25Z" />
            </svg>
            REKAPITULASI KEHADIRAN GURU
          </h4>
        </div>

      {/* Filter Tanggal */}
      <div className="bg-white/70 dark:bg-slate-900/60 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-3xl p-4 sm:p-6 shadow-sm mb-8 print:hidden">
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-4 w-full">
          <div className="flex items-center gap-2 flex-1 sm:flex-none">
            <div className="relative w-full sm:w-auto">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 z-50 pointer-events-none">DARI:</span>
              <DatePicker withPortal={isMobile} onFocus={(e) => { if (isMobile) e.target.readOnly = true; }}
                selected={new Date(tglMulai)}
                onChange={(date) => {
                  if (date) {
                    const y = date.getFullYear();
                    const m = String(date.getMonth() + 1).padStart(2, '0');
                    const d = String(date.getDate()).padStart(2, '0');
                    setTglMulai(`${y}-${m}-${d}`);
                  }
                }}
                dateFormat="dd/MM/yyyy"
                locale="id"
                todayButton="Hari Ini"
                wrapperClassName="w-full"
                className="w-full sm:w-40 pl-11 pr-8 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 rounded-xl text-slate-700 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all shadow-sm relative z-40"
                portalId="root-portal"
              />
              <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
              </svg>
            </div>
            <span className="text-slate-300 dark:text-slate-600 font-medium text-sm">-</span>
            <div className="relative w-full sm:w-auto">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 z-50 pointer-events-none">HINGGA:</span>
              <DatePicker withPortal={isMobile} onFocus={(e) => { if (isMobile) e.target.readOnly = true; }}
                selected={new Date(tglAkhir)}
                onChange={(date) => {
                  if (date) {
                    const y = date.getFullYear();
                    const m = String(date.getMonth() + 1).padStart(2, '0');
                    const d = String(date.getDate()).padStart(2, '0');
                    setTglAkhir(`${y}-${m}-${d}`);
                  }
                }}
                dateFormat="dd/MM/yyyy"
                locale="id"
                todayButton="Hari Ini"
                wrapperClassName="w-full"
                className="w-full sm:w-40 pl-16 pr-8 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 rounded-xl text-slate-700 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all shadow-sm relative z-40"
                portalId="root-portal"
              />
              <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
              </svg>
            </div>
          </div>
        </div>
      </div>

      {!isAdmin && swrData?.type === 'history' && (
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-8 print:hidden">
          {Object.entries(guruSummary).map(([s, count]) => (
            <span key={s} className={`px-3 py-1.5 rounded-lg text-xs font-medium ${statusColors[s]}`}>
              {s}: {count}
            </span>
          ))}
          <span className="px-3 py-1.5 rounded-lg text-xs font-medium bg-white dark:bg-white/10 text-slate-600 dark:text-white/60">
            Total: {swrData.history.length}
          </span>
        </div>
      )}

      {/* Tabel */}
      {loading ? (
        <div className="flex justify-center py-12">
          <div className="w-8 h-8 border-4 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
        </div>
      ) : (
        <div className={`mt-6 bg-white/70 dark:bg-slate-900/60 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-3xl overflow-hidden shadow-sm print:mt-0 print:border-none print:shadow-none print:rounded-none print:bg-transparent print:overflow-visible ${printTarget === 'jurnal' ? 'print:hidden' : ''}`}>
          <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full text-left border-collapse print:text-black print:bg-white print:table-auto">
              <thead>
                {isAdmin ? (
                  <tr className="bg-slate-50/80 dark:bg-white/5 border-b border-slate-200 dark:border-white/10 print:bg-gray-200 print:border-black/50">
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider text-center col-fit">No</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider col-fit text-left">Nama Guru</th>
                    <th className="px-5 py-4 text-xs font-bold text-emerald-600 dark:text-emerald-400 print:text-black text-center uppercase tracking-wider">Hadir</th>
                    <th className="px-5 py-4 text-xs font-bold text-amber-600 dark:text-amber-400 print:text-black text-center uppercase tracking-wider">Sakit</th>
                    <th className="px-5 py-4 text-xs font-bold text-emerald-600 dark:text-emerald-400 print:text-black text-center uppercase tracking-wider">Izin</th>
                    <th className="px-5 py-4 text-xs font-bold text-red-600 dark:text-red-400 print:text-black text-center uppercase tracking-wider">Alfa</th>
                    <th className="px-5 py-4 text-xs font-bold text-purple-600 dark:text-purple-400 print:text-black text-center uppercase tracking-wider">Total</th>
                    <th className="px-5 py-4 text-xs font-bold text-indigo-600 dark:text-indigo-400 print:text-black text-center uppercase tracking-wider">%</th>
                  </tr>
                ) : (
                  <tr className="bg-slate-50/80 dark:bg-white/5 border-b border-slate-200 dark:border-white/10 print:bg-gray-200 print:border-black/50">
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider">Tanggal</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider">Waktu</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider">Metode</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider">Status</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider col-nama">Catatan</th>
                  </tr>
                )}
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-white/5 print:divide-black/20">
                {isAdmin && swrData?.type === 'rekap' ? (
                  swrData.guruList.length > 0 ? (
                    swrData.guruList.map((guru, idx) => {
                      const r = swrData.rekapData[guru.id_user];
                      const hadir = r.Hadir || 0;
                      const sakit = r.Sakit || 0;
                      const izin = r.Izin || 0;
                      const alfa = r.Alfa || 0;
                      const total = hadir + sakit + izin + alfa;
                      const persen = total === 0 ? 0 : Math.round((hadir / total) * 100);
                      
                      return (
                        <tr key={guru.id_user} className="hover:bg-slate-50/50 dark:hover:bg-white/5 transition-colors">
                          <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300 print:text-black text-center col-fit">{idx + 1}</td>
                          <td className="px-5 py-4 text-sm font-medium text-slate-900 dark:text-white print:text-black col-fit text-left whitespace-nowrap">{guru.nama}</td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-emerald-600 dark:text-emerald-400 print:text-black">{hadir || '-'}</td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-amber-600 dark:text-amber-400 print:text-black">
                            {sakit > 0 ? (
                              <button onClick={() => setSelectedHistory({ type: 'Sakit', name: guru.nama, data: r.history.Sakit })} className="hover:underline hover:text-amber-800 dark:hover:text-amber-300 w-full print:pointer-events-none">{sakit}</button>
                            ) : '-'}
                          </td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-blue-600 dark:text-blue-400 print:text-black">
                            {izin > 0 ? (
                              <button onClick={() => setSelectedHistory({ type: 'Izin', name: guru.nama, data: r.history.Izin })} className="hover:underline hover:text-blue-800 dark:hover:text-blue-300 w-full print:pointer-events-none">{izin}</button>
                            ) : '-'}
                          </td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-red-600 dark:text-red-400 print:text-black">
                            {alfa > 0 ? (
                              <button onClick={() => setSelectedHistory({ type: 'Alfa', name: guru.nama, data: r.history.Alfa })} className="hover:underline hover:text-red-800 dark:hover:text-red-300 w-full print:pointer-events-none">{alfa}</button>
                            ) : '-'}
                          </td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-purple-600 dark:text-purple-400 print:text-black">{total || '-'}</td>
                          <td className="px-5 py-4 text-sm text-center font-bold text-indigo-600 dark:text-indigo-400 print:text-black">{persen > 0 ? persen + '%' : '-'}</td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr><td colSpan="9" className="text-center py-12 text-slate-500 dark:text-slate-400">Belum ada data</td></tr>
                  )
                ) : (
                  swrData?.history?.length > 0 ? (
                    swrData.history.map((row, idx) => (
                      <tr key={idx} className="hover:bg-slate-50/50 dark:hover:bg-white/5 transition-colors">
                        <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300 print:text-black font-mono">{formatDate(row.tanggal)}</td>
                        <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300 print:text-black">{formatTimeShort(row.waktu)}</td>
                        <td className="px-5 py-4 text-sm">
                          <span className={`px-2 py-1 rounded-md text-xs ${
                            row.metode === 'NFC' ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400' : 'bg-emerald-100 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                          }`}>{row.metode || 'GPS'}</span>
                        </td>
                        <td className="px-5 py-4 text-sm">
                          <span className={`px-2 py-1 rounded-md text-xs font-medium ${statusColors[row.status] || 'text-slate-600 dark:text-white/30'}`}>
                            {row.status}
                          </span>
                        </td>
                        <td className="px-5 py-4 text-sm text-slate-500 dark:text-slate-400 print:text-black">{row.catatan || '-'}</td>
                      </tr>
                    ))
                  ) : (
                    <tr><td colSpan="5" className="text-center py-12 text-slate-500 dark:text-slate-400">Tidak ada riwayat absensi pada rentang tanggal tersebut</td></tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Jurnal Section for Admin (Hidden as requested) */}
      {false && (
        <div className={`mt-16 print:mt-0 ${printTarget === 'rekap' ? 'print:hidden' : ''}`}>
          <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6 print:hidden">
            <div>
              <h2 className="text-xl sm:text-2xl font-bold text-slate-800 dark:text-white tracking-tight">
                Riwayat Jurnal Guru
              </h2>
              <p className="text-slate-500 dark:text-slate-400 text-sm mt-1">
                Laporan riwayat jurnal mengajar seluruh guru
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button onClick={handleExportWordJurnal}
                className="flex items-center gap-2 px-4 py-2.5 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-500/20 rounded-xl text-sm font-semibold transition-all shadow-sm">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M19.5 14.25v-2.625a3.375 3.375 0 0 0-3.375-3.375h-1.5A1.125 1.125 0 0 1 13.5 7.125v-1.5a3.375 3.375 0 0 0-3.375-3.375H8.25m3.75 9v6m3-3H9m1.5-12H5.625c-.621 0-1.125.504-1.125 1.125v17.25c0 .621.504 1.125 1.125 1.125h12.75c.621 0 1.125-.504 1.125-1.125V11.25a9 9 0 0 0-9-9Z" />
                </svg>
                Export Word
              </button>
              <button onClick={() => handlePrint('jurnal')}
                disabled={loadingJurnal || !jurnalData}
                className="disabled:opacity-50 disabled:cursor-not-allowed flex items-center gap-2 px-4 py-2.5 bg-blue-50 dark:bg-blue-500/10 border border-blue-200 dark:border-blue-500/20 text-blue-600 dark:text-blue-400 hover:bg-blue-100 dark:hover:bg-blue-500/20 rounded-xl text-sm font-semibold transition-all shadow-sm">
                <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M6.72 13.829c-.24.03-.48.062-.72.096m.72-.096a42.415 42.415 0 0 1 10.56 0m-10.56 0L6.34 18m10.94-4.171c.24.03.48.062.72.096m-.72-.096L17.66 18m0 0 .229 2.523a1.125 1.125 0 0 1-1.12 1.227H7.231c-.662 0-1.18-.568-1.12-1.227L6.34 18m11.318 0h1.091A2.25 2.25 0 0 0 21 15.75V9.456c0-1.081-.768-2.015-1.837-2.175a48.055 48.055 0 0 0-1.913-.247M6.34 18H5.25A2.25 2.25 0 0 1 3 15.75V9.456c0-1.081.768-2.015 1.837-2.175a48.041 48.041 0 0 1 1.913-.247m10.5 0a48.536 48.536 0 0 0-10.5 0v3.396c0 .63.508 1.141 1.141 1.141h8.218c.633 0 1.141-.51 1.141-1.141V8.25Z" />
                </svg>
                Cetak Jurnal
              </button>
            </div>
          </div>

          <div className="bg-white/70 dark:bg-slate-900/60 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-3xl p-4 sm:p-6 shadow-sm mb-8 print:hidden">
            <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-4 w-full">
              <div className="flex items-center gap-2 flex-1 sm:flex-none">
                <div className="relative w-full sm:w-auto">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 z-50 pointer-events-none">DARI:</span>
                  <DatePicker withPortal={isMobile} onFocus={(e) => { if (isMobile) e.target.readOnly = true; }}
                    selected={new Date(jurnalTglMulai)}
                    onChange={(date) => {
                      if (date) {
                        const y = date.getFullYear();
                        const m = String(date.getMonth() + 1).padStart(2, '0');
                        const d = String(date.getDate()).padStart(2, '0');
                        setJurnalTglMulai(`${y}-${m}-${d}`);
                      }
                    }}
                    dateFormat="dd/MM/yyyy" locale="id" todayButton="Hari Ini" wrapperClassName="w-full"
                    className="w-full sm:w-40 pl-11 pr-8 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 rounded-xl text-slate-700 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all shadow-sm relative z-40"
                    portalId="root-portal"
                  />
                  <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
                  </svg>
                </div>
                <span className="text-slate-300 dark:text-slate-600 font-medium text-sm">-</span>
                <div className="relative w-full sm:w-auto">
                  <span className="absolute left-3 top-1/2 -translate-y-1/2 text-[10px] font-bold text-slate-400 z-50 pointer-events-none">HINGGA:</span>
                  <DatePicker withPortal={isMobile} onFocus={(e) => { if (isMobile) e.target.readOnly = true; }}
                    selected={new Date(jurnalTglAkhir)}
                    onChange={(date) => {
                      if (date) {
                        const y = date.getFullYear();
                        const m = String(date.getMonth() + 1).padStart(2, '0');
                        const d = String(date.getDate()).padStart(2, '0');
                        setJurnalTglAkhir(`${y}-${m}-${d}`);
                      }
                    }}
                    dateFormat="dd/MM/yyyy" locale="id" todayButton="Hari Ini" wrapperClassName="w-full"
                    className="w-full sm:w-40 pl-16 pr-8 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 rounded-xl text-slate-700 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all shadow-sm relative z-40"
                    portalId="root-portal"
                  />
                  <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                    <path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5m-9-6h.008v.008H12v-.008ZM12 15h.008v.008H12V15Zm0 2.25h.008v.008H12v-.008ZM9.75 15h.008v.008H9.75V15Zm0 2.25h.008v.008H9.75v-.008ZM7.5 15h.008v.008H7.5V15Zm0 2.25h.008v.008H7.5v-.008Zm6.75-4.5h.008v.008h-.008v-.008Zm0 2.25h.008v.008h-.008V15Zm0 2.25h.008v.008h-.008v-.008Zm2.25-4.5h.008v.008H16.5v-.008Zm0 2.25h.008v.008H16.5V15Z" />
                  </svg>
                </div>
              </div>
              <div className="relative w-full sm:w-auto">
                <select value={jurnalRombel} onChange={e => setJurnalRombel(e.target.value)}
                  style={{ backgroundImage: 'none' }}
                  className="appearance-none w-full sm:w-40 pl-4 pr-8 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 rounded-xl text-slate-700 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all shadow-sm relative z-40">
                  <option value="Semua">Semua Rombel</option>
                  {(masterData?.rombel || []).map(r => <option key={r} value={r}>{r}</option>)}
                </select>
                <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 15L12 18.75 15.75 15m-7.5-6L12 5.25 15.75 9" />
                </svg>
              </div>
              <div className="relative w-full sm:w-auto">
                <select value={jurnalMapel} onChange={e => setJurnalMapel(e.target.value)}
                  style={{ backgroundImage: 'none' }}
                  className="appearance-none w-full sm:w-40 pl-4 pr-8 py-2.5 bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-white/10 rounded-xl text-slate-700 dark:text-white text-xs font-medium focus:outline-none focus:ring-2 focus:ring-emerald-500/50 focus:border-emerald-500 transition-all shadow-sm relative z-40">
                  <option value="Semua">Semua Mapel</option>
                  {(masterData?.mapel || []).map(m => <option key={m.id_mapel} value={m.nama_mapel}>{m.nama_mapel}</option>)}
                </select>
                <svg className="w-4 h-4 absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none z-40" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8.25 15L12 18.75 15.75 15m-7.5-6L12 5.25 15.75 9" />
                </svg>
              </div>
            </div>
          </div>

          <div className="hidden print:block mb-4">
            <div className="flex items-center gap-4 mb-2 border-b-[3px] border-black pb-2 relative">
              <img src="/logo.png" alt="Logo" className="w-20 h-20 object-contain" />
              <div className="flex-1 text-center">
                <h3 className="text-lg font-bold text-slate-800 tracking-tight">Yayasan NU Miftakhul Khoir Damarjati</h3>
                <h2 className="text-2xl font-bold text-green-700 tracking-tight mt-0.5">MI Miftahul Khoir 1 Karangrejo</h2>
                <p className="text-[10px] text-slate-600 mt-1 tracking-wide font-medium">NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan</p>
              </div>
              <div className="absolute bottom-0 left-0 w-full border-b border-black mt-0.5"></div>
            </div>
            
            <div className="text-center mt-3 mb-3">
              <h3 className="text-base font-bold text-slate-800">Rekapitulasi Jurnal Pembelajaran Guru - {jurnalRombel !== 'Semua' && jurnalMapel !== 'Semua' ? `${jurnalRombel} - ${jurnalMapel}` : (jurnalRombel !== 'Semua' ? jurnalRombel : (jurnalMapel !== 'Semua' ? jurnalMapel : 'Semua Mapel'))}</h3>
              <p className="text-xs text-slate-600 mt-0.5">{getTahunPelajaran()}</p>
              <p className="text-xs text-slate-600 mt-0.5">Periode: {formatDateString(jurnalTglMulai)} s.d. {formatDateString(jurnalTglAkhir)}</p>
            </div>
          </div>

          <div className="mt-6 bg-white/70 dark:bg-slate-900/60 backdrop-blur-xl border border-slate-200 dark:border-white/10 rounded-3xl overflow-hidden shadow-sm print:mt-0 print:border-none print:shadow-none print:rounded-none print:bg-transparent print:overflow-visible">
            <div className="overflow-x-auto print:overflow-visible">
              <table className="w-full text-left border-collapse print:text-black print:bg-white print:table-auto">
                <thead>
                  <tr className="bg-slate-50/80 dark:bg-white/5 border-b border-slate-200 dark:border-white/10 print:bg-gray-200 print:border-black/50">
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider text-center w-[5%]">No</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider w-[15%]">Waktu</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider w-[10%]">Rombel</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider w-[25%]">Mata Pelajaran</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider w-[35%]">Materi & Catatan</th>
                    <th className="px-5 py-4 text-xs font-bold text-slate-500 dark:text-slate-400 print:text-black uppercase tracking-wider w-[10%] text-center">Kehadiran</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-white/5 print:divide-black/20">
                  {loadingJurnal ? (
                    <tr><td colSpan="6" className="text-center py-12"><div className="w-8 h-8 mx-auto border-4 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" /></td></tr>
                  ) : jurnalData?.length > 0 ? (
                    jurnalData.map((j, idx) => (
                      <tr key={j.id} className="hover:bg-slate-50/50 dark:hover:bg-white/5 transition-colors print:hover:bg-transparent">
                        <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300 print:text-black text-center">{idx + 1}</td>
                        <td className="px-5 py-4 text-sm font-medium text-slate-900 dark:text-white print:text-black">
                          <div>{formatDate(j.tanggal)}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">{(j.jam_pelajaran || '-').replace(/\s*\(.*\)/, '')}</div>
                        </td>
                        <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300 print:text-black">{j.rombel}</td>
                        <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300 print:text-black">
                          <div className="font-bold">{j.mata_pelajaran}</div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 mt-1">Guru : {j.master_user?.nama || '-'}</div>
                        </td>
                        <td className="px-5 py-4 text-sm text-slate-600 dark:text-slate-300 print:text-black">
                          <div>{j.materi || '-'}</div>
                          {j.catatan && j.catatan !== '-' && (
                            <div className="text-xs italic text-slate-500 dark:text-slate-400 mt-1">Catatan: {j.catatan}</div>
                          )}
                        </td>
                        <td className="px-5 py-4 text-sm print:text-black">
                          {(() => {
                            const absenList = j.data_absensi_mapel || [];
                            const totalSiswa = masterData?.rombelCounts?.[j.rombel] || 1;
                            const hadirCount = Math.max(0, totalSiswa - absenList.length);
                            const pct = totalSiswa > 0 ? Math.round((hadirCount / totalSiswa) * 100) : 100;
                            const statusColors = {
                              Sakit: 'bg-amber-50 dark:bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-200 dark:border-amber-500/20',
                              Izin: 'bg-blue-50 dark:bg-blue-500/10 text-blue-600 dark:text-blue-400 border-blue-200 dark:border-blue-500/20',
                              Alfa: 'bg-rose-50 dark:bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-200 dark:border-rose-500/20',
                              Dispen: 'bg-purple-50 dark:bg-purple-500/10 text-purple-600 dark:text-purple-400 border-purple-200 dark:border-purple-500/20',
                            };
                            if (absenList.length === 0) return (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 dark:bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[10px] font-bold border border-emerald-200 dark:border-emerald-500/20">
                                <svg className="w-2.5 h-2.5" fill="none" viewBox="0 0 24 24" strokeWidth={3} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="m4.5 12.75 6 6 9-13.5" /></svg>
                                Hadir Semua ({pct}%)
                              </span>
                            );
                            return (
                              <div className="space-y-1">
                                <span className="text-xs font-bold text-slate-500">{pct}% hadir</span>
                                <div className="flex flex-wrap gap-1">
                                  {absenList.map((a, i) => (
                                    <span key={i} className={`inline-flex items-center px-1.5 py-0.5 rounded text-[10px] font-bold border ${statusColors[a.status] || ''}`}>
                                      {a.master_user?.nama || '?'} · {a.status}
                                    </span>
                                  ))}
                                </div>
                              </div>
                            );
                          })()}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr><td colSpan="6" className="text-center py-12 text-slate-500 dark:text-slate-400">Belum ada jurnal mengajar</td></tr>
                  )}
                </tbody>
              </table>
          </div>
        </div>
        </div>
      )}

      {/* Tanda Tangan untuk Print (Ditaruh di luar tabel) */}
      {!loading && swrData && (
        <div className="hidden print:flex justify-between items-end px-12 text-center text-xs text-black w-full mt-12 pt-8">
          <div className="flex flex-col items-center">
            <p className="text-transparent select-none">.</p>
            <p>Disiapkan Oleh,</p>
            <p className="font-bold uppercase mt-1">STAF TATA USAHA,</p>
            <div className="mt-20 inline-block border-b border-black font-bold whitespace-nowrap break-words px-2">{swrData?.adminName || '.......................................'}</div>
            <p className="mt-1">-</p>
          </div>
          <div className="flex flex-col items-center">
            <p>Karangrejo, {formatDateString(new Date().toISOString())}</p>
            <p>Mengetahui Kepala Madrasah,</p>
            <p className="font-bold uppercase mt-1">MI Miftahul Khoir 1 Karangrejo,</p>
            <div className="mt-20 inline-block border-b border-black font-bold whitespace-nowrap break-words px-2">Nur Su&apos;ud, S.Pd.I.</div>
            <p className="mt-1">-</p>
          </div>
        </div>
      )}
      </div>

      {/* Modal Riwayat Detail */}
      {selectedHistory && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50 backdrop-blur-sm print:hidden">
          <div className="bg-white dark:bg-slate-900 rounded-2xl w-full max-w-md shadow-2xl overflow-hidden animate-in fade-in zoom-in-95 duration-200">
            <div className="flex justify-between items-center p-5 border-b border-slate-200 dark:border-white/10">
              <div>
                <h3 className="font-bold text-lg text-slate-900 dark:text-white">Detail {selectedHistory.type}</h3>
                <p className="text-sm text-slate-500">{selectedHistory.name}</p>
              </div>
              <button onClick={() => setSelectedHistory(null)} className="p-2 text-slate-400 hover:text-slate-600 dark:hover:text-white bg-slate-100 hover:bg-slate-200 dark:bg-white/5 dark:hover:bg-white/10 rounded-full transition-colors">
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6 18L18 6M6 6l12 12" /></svg>
              </button>
            </div>
            <div className="p-5 max-h-[60vh] overflow-y-auto">
              {selectedHistory.data.length === 0 ? (
                 <p className="text-center text-slate-500 py-4">Tidak ada catatan</p>
              ) : (
                <div className="space-y-3">
                   {selectedHistory.data.map((item, i) => (
                      <div key={i} className="flex flex-col p-3 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-100 dark:border-white/5">
                         <span className="font-mono text-xs font-semibold text-slate-600 dark:text-slate-300">{formatDate(item.tanggal)}</span>
                         <span className="text-sm text-slate-800 dark:text-white mt-1">{item.catatan || '-'}</span>
                      </div>
                   ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

    </div>

      {/* ----------------- PRINT ONLY BLOCKS ----------------- */}
      <div className="hidden print:block w-full bg-white text-black font-sans page-break-inside-auto">
        
        {/* REKAP PRINT */}
        {printTarget !== 'jurnal' && (
          <div className="w-full">
            <div className="flex items-center gap-4 mb-2 border-b-[3px] border-black pb-2 relative">
              <img src="/logo.png" alt="Logo" className="w-20 h-20 object-contain" />
              <div className="flex-1 text-center">
                <h3 className="text-lg font-bold text-black tracking-tight">Yayasan NU Miftakhul Khoir Damarjati</h3>
                <h2 className="text-2xl font-bold text-black tracking-tight mt-0.5">MI Miftahul Khoir 1 Karangrejo</h2>
                <p className="text-[10px] text-black mt-1 tracking-wide font-medium">NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan</p>
              </div>
              <div className="absolute bottom-0 left-0 w-full border-b border-black mt-0.5"></div>
            </div>
            
            <div className="text-center mt-3 mb-3">
              <h3 className="text-base font-bold text-black">{isAdmin ? 'Laporan Rekapitulasi Presensi Guru' : 'Riwayat Presensi Guru'}</h3>
              <p className="text-xs text-black mt-0.5">{getTahunPelajaran()}</p>
              <p className="text-xs text-black mt-0.5">Periode: {formatDateString(tglMulai)} s.d. {formatDateString(tglAkhir)}</p>
              {!isAdmin && <p className="text-xs text-black mt-0.5">Nama Guru: <span className="font-bold">{user?.nama}</span></p>}
            </div>
            
            <h4 className="font-bold text-black text-[11px] mb-2 flex items-center gap-2">
              REKAPITULASI KEHADIRAN GURU
            </h4>

            <table className="w-full text-left border-collapse text-black table-auto mt-2">
              <thead>
                {isAdmin ? (
                  <tr className="bg-gray-200 border-black/50">
                    <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider text-center border border-black">No</th>
                    <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black col-nama">Nama Guru</th>
                    <th className="px-2 py-2 text-xs font-bold text-black text-center uppercase tracking-wider border border-black">Hadir</th>
                    <th className="px-2 py-2 text-xs font-bold text-black text-center uppercase tracking-wider border border-black">Sakit</th>
                    <th className="px-2 py-2 text-xs font-bold text-black text-center uppercase tracking-wider border border-black">Izin</th>
                    <th className="px-2 py-2 text-xs font-bold text-black text-center uppercase tracking-wider border border-black">Alfa</th>
                    <th className="px-2 py-2 text-xs font-bold text-black text-center uppercase tracking-wider border border-black">Total</th>
                    <th className="px-2 py-2 text-xs font-bold text-black text-center uppercase tracking-wider border border-black">%</th>
                  </tr>
                ) : (
                  <tr className="bg-gray-200 border-black/50">
                    <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black">Tanggal</th>
                    <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black">Waktu</th>
                    <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black">Metode</th>
                    <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black">Status</th>
                    <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black col-nama">Catatan</th>
                  </tr>
                )}
              </thead>
              <tbody>
                {isAdmin && swrData?.type === 'rekap' ? (
                  swrData.guruList.length > 0 ? (
                    swrData.guruList.map((guru, idx) => {
                      const r = swrData.rekapData[guru.id_user];
                      const hadir = r.Hadir || 0;
                      const sakit = r.Sakit || 0;
                      const izin = r.Izin || 0;
                      const alfa = r.Alfa || 0;
                      const total = hadir + sakit + izin + alfa;
                      const persen = total === 0 ? 0 : Math.round((hadir / total) * 100);
                      return (
                        <tr key={guru.id_user}>
                          <td className="px-2 py-2 text-xs text-black text-center border border-black">{idx + 1}</td>
                          <td className="px-2 py-2 text-xs font-bold text-black border border-black col-nama">{guru.nama}</td>
                          <td className="px-2 py-2 text-xs text-center text-black border border-black">{hadir || '-'}</td>
                          <td className="px-2 py-2 text-xs text-center text-black border border-black">{sakit || '-'}</td>
                          <td className="px-2 py-2 text-xs text-center text-black border border-black">{izin || '-'}</td>
                          <td className="px-2 py-2 text-xs text-center text-black border border-black">{alfa || '-'}</td>
                          <td className="px-2 py-2 text-xs text-center text-black border border-black">{total || '-'}</td>
                          <td className="px-2 py-2 text-xs text-center text-black border border-black">{persen > 0 ? persen + '%' : '-'}</td>
                        </tr>
                      );
                    })
                  ) : (
                    <tr><td colSpan="8" className="text-center py-4 text-black border border-black">Belum ada data</td></tr>
                  )
                ) : (
                  swrData?.history?.length > 0 ? (
                    swrData.history.map((row, idx) => (
                      <tr key={idx}>
                        <td className="px-2 py-2 text-xs text-black border border-black">{formatDate(row.tanggal)}</td>
                        <td className="px-2 py-2 text-xs text-black border border-black">{formatTimeShort(row.waktu)}</td>
                        <td className="px-2 py-2 text-xs text-black border border-black">{row.metode || 'GPS'}</td>
                        <td className="px-2 py-2 text-xs text-black border border-black">{row.status}</td>
                        <td className="px-2 py-2 text-xs text-black border border-black">{row.catatan || '-'}</td>
                      </tr>
                    ))
                  ) : (
                    <tr><td colSpan="5" className="text-center py-4 text-black border border-black">Tidak ada riwayat absensi pada rentang tanggal tersebut</td></tr>
                  )
                )}
              </tbody>
            </table>
          </div>
        )}

        {/* JURNAL PRINT */}
        {printTarget !== 'rekap' && isAdmin && (
          <div className="w-full mt-8">
            <div className="flex items-center gap-4 mb-2 border-b-[3px] border-black pb-2 relative">
              <img src="/logo.png" alt="Logo" className="w-20 h-20 object-contain" />
              <div className="flex-1 text-center">
                <h3 className="text-lg font-bold text-black tracking-tight">Yayasan NU Miftakhul Khoir Damarjati</h3>
                <h2 className="text-2xl font-bold text-black tracking-tight mt-0.5">MI Miftahul Khoir 1 Karangrejo</h2>
                <p className="text-[10px] text-black mt-1 tracking-wide font-medium">NPSN: 60716857 | Jl. Sumber Keling No. 11, Dsn. Krajan, Ds. Karangrejo, Kec. Purwosari, Kabupaten Pasuruan</p>
              </div>
              <div className="absolute bottom-0 left-0 w-full border-b border-black mt-0.5"></div>
            </div>
            
            <div className="text-center mt-3 mb-3">
              <h3 className="text-base font-bold text-black">Rekapitulasi Jurnal Pembelajaran Guru - {jurnalRombel !== 'Semua' && jurnalMapel !== 'Semua' ? `${jurnalRombel} - ${jurnalMapel}` : (jurnalRombel !== 'Semua' ? jurnalRombel : (jurnalMapel !== 'Semua' ? jurnalMapel : 'Semua Mapel'))}</h3>
              <p className="text-xs text-black mt-0.5">{getTahunPelajaran()}</p>
              <p className="text-xs text-black mt-0.5">Periode: {formatDateString(jurnalTglMulai)} s.d. {formatDateString(jurnalTglAkhir)}</p>
            </div>

            <table className="w-full text-left border-collapse text-black table-auto mt-2">
              <thead>
                <tr className="bg-gray-200 border-black/50">
                  <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider text-center border border-black w-[5%]">No</th>
                  <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black w-[15%]">Waktu</th>
                  <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black w-[10%]">Rombel</th>
                  <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black w-[25%]">Mata Pelajaran</th>
                  <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black w-[35%]">Materi & Catatan</th>
                  <th className="px-2 py-2 text-xs font-bold text-black uppercase tracking-wider border border-black w-[10%] text-center">Kehadiran</th>
                </tr>
              </thead>
              <tbody>
                {loadingJurnal ? (
                  <tr><td colSpan="6" className="text-center py-4 border border-black">Memuat...</td></tr>
                ) : jurnalData?.length > 0 ? (
                  jurnalData.map((j, idx) => (
                    <tr key={j.id}>
                      <td className="px-2 py-2 text-xs text-black text-center border border-black">{idx + 1}</td>
                      <td className="px-2 py-2 text-xs text-black border border-black">
                        <div>{formatDate(j.tanggal)}</div>
                        <div className="text-[10px] mt-1">{(j.jam_pelajaran || '-').replace(/\s*\(.*\)/, '')}</div>
                      </td>
                      <td className="px-2 py-2 text-xs text-black border border-black">{j.rombel}</td>
                      <td className="px-2 py-2 text-xs text-black border border-black">
                        <div className="font-bold">{j.mata_pelajaran}</div>
                        <div className="text-[10px] mt-1">Guru : {j.master_user?.nama || '-'}</div>
                      </td>
                      <td className="px-2 py-2 text-xs text-black border border-black">
                        <div>{j.materi || '-'}</div>
                        {j.catatan && j.catatan !== '-' && (
                          <div className="text-[10px] italic mt-1">Catatan: {j.catatan}</div>
                        )}
                      </td>
                      <td className="px-2 py-2 text-xs text-center text-black border border-black">
                        {(() => {
                          const totalSiswa = masterData?.rombelCounts?.[j.rombel] || 1;
                          const absenCount = j.data_absensi_mapel?.length || 0;
                          const hadirCount = Math.max(0, totalSiswa - absenCount);
                          const persentase = totalSiswa > 0 ? Math.round((hadirCount / totalSiswa) * 100) : 100;
                          return `${persentase}%`;
                        })()}
                      </td>
                    </tr>
                  ))
                ) : (
                  <tr><td colSpan="6" className="text-center py-4 border border-black">Belum ada jurnal mengajar</td></tr>
                )}
              </tbody>
            </table>
          </div>
        )}
        
        {/* TANDA TANGAN */}
        {(printTarget === 'jurnal' ? jurnalData && !loadingJurnal : swrData && !loading) && (
          <div className="print-ttd-block flex justify-between items-end px-12 text-center text-xs text-black w-full mt-12 pt-8" style={{ pageBreakInside: 'avoid' }}>
            <div className="flex flex-col items-center">
              <p className="text-transparent select-none">.</p>
              <p>Disiapkan Oleh,</p>
              <p className="font-bold uppercase mt-1">STAF TATA USAHA,</p>
              <div className="mt-20 inline-block border-b border-black font-bold whitespace-nowrap break-words px-2">{swrData?.adminName || '.......................................'}</div>
              <p className="mt-1">-</p>
            </div>
            <div className="flex flex-col items-center">
              <p>Karangrejo, {formatDateString(new Date().toISOString())}</p>
              <p>Mengetahui Kepala Madrasah,</p>
              <p className="font-bold uppercase mt-1">MI Miftahul Khoir 1 Karangrejo,</p>
              <div className="mt-20 inline-block border-b border-black font-bold whitespace-nowrap break-words px-2">Nur Su&apos;ud, S.Pd.I.</div>
              <p className="mt-1">-</p>
            </div>
          </div>
        )}
      </div>

      <style dangerouslySetInnerHTML={{__html: `
        @media print {
          :root { color-scheme: light !important; }
          @page { size: 215mm 330mm; margin: 10mm 10mm 10mm 15mm; background: white !important; }
          body, html { background: white !important; background-color: white !important; color: black !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
          .page-break-after { page-break-after: always; }
          
          /* Force all containers to be visible and not clip during print */
          * { overflow: visible !important; }
          
          table { width: 100%; border-collapse: collapse; margin-top: 1rem; page-break-inside: auto; table-layout: auto; }
          tr { page-break-inside: avoid; page-break-after: auto; }
          thead { display: table-header-group; }
          
          /* Wrap text in all cells so the table fits within the printable area */
          th, td { border: 1px solid #000; padding: 4px 5px; color: #000 !important; font-size: 9px; white-space: normal; word-wrap: break-word; overflow-wrap: break-word; }
          th { background: #e2e8f0 !important; -webkit-print-color-adjust: exact; }
          
          /* Kolom fit agar menyesuaikan karakter terpanjang tanpa wrap text */
          .col-fit { white-space: nowrap !important; width: 1% !important; word-wrap: normal !important; overflow-wrap: normal !important; }

          /* Kolom Nama Guru / Materi melar dan wrap text */
          .col-nama { white-space: normal !important; width: auto !important; word-wrap: break-word; }
          
          /* Hilangkan border khusus untuk baris tanda tangan */
          tr.print-no-border > td { border: none !important; }
          
          /* Pastikan blok tanda tangan tidak terpisah halaman */
          .print-ttd-block { page-break-inside: avoid !important; break-inside: avoid !important; }
        }
      `}} />
    </>
  );
}
