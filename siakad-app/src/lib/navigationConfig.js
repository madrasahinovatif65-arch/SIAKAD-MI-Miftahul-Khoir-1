/**
 * Shared navigation grouping rules.
 *
 * Sidebar items remain role-filtered in Sidebar.js. This module only owns
 * the canonical group order and the role-aware group assignment so the
 * navigation structure can be reused consistently by future menu surfaces.
 */

export const NAV_GROUP_ORDER = [
  'Beranda',
  'Kegiatan Akademik',
  'Monitoring & Laporan',
  'Data Master',
  'Perangkat Pembelajaran',
  'Komunikasi',
  'Pengelolaan Sistem',
  'Layanan Murid',
];

const PATH_GROUPS = {
  Admin: {
    '/dashboard/presensi': 'Kegiatan Akademik',
    '/dashboard/jurnal': 'Kegiatan Akademik',
    '/dashboard/jadwal': 'Kegiatan Akademik',
    '/dashboard/kalender': 'Kegiatan Akademik',
    '/dashboard/rekap': 'Monitoring & Laporan',
    '/dashboard/riwayat-guru': 'Monitoring & Laporan',
    '/dashboard/nilai-rapor': 'Monitoring & Laporan',
    '/dashboard/users': 'Data Master',
    '/dashboard/mapel': 'Data Master',
    '/dashboard/pengaturan': 'Pengelolaan Sistem',
    '/dashboard/backup': 'Pengelolaan Sistem',
  },
  'Kepala Madrasah': {
    '/dashboard/verifikasi': 'Monitoring & Laporan',
    '/dashboard/jurnal': 'Monitoring & Laporan',
    '/dashboard/riwayat-guru': 'Monitoring & Laporan',
    '/dashboard/nilai-rapor': 'Monitoring & Laporan',
    '/dashboard/rekap': 'Monitoring & Laporan',
    '/dashboard/presensi': 'Kegiatan Akademik',
    '/dashboard/jadwal': 'Kegiatan Akademik',
    '/dashboard/kalender': 'Kegiatan Akademik',
  },
  'Wali Kelas': {
    '/dashboard/presensi': 'Kegiatan Akademik',
    '/dashboard/jurnal': 'Kegiatan Akademik',
    '/dashboard/jadwal': 'Kegiatan Akademik',
    '/dashboard/asesmen': 'Kegiatan Akademik',
    '/dashboard/rekap': 'Monitoring & Laporan',
    '/dashboard/riwayat-guru': 'Monitoring & Laporan',
    '/dashboard/nilai-rapor': 'Monitoring & Laporan',
  },
  'Guru Mapel': {
    '/dashboard/jurnal': 'Kegiatan Akademik',
    '/dashboard/asesmen': 'Kegiatan Akademik',
    '/dashboard/jadwal': 'Kegiatan Akademik',
    '/dashboard/rekap': 'Monitoring & Laporan',
    '/dashboard/riwayat-guru': 'Monitoring & Laporan',
    '/dashboard/nilai-rapor': 'Monitoring & Laporan',
  },
};

export function getNavGroup(item, role) {
  const href = item?.href || '';

  if (href === '/dashboard') return 'Beranda';
  if (role === 'Murid') return 'Layanan Murid';
  if (href.includes('/pengumuman')) return 'Komunikasi';
  if (href.includes('/bank-soal')) return 'Perangkat Pembelajaran';

  return PATH_GROUPS[role]?.[href] || 'Kegiatan Akademik';
}
