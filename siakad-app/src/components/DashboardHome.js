'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAuth } from '@/context/AuthContext';
import {
  NAV_CONFIG,
  NAV_GROUP_ORDER,
  QUICK_MENU_CONFIG,
  getNavGroup,
  getQuickMenuItems,
} from '@/lib/navigationConfig';
import { supabase } from '@/lib/supabase';
import { getTodayDate } from '@/lib/dateUtils';
import useSWR from 'swr';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useGeofenceReminder } from '@/hooks/useGeofenceReminder';
import { useIsOffline } from '@/hooks/useMuridOfflineData';
import OfflineBanner from '@/components/OfflineBanner';
import AbsenGPSWidget from '@/components/AbsenGPSWidget';
import DoubleBackToExit from '@/components/DoubleBackToExit';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement,
} from 'chart.js';
import { Bar, Doughnut } from 'react-chartjs-2';

ChartJS.register(
  CategoryScale,
  LinearScale,
  BarElement,
  Title,
  Tooltip,
  Legend,
  ArcElement
);

const isActiveStudent = (student) => (
  (student.status_siswa || (student.status_aktif === 'Aktif' ? 'Aktif' : 'Nonaktif')) === 'Aktif'
);

const DEFAULT_MENU_COLOR = 'text-slate-600 bg-slate-100 dark:text-slate-300 dark:bg-slate-800';
const ALL_MENU_DIALOG_ID = 'all-menu-dialog';

function getMenuColorFallback(href, roleColorMap) {
  if (roleColorMap[href]) return roleColorMap[href];
  if (href === '/dashboard') return 'text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-500/10';
  if (href.includes('/pengumuman')) return 'text-amber-600 bg-amber-50 dark:text-amber-400 dark:bg-amber-500/10';
  if (href.includes('/bank-soal')) return 'text-teal-600 bg-teal-50 dark:text-teal-400 dark:bg-teal-500/10';
  if (href.includes('/verifikasi')) return 'text-indigo-600 bg-indigo-50 dark:text-indigo-400 dark:bg-indigo-500/10';
  return DEFAULT_MENU_COLOR;
}

export default function DashboardHome() {
  const { user } = useAuth();
  const pathname = usePathname();
  const userRole = user?.role;
  const [isAllMenuOpen, setIsAllMenuOpen] = useState(false);
  const allMenuTriggerRef = useRef(null);
  const allMenuCloseRef = useRef(null);
  const pushedMenuHistoryRef = useRef(false);
  const restoreFocusOnCloseRef = useRef(false);

  const quickMenuItems = useMemo(() => getQuickMenuItems(userRole), [userRole]);
  const menuColorByHref = useMemo(() => {
    const map = {};
    (QUICK_MENU_CONFIG[userRole] || []).forEach(item => {
      if (item.href && item.color) map[item.href] = item.color;
    });
    return map;
  }, [userRole]);

  const allMenuGroups = useMemo(() => {
    const roleItems = NAV_CONFIG[userRole] || [];
    const grouped = new Map();
    roleItems.forEach(item => {
      const groupName = getNavGroup(item, userRole);
      if (!grouped.has(groupName)) grouped.set(groupName, []);
      grouped.get(groupName).push(item);
    });
    return NAV_GROUP_ORDER
      .filter(groupName => grouped.has(groupName))
      .map(groupName => ({ label: groupName, items: grouped.get(groupName) }));
  }, [userRole]);

  const closeAllMenu = useCallback((options = {}) => {
    const { popHistory = true, restoreFocus = true } = options;
    restoreFocusOnCloseRef.current = restoreFocus;
    setIsAllMenuOpen(false);
    if (popHistory && pushedMenuHistoryRef.current) {
      pushedMenuHistoryRef.current = false;
      try {
        if (window.history.state?.siakad_all_menu) {
          window.history.back();
        }
      } catch {
        // Ignore history errors in restricted WebViews
      }
    } else if (!popHistory) {
      pushedMenuHistoryRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isAllMenuOpen) {
      if (restoreFocusOnCloseRef.current) {
        restoreFocusOnCloseRef.current = false;
        allMenuTriggerRef.current?.focus();
      }
      return undefined;
    }

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    try {
      const currentState = window.history.state || {};
      if (!currentState.siakad_all_menu) {
        window.history.pushState(
          { ...currentState, siakad_home_guard: true, siakad_all_menu: true },
          '',
          window.location.href
        );
        pushedMenuHistoryRef.current = true;
      }
    } catch {
      pushedMenuHistoryRef.current = false;
    }

    const focusTimer = window.requestAnimationFrame(() => {
      allMenuCloseRef.current?.focus();
    });

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeAllMenu({ popHistory: true, restoreFocus: true });
      }
    };

    const handlePopState = () => {
      pushedMenuHistoryRef.current = false;
      restoreFocusOnCloseRef.current = true;
      setIsAllMenuOpen(false);
    };

    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.cancelAnimationFrame(focusTimer);
      document.body.style.overflow = previousOverflow;
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('popstate', handlePopState);
    };
  }, [isAllMenuOpen, closeAllMenu]);
  
  // URL deployment APK Gen (Vercel) — hardcoded agar tidak bergantung pada env variable
  const APK_GEN_URL = process.env.NEXT_PUBLIC_APK_GEN_URL || "https://rpm-gen-smoky.vercel.app";

  // 📍 Geofence Reminder: secara otomatis memantau posisi GPS guru
  // dan mengirim pengingat absensi jika berada di area sekolah
  useGeofenceReminder(user);

  // Deteksi offline khusus role Murid untuk tampilkan banner
  const isMuridOffline = useIsOffline();

  const { data, error: dashboardError } = useSWR(user ? `dashboard-stats-${user.id_user}` : null, async () => {
    const today = getTodayDate();
    const monthStart = today.slice(0, 7) + '-01';

    // ─── TAHAP 1: Ambil data fondasi secara PARALEL ───────────────────────────
    // pengaturan_sekolah + kalender diambil bersamaan untuk menghilangkan waterfall
    const [pengaturanRes, kalenderBaseRes] = await Promise.all([
      supabase.from('pengaturan_sekolah').select('tgl_mulai_efektif').limit(1).maybeSingle(),
      // Ambil kalender dari awal bulan dulu sebagai fallback sementara calcStart belum diketahui
      supabase.from('master_kalender').select('tanggal, tipe_hari').gte('tanggal', monthStart).lte('tanggal', today),
    ]);

    const pengaturan = pengaturanRes.data || {};
    let calcStart = pengaturan.tgl_mulai_efektif || monthStart;
    if (calcStart > today) calcStart = monthStart;

    // Jika calcStart lebih awal dari monthStart, perlu ambil kalender ulang dengan range yang benar
    let kalenderData = kalenderBaseRes.data;
    if (calcStart < monthStart) {
      const { data: fullKalender } = await supabase
        .from('master_kalender').select('tanggal, tipe_hari')
        .gte('tanggal', calcStart).lte('tanggal', today);
      kalenderData = fullKalender;
    }

    const liburSet = new Set((kalenderData || []).filter(k => k.tipe_hari === 'Libur').map(k => k.tanggal));

    // Hitung hari efektif & validDates dalam satu loop
    let hariEfektif = 0;
    const validDates = [];
    const validDateSet = new Set(); // untuk lookup O(1), gantikan Array.includes()
    let curr = new Date(calcStart);
    const end = new Date(today);
    while (curr <= end) {
      if (curr.getDay() !== 0) {
        const dateStr = curr.toISOString().split('T')[0];
        if (!liburSet.has(dateStr)) {
          hariEfektif++;
          validDates.push(dateStr);
          validDateSet.add(dateStr);
        }
      }
      curr.setDate(curr.getDate() + 1);
    }

    // ─── MURID ────────────────────────────────────────────────────────────────
    if (user.role === 'Murid') {
      // Filter status di DB: hanya ambil non-hadir agar payload lebih kecil
      const { data: absenMurid } = await supabase
        .rpc('get_rekap_kehadiran_murid', {
          p_tgl_mulai: calcStart,
          p_tgl_akhir: today,
          p_rombel: null,
          p_id_murid: user.id_user,
        })
        .then(res => ({
          ...res,
          data: (res.data || []).filter(r => ['Sakit', 'Izin', 'Alfa', 'Alpa'].includes(r.status)),
        }));

      let s = 0, i = 0, a = 0;
      (absenMurid || []).forEach(ab => {
        if (validDateSet.has(ab.tanggal)) {
          if (ab.status === 'Sakit') s++;
          else if (ab.status === 'Izin') i++;
          else a++; // Alfa / Alpa
        }
      });

      const h = Math.max(0, hariEfektif - (s + i + a));
      const pct = hariEfektif > 0 ? Math.round((h / hariEfektif) * 100) : 0;
      return { muridStats: { hadir: h, izin: i, sakit: s, alpa: a, persentase: pct } };

    } else {
      // ─── GURU / KEPALA / ADMIN / WALI KELAS ──────────────────────────────────

      const isKepala = user.role === 'Kepala Madrasah';
      const isWali   = user.role === 'Wali Kelas';
      const isGuru   = user.role === 'Guru Mapel';
      const isAdmin  = user.role === 'Admin';

      // Bangun query jumlah murid (filter rombel untuk Wali Kelas)
      let muridCountQuery = supabase
        .from('master_user').select('id_user, status_siswa, status_aktif')
        .eq('role', 'Murid').eq('status_aktif', 'Aktif');
      if (isWali && user.rombel && user.rombel !== '-') {
        muridCountQuery = muridCountQuery.eq('rombel', user.rombel);
      }

      // ─── TAHAP 2: Semua query dasar secara PARALEL ────────────────────────
      const [
        guruRes,
        muridRes,
        pendingRes,
        activeTeachersRes,
        verifikasiDataRes,
        tapGuruRes,
        tapMuridRes,
        guruAbsenRes,    // hanya untuk Wali/Guru
        muridRombelRes,  // hanya untuk Wali Kelas
      ] = await Promise.all([
        // Jumlah guru aktif
        supabase.from('master_user')
          .select('id', { count: 'exact', head: true })
          .in('role', ['Wali Kelas', 'Guru Mapel', 'Kepala Madrasah'])
          .eq('status_aktif', 'Aktif'),

        // Jumlah murid (sudah difilter sesuai role di atas)
        muridCountQuery,

        // Absen GPS menunggu verifikasi hari ini
        supabase.from('log_gps_guru')
          .select('id', { count: 'exact', head: true })
          .eq('tanggal', today).eq('status', 'Menunggu Verifikasi'),

        // Kepala: daftar guru aktif (untuk hitung unverified days)
        isKepala
          ? supabase.from('master_user').select('id_user, role, status_aktif')
              .in('role', ['Wali Kelas', 'Guru Mapel', 'Kepala Madrasah'])
              .eq('status_aktif', 'Aktif')
          : Promise.resolve({ data: null }),

        // Kepala: data verifikasi guru dalam periode
        isKepala
          ? supabase.from('verifikasi_guru').select('tanggal, id_guru')
              .gte('tanggal', calcStart).lte('tanggal', today)
          : Promise.resolve({ data: null }),

        // Kepala: tap mandiri guru hari ini
        isKepala
          ? supabase.rpc('get_rekap_kehadiran_guru', {
              p_tgl_mulai: today,
              p_tgl_akhir: today,
              p_id_guru: null,
            })
          : Promise.resolve({ data: [] }),

        // Kepala: tap mandiri murid hari ini
        isKepala
          ? supabase.rpc('get_rekap_kehadiran_murid', {
              p_tgl_mulai: today,
              p_tgl_akhir: today,
              p_rombel: null,
              p_id_murid: null,
            })
          : Promise.resolve({ data: [] }),

        // Wali/Guru: absensi guru sendiri (untuk % kehadiran guru)
        (isWali || isGuru)
          ? supabase.rpc('get_rekap_kehadiran_guru', {
              p_tgl_mulai: calcStart,
              p_tgl_akhir: today,
              p_id_guru: user.id_user,
            }).then(res => ({
              ...res,
              data: (res.data || []).filter(r => ['Sakit', 'Izin', 'Alfa'].includes(r.status)),
            }))
          : Promise.resolve({ data: [] }),

        // Wali Kelas: daftar murid rombel (untuk hitung % kehadiran murid)
        isWali
          ? supabase.from('master_user').select('id_user, status_siswa, status_aktif')
              .eq('role', 'Murid').eq('rombel', user.rombel).eq('status_aktif', 'Aktif')
          : Promise.resolve({ data: [] }),
      ]);

      // ─── Hitung unverified days (Kepala) ──────────────────────────────────
      let unverifiedDaysCount = 0;
      if (isKepala && activeTeachersRes.data && verifikasiDataRes.data) {
        const activeTeacherIds = activeTeachersRes.data
          .filter(t => ['Wali Kelas', 'Guru Mapel', 'Kepala Madrasah'].includes(t.role) && t.status_aktif === 'Aktif')
          .map(t => t.id_user);
        const verifikasiSet = new Set(verifikasiDataRes.data.map(v => `${v.tanggal}_${v.id_guru}`));
        for (const dateStr of validDates) {
          for (const teacherId of activeTeacherIds) {
            if (!verifikasiSet.has(`${dateStr}_${teacherId}`)) {
              unverifiedDaysCount++;
              break;
            }
          }
        }
      }

      // ─── % Kehadiran Guru (Wali/Guru) ────────────────────────────────────
      let persentaseHadirGuru = 0;
      if (isWali || isGuru) {
        // guruAbsenRes sudah difilter status non-hadir di DB
        let tidakHadirGuruCount = 0;
        (guruAbsenRes.data || []).forEach(a => {
          if (validDateSet.has(a.tanggal)) tidakHadirGuruCount++;
        });
        const totalHadirGuru = Math.max(0, hariEfektif - tidakHadirGuruCount);
        persentaseHadirGuru = hariEfektif > 0 ? Math.min(100, Math.round((totalHadirGuru / hariEfektif) * 100)) : 0;
      }

      let resStats = {
        guru: guruRes.count ?? '-',
        murid: (muridRes.data || []).filter(isActiveStudent).length,
        pending: pendingRes.count ?? '-',
        unverifiedDays: unverifiedDaysCount,
        jurnal: '-',
        persentaseHadirGuru,
        persentaseJurnal: 0,
        persentaseHadirMurid: 0,
        totalHadirMurid: 0,
        tapGuruHariIni: (tapGuruRes?.data || []).filter(g => g.metode && g.metode !== 'Otomatis').length,
        tapMuridHariIni: (tapMuridRes?.data || []).filter(m => m.catatan === 'Tap NFC' || m.catatan === 'Terlambat').length,
      };

      // ─── TAHAP 3: Query lanjutan (Jurnal + Absen Murid) paralel ──────────
      if (isWali || isGuru) {
        const nisnList = (muridRombelRes.data || []).filter(isActiveStudent).map(m => m.id_user);

        // Siapkan semua query sekunder secara paralel
        const [
          jurnalRes,
          jadwalRes,         // hanya Guru Mapel
          absenMuridRes,     // absensi murid periode
          totalMuridAktifRes // hanya Guru Mapel (untuk % murid sekolah)
        ] = await Promise.all([
          // Jurnal guru
          supabase.from('jurnal_guru')
            .select('tanggal' + (isGuru ? ', rombel' : ''))
            .eq('id_guru', user.id_user)
            .gte('tanggal', calcStart).lte('tanggal', today),

          // Jadwal pelajaran (hanya Guru Mapel)
          isGuru
            ? supabase.from('jadwal_pelajaran').select('hari, rombel').eq('id_guru', user.id_user)
            : Promise.resolve({ data: [] }),

          // Absensi murid: filter non-hadir di DB untuk kurangi payload
          isWali && nisnList.length > 0
            ? supabase.rpc('get_rekap_kehadiran_murid', {
                p_tgl_mulai: calcStart,
                p_tgl_akhir: today,
                p_rombel: user.rombel || null,
                p_id_murid: null,
              }).then(res => ({
                ...res,
                data: (res.data || []).filter(r => nisnList.includes(r.id_murid) && ['Sakit', 'Izin', 'Alfa', 'Alpa'].includes(r.status)),
              }))
            : isGuru
              ? supabase.rpc('get_rekap_kehadiran_murid', {
                  p_tgl_mulai: calcStart,
                  p_tgl_akhir: today,
                  p_rombel: null,
                  p_id_murid: null,
                }).then(res => ({
                  ...res,
                  data: (res.data || []).filter(r => ['Sakit', 'Izin', 'Alfa', 'Alpa'].includes(r.status)),
                }))
              : Promise.resolve({ data: [] }),

          // Jumlah murid aktif sekolah (hanya untuk Guru Mapel)
          isGuru
            ? supabase.from('master_user')
                .select('id_user, status_siswa, status_aktif')
                .eq('role', 'Murid').eq('status_aktif', 'Aktif')
            : Promise.resolve({ data: [] }),
        ]);

        const jurnalArr = jurnalRes.data || [];

        // ── Hitung % Jurnal ──────────────────────────────────────────────────
        if (isWali) {
          const uniqueJurnalDates = new Set(jurnalArr.map(j => j.tanggal));
          resStats.persentaseJurnal = hariEfektif > 0 ? Math.min(100, Math.round((uniqueJurnalDates.size / hariEfektif) * 100)) : 0;
          resStats.jurnal = jurnalArr.length;
        } else {
          // Guru Mapel: hitung dari jadwal_pelajaran
          const jadwalArr = jadwalRes.data || [];

          const dowOccurrences = {};
          let cur2 = new Date(calcStart + 'T00:00:00');
          const endDate2 = new Date(today + 'T00:00:00');
          while (cur2 <= endDate2) {
            const dow = cur2.getDay();
            const ds = cur2.toISOString().split('T')[0];
            if (dow !== 0 && !liburSet.has(ds)) {
              dowOccurrences[dow] = (dowOccurrences[dow] || 0) + 1;
            }
            cur2.setDate(cur2.getDate() + 1);
          }

          let scheduleSet;
          if (jadwalArr.length > 0) {
            scheduleSet = new Set(jadwalArr.map(j => `${j.hari}__${j.rombel}`));
          } else {
            scheduleSet = new Set();
            jurnalArr.forEach(j => {
              const dow = new Date(j.tanggal + 'T00:00:00').getDay();
              scheduleSet.add(`${dow}__${j.rombel}`);
            });
          }

          let totalExpected = 0;
          scheduleSet.forEach(key => {
            const dow = parseInt(key.split('__')[0], 10);
            totalExpected += dowOccurrences[dow] || 0;
          });

          const uniqueTanggalRombel = new Set(jurnalArr.map(j => `${j.tanggal}__${j.rombel}`));
          resStats.persentaseJurnal = totalExpected > 0 ? Math.min(100, Math.round((uniqueTanggalRombel.size / totalExpected) * 100)) : 0;
          resStats.jurnal = jurnalArr.length;
          resStats.jadwalResmi = jadwalArr.length > 0;
        }

        // ── Hitung % Kehadiran Murid ─────────────────────────────────────────
        const absenMuridArr = absenMuridRes.data || [];
        let tidakHadirCount = 0;
        absenMuridArr.forEach(a => {
          if (validDateSet.has(a.tanggal)) tidakHadirCount++;
        });

        if (isWali) {
          const totalPossible = hariEfektif * nisnList.length;
          const hadirMurid = Math.max(0, totalPossible - tidakHadirCount);
          resStats.persentaseHadirMurid = totalPossible > 0 ? Math.min(100, Math.round((hadirMurid / totalPossible) * 100)) : 0;
        } else {
          const totalMuridAktif = (totalMuridAktifRes.data || []).filter(isActiveStudent).length;
          const totalPossible = hariEfektif * totalMuridAktif;
          const totalMasuk = Math.max(0, totalPossible - tidakHadirCount);
          resStats.persentaseHadirMurid = totalPossible > 0 ? Math.min(100, Math.round((totalMasuk / totalPossible) * 100)) : 0;
          resStats.totalHadirMurid = totalMasuk;
        }
      }

      // ─── Chart data (Admin / Kepala) ──────────────────────────────────────
      let resChartData = null;
      if (isAdmin || isKepala) {
        const calendarStart = new Date(`${today}T00:00:00Z`);
        calendarStart.setUTCDate(calendarStart.getUTCDate() - 59);
        const calendarStartStr = calendarStart.toISOString().slice(0, 10);
        const [usersRes, calendarRes] = await Promise.all([
          supabase.from('master_user')
            .select('id_user, role, rombel, status_aktif, status_siswa')
            .in('role', ['Murid', 'Wali Kelas', 'Guru Mapel', 'Kepala Madrasah'])
            .eq('status_aktif', 'Aktif'),
          supabase.from('master_kalender')
            .select('tanggal, tipe_hari')
            .gte('tanggal', calendarStartStr)
            .lte('tanggal', today),
        ]);
        for (const result of [usersRes, calendarRes]) {
          if (result.error) throw result.error;
        }

        const holidays = new Set((calendarRes.data || [])
          .filter(day => day.tipe_hari === 'Libur')
          .map(day => day.tanggal));
        const dates = [];
        const dateCursor = new Date(`${today}T00:00:00Z`);
        while (dates.length < 7 && dateCursor >= calendarStart) {
          const dateStr = dateCursor.toISOString().slice(0, 10);
          if (dateCursor.getUTCDay() !== 0 && !holidays.has(dateStr)) dates.unshift(dateStr);
          dateCursor.setUTCDate(dateCursor.getUTCDate() - 1);
        }

        const attendanceStart = dates[0] || today;
        const [nfcRes, gpsRes] = await Promise.all([
          supabase.rpc('get_rekap_absensi_nfc', {
            p_tgl_mulai: attendanceStart,
            p_tgl_akhir: today,
            p_id_user: null,
            p_role: null,
          }),
          supabase.from('log_gps_guru')
            .select('tanggal, id_guru')
            .gte('tanggal', attendanceStart)
            .lte('tanggal', today),
        ]);
        for (const result of [nfcRes, gpsRes]) {
          if (result.error) throw result.error;
        }

        const users = usersRes.data || [];
        const activeStudents = users.filter(user => user.role === 'Murid' && isActiveStudent(user));
        const activeStudentIds = new Set(activeStudents.map(student => student.id_user));
        const studentRombelById = new Map(activeStudents.map(student => [student.id_user, student.rombel]));
        const activeStaffIds = new Set(users
          .filter(user => user.role !== 'Murid' && user.status_aktif === 'Aktif')
          .map(staff => staff.id_user));
        const rombelCounts = new Map();
        activeStudents.forEach(student => {
          if (student.rombel && student.rombel !== '-') rombelCounts.set(student.rombel, 0);
        });

        const nfcRecords = nfcRes.data || [];
        const gpsRecords = gpsRes.data || [];
        const nfcByDate = new Map();
        const gpsByDate = new Map();
        dates.forEach(date => {
          nfcByDate.set(date, new Set());
          gpsByDate.set(date, new Set());
        });

        nfcRecords.forEach(record => {
          if (record.tanggal === today && activeStudentIds.has(record.id_user)) {
            const rombel = studentRombelById.get(record.id_user);
            if (rombelCounts.has(rombel)) rombelCounts.set(rombel, rombelCounts.get(rombel) + 1);
          }
          if (!nfcByDate.has(record.tanggal)) return;
          if (activeStudentIds.has(record.id_user) || activeStaffIds.has(record.id_user)) {
            nfcByDate.get(record.tanggal).add(record.id_user);
          }
        });
        gpsRecords.forEach(record => {
          if (gpsByDate.has(record.tanggal) && activeStaffIds.has(record.id_guru)) {
            gpsByDate.get(record.tanggal).add(record.id_guru);
          }
        });

        const rombels = [...rombelCounts.keys()].sort((a, b) => a.localeCompare(b, 'id'));
        const rombelColors = ['#10b981', '#3b82f6', '#f59e0b', '#8b5cf6', '#ec4899', '#14b8a6', '#f97316', '#6366f1', '#84cc16', '#06b6d4', '#ef4444', '#a855f7'];
        const tapTodayTotal = [...rombelCounts.values()].reduce((sum, count) => sum + count, 0);

        resChartData = {
          doughnut: {
            labels: rombels,
            datasets: [{
              data: rombels.map(rombel => rombelCounts.get(rombel)),
              backgroundColor: rombels.map((_, index) => rombelColors[index % rombelColors.length]),
              borderWidth: 0,
            }],
            total: tapTodayTotal,
          },
          bar: {
            labels: dates.map(date => `${date.slice(8, 10)}-${date.slice(5, 7)}`),
            datasets: [
              { label: 'Tap NFC', data: dates.map(date => nfcByDate.get(date)?.size || 0), backgroundColor: '#3b82f6', borderRadius: 4 },
              { label: 'GPS', data: dates.map(date => gpsByDate.get(date)?.size || 0), backgroundColor: '#10b981', borderRadius: 4 },
            ],
          }
        };
      }

      return { stats: resStats, chartData: resChartData };
    }
  });

  const stats = data?.stats || { guru: '-', murid: '-', pending: '-', jurnal: '-' };
  const muridStats = data?.muridStats || { hadir: 0, izin: 0, sakit: 0, alpa: 0, persentase: 0 };
  const chartData = data?.chartData || null;

  if (!user) return null;

  const today = new Date().toLocaleDateString('id-ID', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' });

  const cardsConfig = {
    Admin: [
      { label: 'Hari Ini', value: new Date().getDate(), sub: new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }), gradient: 'from-emerald-500 to-teal-600' },
      { label: 'Total Guru', value: stats.guru, sub: 'Aktif', gradient: 'from-emerald-500 to-teal-600' },
      { label: 'Total Murid', value: stats.murid, sub: 'Aktif', gradient: 'from-amber-500 to-orange-500' },
    ],
    'Kepala Madrasah': [
      { label: 'Hari Ini', value: new Date().getDate(), sub: new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }), gradient: 'from-emerald-500 to-teal-600' },
      { label: 'Murid Tap Mandiri', value: stats.murid !== '-' && stats.murid > 0 ? `${Math.round((stats.tapMuridHariIni / stats.murid) * 100)}%` : '0%', sub: `${stats.tapMuridHariIni} dari ${stats.murid} Siswa`, gradient: 'from-amber-500 to-orange-500' },
      { label: 'Guru Tap Mandiri', value: stats.guru !== '-' && stats.guru > 0 ? `${Math.round((stats.tapGuruHariIni / stats.guru) * 100)}%` : '0%', sub: `${stats.tapGuruHariIni} dari ${stats.guru} Guru`, gradient: 'from-blue-500 to-indigo-600' },
    ],
    'Wali Kelas': [
      { label: 'Kehadiran Anda', value: `${stats.persentaseHadirGuru || 0}%`, sub: 'Keseluruhan', gradient: 'from-emerald-500 to-teal-600' },
      { label: 'Kehadiran Murid', value: `${stats.persentaseHadirMurid || 0}%`, sub: `Rombel ${user.rombel}`, gradient: 'from-blue-500 to-indigo-600' },
      { label: 'Jurnal Guru', value: `${stats.persentaseJurnal || 0}%`, sub: 'Keseluruhan', gradient: 'from-amber-500 to-orange-500' },
    ],
    'Guru Mapel': [
      { label: 'Kehadiran Anda', value: `${stats.persentaseHadirGuru || 0}%`, sub: 'Keseluruhan', gradient: 'from-emerald-500 to-teal-600' },
      { label: 'Kehadiran Murid', value: `${stats.persentaseHadirMurid || 0}%`, sub: 'Seluruh Sekolah', gradient: 'from-blue-500 to-indigo-600' },
      { label: 'Jurnal Guru', value: `${stats.persentaseJurnal || 0}%`, sub: stats.jadwalResmi ? 'Jadwal Resmi' : 'Est. dari Riwayat', gradient: 'from-amber-500 to-orange-500' },
    ],
    Murid: [
      { label: 'Hari Ini', value: new Date().getDate(), sub: new Date().toLocaleDateString('id-ID', { month: 'long', year: 'numeric' }), gradient: 'from-emerald-500 to-teal-600' },
      { label: 'Wali Kelas', value: user.wali_kelas || '-', sub: user.rombel, gradient: 'from-emerald-500 to-teal-600' },
    ],
  };

  const cards = cardsConfig[user.role] || [];

  const statStyles = {
    emerald: 'bg-emerald-50 dark:bg-emerald-500/10 border border-emerald-100 dark:border-emerald-500/20 text-emerald-600 dark:text-emerald-400 shadow-sm',
    amber: 'bg-amber-50 dark:bg-amber-500/10 border border-amber-100 dark:border-amber-500/20 text-amber-600 dark:text-amber-400 shadow-sm',
    rose: 'bg-rose-50 dark:bg-rose-500/10 border border-rose-100 dark:border-rose-500/20 text-rose-600 dark:text-rose-400 shadow-sm',
    slate: 'bg-slate-50 dark:bg-slate-500/10 border border-slate-100 dark:border-slate-500/20 text-slate-600 dark:text-slate-400 shadow-sm'
  };

  return (
    <div className="space-y-6 sm:space-y-8 animate-in fade-in slide-in-from-bottom-8 duration-700">
      <DoubleBackToExit />
      <div className="bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl rounded-[2rem] p-6 lg:p-8 border border-white/60 dark:border-white/10 shadow-[0_8px_30px_rgb(0,0,0,0.04)] relative overflow-hidden">
        <div className="absolute top-0 right-0 -mr-16 -mt-16 w-64 h-64 bg-gradient-to-br from-emerald-500/20 to-teal-500/20 rounded-full blur-3xl pointer-events-none" />
        <div className="relative z-10 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-slate-500 dark:text-slate-400 font-medium text-sm flex items-center gap-2 mb-1">
              <svg className="w-4 h-4 text-emerald-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M6.75 3v2.25M17.25 3v2.25M3 18.75V7.5a2.25 2.25 0 0 1 2.25-2.25h13.5A2.25 2.25 0 0 1 21 7.5v11.25m-18 0A2.25 2.25 0 0 0 5.25 21h13.5A2.25 2.25 0 0 0 21 18.75m-18 0v-7.5A2.25 2.25 0 0 1 5.25 9h13.5A2.25 2.25 0 0 1 21 11.25v7.5" /></svg>
              {today}
            </p>
            <h2 className="text-2xl sm:text-3xl lg:text-4xl font-bold text-slate-800 dark:text-white tracking-tight">
              Assalamu&apos;alaikum, <br className="md:hidden" /><span className="text-transparent bg-clip-text bg-gradient-to-r from-emerald-600 to-teal-500 dark:from-emerald-400 dark:to-teal-300">{user.nama}</span> 👋
            </h2>

            {user.role === 'Murid' && (
              <p className="mt-4 max-w-2xl text-emerald-700/80 dark:text-emerald-300/70 italic text-xs sm:text-sm font-medium border-l-[3px] border-emerald-500/40 pl-4 py-1 leading-relaxed">
                &quot;Menuntut ilmu adalah taqwa. Menyampaikannya adalah ibadah. Mengulang-ulangnya adalah zikir. Mencari-carinya adalah jihad.&quot; <br /><span className="text-[10px] sm:text-xs font-bold mt-1.5 block opacity-80">— Imam Al-Ghazali</span>
              </p>
            )}
          </div>
          <div className="hidden md:flex w-16 h-16 bg-gradient-to-br from-emerald-100 to-teal-50 dark:from-emerald-900/40 dark:to-teal-900/20 rounded-2xl items-center justify-center border border-emerald-200/50 dark:border-emerald-500/20 shadow-inner overflow-hidden relative">
            {user?.foto ? (
              <img src={user.foto} alt={user.nama} className="w-full h-full object-cover" />
            ) : (
              <span className="text-2xl font-bold text-emerald-600 dark:text-emerald-400">
                {user.nama.charAt(0).toUpperCase()}
              </span>
            )}
          </div>
        </div>
      </div>

      <AbsenGPSWidget />

      {/* Offline Banner — hanya tampil untuk Murid saat tidak ada koneksi */}
      {user.role === 'Murid' && (
        <OfflineBanner isOffline={isMuridOffline} cacheAge={null} />
      )}

      {/* Quick Menu Section: mobile & tablet (< lg) shortcuts; Sidebar takes over at lg. */}
      <section className="lg:hidden" aria-label="Akses cepat">
        <div className="flex items-center justify-between mb-3 px-1">
          <h3 className="text-slate-800 dark:text-white text-sm font-semibold flex items-center gap-2">
            <svg className="w-4 h-4 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25a2.25 2.25 0 0 1-2.25-2.25v-2.25Z" />
            </svg>
            Akses Cepat
          </h3>
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Menu pilihan</span>
        </div>
        <div className="grid grid-cols-4 gap-x-2 gap-y-2.5 bg-white dark:bg-slate-900 rounded-2xl p-3 sm:p-4 border border-slate-200/80 dark:border-slate-800/80 shadow-sm">
          {quickMenuItems.map(menu => (
            <Link
              key={menu.href}
              href={menu.href}
              aria-label={menu.label}
              title={menu.label}
              className="min-w-0 flex flex-col items-center justify-start gap-1.5 rounded-xl px-1 py-2 group transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
            >
              <span className={`w-11 h-11 rounded-xl flex shrink-0 items-center justify-center border border-slate-200/60 dark:border-white/5 transition-transform duration-150 group-active:scale-95 ${menu.color}`}>
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d={menu.icon} />
                </svg>
              </span>
              <span className="w-full min-h-[2rem] text-[10px] sm:text-[11px] font-medium text-slate-700 dark:text-slate-300 text-center leading-tight line-clamp-2 break-words">
                {menu.label}
              </span>
            </Link>
          ))}
          <button
            ref={allMenuTriggerRef}
            type="button"
            onClick={() => setIsAllMenuOpen(true)}
            aria-label="Tampilkan semua menu"
            aria-haspopup="dialog"
            aria-expanded={isAllMenuOpen}
            aria-controls={isAllMenuOpen ? ALL_MENU_DIALOG_ID : undefined}
            className="min-w-0 flex flex-col items-center justify-start gap-1.5 rounded-xl px-1 py-2 group transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
          >
            <span className="w-11 h-11 rounded-xl flex shrink-0 items-center justify-center border border-emerald-200/80 dark:border-emerald-500/25 bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300 transition-transform duration-150 group-active:scale-95">
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 0 1 6 3.75h2.25A2.25 2.25 0 0 1 10.5 6v2.25a2.25 2.25 0 0 1-2.25 2.25H6a2.25 2.25 0 0 1-2.25-2.25V6ZM3.75 15.75A2.25 2.25 0 0 1 6 13.5h2.25a2.25 2.25 0 0 1 2.25 2.25V18a2.25 2.25 0 0 1-2.25 2.25H6A2.25 2.25 0 0 1 3.75 18v-2.25ZM13.5 6a2.25 2.25 0 0 1 2.25-2.25H18A2.25 2.25 0 0 1 20.25 6v2.25A2.25 2.25 0 0 1 18 10.5h-2.25a2.25 2.25 0 0 1-2.25-2.25V6ZM13.5 15.75a2.25 2.25 0 0 1 2.25-2.25H18a2.25 2.25 0 0 1 2.25 2.25V18A2.25 2.25 0 0 1 18 20.25h-2.25a2.25 2.25 0 0 1-2.25-2.25v-2.25Z" />
              </svg>
            </span>
            <span className="w-full min-h-[2rem] text-[10px] sm:text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 text-center leading-tight line-clamp-2 break-words">
              Semua Menu
            </span>
          </button>
        </div>
      </section>
      {isAllMenuOpen && typeof document !== 'undefined' && createPortal(
        <div
          className="lg:hidden fixed inset-0 z-[9999] h-dvh w-full bg-slate-950/65 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
          role="presentation"
          onClick={event => {
            if (event.target === event.currentTarget) closeAllMenu({ popHistory: true, restoreFocus: true });
          }}
        >
          <section
            id={ALL_MENU_DIALOG_ID}
            role="dialog"
            aria-modal="true"
            aria-labelledby="all-menu-title"
            className="w-full max-h-[88dvh] sm:max-w-2xl bg-slate-50 dark:bg-slate-950 rounded-t-2xl sm:rounded-2xl border-t sm:border border-slate-200/80 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3.5 border-b border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 shrink-0">
              <div className="min-w-0">
                <h2 id="all-menu-title" className="text-base font-semibold text-slate-900 dark:text-white leading-tight truncate">Semua Menu</h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 truncate">Akses menu untuk {user.role}</p>
              </div>
              <button
                ref={allMenuCloseRef}
                type="button"
                onClick={() => closeAllMenu({ popHistory: true, restoreFocus: true })}
                aria-label="Tutup semua menu"
                className="w-9 h-9 shrink-0 rounded-lg flex items-center justify-center text-slate-500 hover:text-slate-800 hover:bg-slate-100 dark:text-slate-400 dark:hover:text-slate-100 dark:hover:bg-slate-800 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50"
              >
                <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.8} stroke="currentColor" aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="m6 6 12 12M18 6 6 18" />
                </svg>
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-4 sm:p-5 pb-[calc(1rem+env(safe-area-inset-bottom))] sm:pb-5 space-y-5">
              {allMenuGroups.map(group => (
                <section key={group.label} aria-label={group.label}>
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400 mb-2.5 px-1">
                    {group.label}
                  </h3>
                  <div className="grid grid-cols-2 min-[380px]:grid-cols-3 sm:grid-cols-4 gap-2.5">
                    {group.items.map(menu => {
                      const isActive = pathname === menu.href || (menu.href !== '/dashboard' && pathname.startsWith(`${menu.href}/`));
                      const iconColor = getMenuColorFallback(menu.href, menuColorByHref);
                      return (
                        <Link
                          key={menu.href}
                          href={menu.href}
                          aria-current={isActive ? 'page' : undefined}
                          onClick={() => closeAllMenu({ popHistory: false, restoreFocus: false })}
                          aria-label={menu.label}
                          className={`min-w-0 min-h-[96px] flex flex-col items-center justify-center gap-2 rounded-xl border px-2 py-3 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 ${
                            isActive
                              ? 'bg-emerald-50/70 dark:bg-emerald-500/10 border-emerald-300 dark:border-emerald-500/40'
                              : 'bg-white dark:bg-slate-900 border-slate-200/80 dark:border-slate-800 hover:border-emerald-300 dark:hover:border-emerald-500/40'
                          }`}
                        >
                          <span className={`w-10 h-10 rounded-xl flex items-center justify-center border border-slate-200/50 dark:border-white/5 ${iconColor}`}>
                            <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={1.7} stroke="currentColor" aria-hidden="true">
                              <path strokeLinecap="round" strokeLinejoin="round" d={menu.icon} />
                            </svg>
                          </span>
                          <span className={`text-[11px] leading-tight line-clamp-2 break-words ${
                            isActive
                              ? 'font-semibold text-emerald-800 dark:text-emerald-300'
                              : 'font-medium text-slate-700 dark:text-slate-200'
                          }`}>
                            {menu.label}
                          </span>
                        </Link>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>
          </section>
        </div>,
        document.getElementById('root-portal') || document.body
      )}
      {user.role === 'Murid' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 sm:gap-6">
          <div className="md:col-span-1 bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/60 dark:border-white/10 rounded-[2rem] p-6 text-center shadow-[0_8px_30px_rgb(0,0,0,0.04)] relative overflow-hidden group">
            <div className="absolute inset-0 bg-gradient-to-br from-emerald-500/5 via-transparent to-transparent pointer-events-none group-hover:from-emerald-500/10 transition-colors duration-500" />
            <div className="relative z-10 flex flex-col items-center justify-center h-full">
              <div className="w-32 h-32 bg-gradient-to-br from-emerald-400 to-teal-500 rounded-[2rem] rotate-3 group-hover:rotate-6 transition-transform duration-500 flex items-center justify-center text-5xl font-black text-white mb-6 shadow-[0_10px_30px_rgba(16,185,129,0.3)]">
                <div className="-rotate-3 group-hover:-rotate-6 transition-transform duration-500">{muridStats.persentase}%</div>
              </div>
              <h3 className="text-slate-800 dark:text-white font-bold text-xl">Kehadiran</h3>
              <p className="text-slate-500 dark:text-slate-400 text-sm mt-1.5 font-medium">Total {muridStats.hadir + muridStats.izin + muridStats.sakit + muridStats.alpa} hari efektif</p>
            </div>
          </div>

          <div className="md:col-span-2 grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-4">
            {[
              { label: 'Hadir', value: muridStats.hadir, color: 'emerald' },
              { label: 'Izin', value: muridStats.izin, color: 'amber' },
              { label: 'Sakit', value: muridStats.sakit, color: 'rose' },
              { label: 'Alpa', value: muridStats.alpa, color: 'slate' }
            ].map(stat => (
              <div key={stat.label} className={`${statStyles[stat.color]} rounded-[1.5rem] p-5 text-center flex flex-col justify-center items-center relative overflow-hidden group`}>
                <div className="absolute inset-0 bg-white/20 dark:bg-white/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300" />
                <p className="text-4xl font-black tracking-tight relative z-10">{stat.value}</p>
                <p className="opacity-70 text-[10px] font-bold uppercase tracking-widest mt-2 relative z-10">{stat.label}</p>
              </div>
            ))}

            <div className="col-span-2 sm:col-span-4 bg-white/80 dark:bg-slate-900/80 backdrop-blur-2xl border border-white/60 dark:border-white/10 rounded-[1.5rem] p-6 shadow-[0_8px_30px_rgb(0,0,0,0.04)]">
              <h4 className="text-slate-800 dark:text-white text-sm font-bold mb-5 flex items-center gap-2 uppercase tracking-wide">
                <svg className="w-5 h-5 text-emerald-500" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor"><path strokeLinecap="round" strokeLinejoin="round" d="M15 19.128a9.38 9.38 0 0 0 2.625.372 9.337 9.337 0 0 0 4.121-.952 4.125 4.125 0 0 0-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 0 1 8.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0 1 11.964-3.07M12 6.375a3.375 3.375 0 1 1-6.75 0 3.375 3.375 0 0 1 6.75 0Zm8.25 2.25a2.625 2.625 0 1 1-5.25 0 2.625 2.625 0 0 1 5.25 0Z" /></svg>
                Informasi Akademik
              </h4>
              <div className="grid grid-cols-2 gap-y-5 gap-x-4 text-sm bg-slate-50/50 dark:bg-slate-800/30 p-4 rounded-2xl border border-slate-100 dark:border-white/5">
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[10px] uppercase tracking-widest font-bold mb-1">NISN</p>
                  <p className="text-slate-900 dark:text-white font-semibold truncate">{user.id_user}</p>
                </div>
                <div>
                  <p className="text-slate-400 dark:text-slate-500 text-[10px] uppercase tracking-widest font-bold mb-1">Kelas</p>
                  <p className="text-slate-900 dark:text-white font-semibold truncate">{user.rombel}</p>
                </div>
                <div className="col-span-2 pt-4 border-t border-slate-200/60 dark:border-white/10">
                  <p className="text-slate-400 dark:text-slate-500 text-[10px] uppercase tracking-widest font-bold mb-1">Wali Kelas</p>
                  <p className="text-slate-900 dark:text-white font-semibold truncate">{user.wali_kelas || '-'}</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4 lg:gap-6">
          {cards.map((card, idx) => {
            // Memberikan ukuran hero untuk card pertama di mobile
            const isHero = idx === 0;
            return (
              <div key={idx} className={`relative overflow-hidden rounded-[2rem] p-5 sm:p-6 bg-gradient-to-br ${card.gradient} shadow-[0_8px_30px_rgb(0,0,0,0.08)] text-white group ${isHero ? 'col-span-2 lg:col-span-1' : 'col-span-1'}`}>
                <div className="absolute -top-16 -right-16 w-48 h-48 bg-white/20 rounded-full blur-3xl pointer-events-none group-hover:scale-110 transition-transform duration-700" />
                <div className="absolute top-0 right-0 w-28 h-28 bg-white/10 rounded-bl-[100px] pointer-events-none group-hover:bg-white/20 transition-colors duration-500" />

                <div className="relative z-10 flex flex-col h-full justify-between min-h-[120px] sm:min-h-[140px]">
                  <p className="text-white/80 text-[10px] sm:text-xs font-bold uppercase tracking-widest">{card.label}</p>
                  <div className="mt-4 flex flex-col justify-end">
                    <p className="text-3xl sm:text-4xl lg:text-5xl font-black tracking-tight leading-none">{card.value}</p>
                    <p className="text-white/70 text-xs sm:text-sm mt-1.5 font-semibold">{card.sub}</p>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}


      {/* 🚀 Banner Integrasi Aplikasi Guru AI */}
      {user && ['Wali Kelas', 'Guru Mapel', 'Admin'].includes(user.role) && (
        <div className="relative overflow-hidden rounded-[2rem] p-6 sm:p-8 bg-gradient-to-r from-emerald-600 to-teal-500 shadow-[0_8px_30px_rgb(16,185,129,0.3)] text-white group mb-6">
          <div className="absolute top-0 right-0 w-64 h-64 bg-white/10 rounded-full blur-3xl pointer-events-none group-hover:bg-white/20 transition-colors duration-500" />
          <div className="relative z-10 flex flex-col md:flex-row items-center justify-between gap-6">
            <div className="flex items-center gap-5">
              <div className="w-16 h-16 bg-white/20 backdrop-blur-md rounded-2xl flex items-center justify-center shrink-0 border border-white/30">
                <svg className="w-8 h-8 text-white" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M9.813 15.904 9 18.75l-.813-2.846a4.5 4.5 0 0 0-3.09-3.09L2.25 12l2.846-.813a4.5 4.5 0 0 0 3.09-3.09L9 5.25l.813 2.846a4.5 4.5 0 0 0 3.09 3.09l2.846.813-2.846.813a4.5 4.5 0 0 0-3.09 3.09ZM18.259 8.715 18 9.75l-.259-1.035a3.375 3.375 0 0 0-2.455-2.456L14.25 6l1.036-.259a3.375 3.375 0 0 0 2.455-2.456L18 2.25l.259 1.035a3.375 3.375 0 0 0 2.456 2.456L21.75 6l-1.035.259a3.375 3.375 0 0 0-2.456 2.456ZM16.894 20.567 16.5 21.75l-.394-1.183a2.25 2.25 0 0 0-1.423-1.423L13.5 18.75l1.183-.394a2.25 2.25 0 0 0 1.423-1.423l.394-1.183.394 1.183a2.25 2.25 0 0 0 1.423 1.423l1.183.394-1.183.394a2.25 2.25 0 0 0-1.423 1.423Z" />
                </svg>
              </div>
              <div>
                <h3 className="text-xl sm:text-2xl font-black mb-1">Aplikasi Guru AI (EdAdmin Pro)</h3>
                <p className="text-emerald-50 text-sm max-w-lg leading-relaxed">
                  Buat RPP, Modul Ajar, ATP, CP, LKPD Interaktif dan Media Mengajar secara otomatis menggunakan kecerdasan buatan.
                </p>
              </div>
            </div>
            
            <button
              onClick={async () => {
                try {
                  const targetUrl = `https://rpm-gen-smoky.vercel.app`;
                  if (user.role === 'Admin') {
                    // Admin: SSO tidak langsung masuk, arahkan ke halaman login darurat (lokal) APK Gen
                    window.location.href = `${targetUrl}/?admin=true`;
                  } else {
                    // Guru: SSO via Supabase session token
                    const { data } = await supabase.auth.getSession();
                    if (data.session) {
                      const { access_token, refresh_token } = data.session;
                      const url = new URL(`${targetUrl}/sso`);
                      url.hash = `access_token=${access_token}&refresh_token=${refresh_token}`;
                      window.location.href = url.toString();
                    } else {
                      alert('Sesi login tidak ditemukan. Silakan logout dan login ulang ke SIAKAD.');
                    }
                  }
                } catch (err) {
                  console.error('SSO Error:', err);
                  alert('Gagal menghubungkan sesi ke Aplikasi Guru AI.');
                }
              }}
              className="w-full md:w-auto px-6 py-3.5 bg-white text-emerald-600 font-bold rounded-xl shadow-lg hover:shadow-xl hover:-translate-y-0.5 active:translate-y-0 transition-all flex items-center justify-center gap-2"
            >
              Buka Aplikasi AI
              <svg className="w-5 h-5" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
                <path strokeLinecap="round" strokeLinejoin="round" d="M13.5 4.5 21 12m0 0-7.5 7.5M21 12H3" />
              </svg>
            </button>
          </div>
        </div>
      )}
      {user.role === 'Admin' && chartData && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="bg-white/50 dark:bg-white/5 border border-slate-300 dark:border-white/5 rounded-2xl p-6 lg:col-span-2">
            <h3 className="text-slate-900 dark:text-white font-semibold text-sm mb-4">Pengguna Absen Mandiri (7 Hari Sekolah)</h3>
            <p className="text-slate-500 dark:text-slate-400 text-xs -mt-2 mb-3">Tap NFC murid/guru dan GPS guru; hari Minggu serta hari libur tidak dihitung.</p>
            <div className="h-64">
              <Bar
                data={chartData.bar}
                options={{
                  maintainAspectRatio: false,
                  plugins: {
                    legend: { position: 'bottom', labels: { color: '#64748b' } },
                    tooltip: { callbacks: { label: context => `${context.dataset.label}: ${context.parsed.y} pengguna` } },
                  },
                  scales: {
                    y: { beginAtZero: true, ticks: { precision: 0 }, grid: { color: 'rgba(148,163,184,0.15)' } },
                    x: { grid: { display: false } },
                  },
                }}
              />
            </div>
          </div>
          <div className="bg-white/50 dark:bg-white/5 border border-slate-300 dark:border-white/5 rounded-2xl p-6">
            <h3 className="text-slate-900 dark:text-white font-semibold text-sm mb-1">Tap NFC Murid Hari Ini per Rombel</h3>
            <p className="text-slate-500 dark:text-slate-400 text-xs mb-4">{chartData.doughnut.total} murid aktif tercatat tap NFC</p>
            {chartData.doughnut.total > 0 ? (
              <div className="h-48 flex justify-center">
                <Doughnut
                  data={chartData.doughnut}
                  options={{
                    maintainAspectRatio: false,
                    plugins: { legend: { position: 'right', labels: { color: '#64748b', boxWidth: 12, padding: 10 } } },
                    cutout: '65%',
                  }}
                />
              </div>
            ) : (
              <div className="h-48 flex items-center justify-center text-center text-sm text-slate-500 dark:text-slate-400">
                Belum ada tap NFC murid yang tercatat hari ini.
              </div>
            )}
          </div>
        </div>
      )}
      {user.role === 'Admin' && dashboardError && (
        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400">
          Gagal memuat diagram dashboard: {dashboardError.message}
        </p>
      )}

      <div className="rounded-2xl bg-white/50 dark:bg-white/5 border border-slate-300 dark:border-white/5 p-6">
        <div className="flex items-start gap-4">
          <div className="w-10 h-10 bg-emerald-100 dark:bg-emerald-500/10 rounded-xl flex items-center justify-center shrink-0">
            <svg className="w-5 h-5 text-emerald-600 dark:text-emerald-400" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
              <path strokeLinecap="round" strokeLinejoin="round" d="m11.25 11.25.041-.02a.75.75 0 0 1 1.063.852l-.708 2.836a.75.75 0 0 0 1.063.853l.041-.021M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Zm-9-3.75h.008v.008H12V8.25Z" />
            </svg>
          </div>
          <div>
            <h3 className="text-slate-900 dark:text-white font-semibold text-sm">Inovatif+ v2.0 -- Powered by Minova</h3>
            <p className="text-slate-600 dark:text-white/40 text-sm mt-1">
              Platform layanan cerdas terintegrasi khusus untuk warga Madrasah Inovatif.
              Data tersinkronisasi dan aman di cloud.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
