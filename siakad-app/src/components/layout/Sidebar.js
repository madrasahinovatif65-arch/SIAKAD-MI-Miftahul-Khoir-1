'use client';

import { useAuth } from '@/context/AuthContext';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTheme } from '@/components/EyeCareMode';
import useSWR from 'swr';
import { supabase } from '@/lib/supabase';
import { NAV_CONFIG, NAV_GROUP_ORDER, getNavGroup } from '@/lib/navigationConfig';

const EMPTY_NAV_ITEMS = [];

function NavIcon({ d }) {
  return (
    <svg className="w-5 h-5 shrink-0" fill="none" viewBox="0 0 24 24" strokeWidth={1.5} stroke="currentColor">
      <path strokeLinecap="round" strokeLinejoin="round" d={d} />
    </svg>
  );
}

function isRouteActive(pathname, href) {
  return pathname === href || (href !== '/dashboard' && pathname.startsWith(`${href}/`));
}

function getGroupId(label) {
  return `sidebar-group-${label.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
}

export default function Sidebar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const { isEyeCare, toggleMode } = useTheme();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [profilePhotoFailed, setProfilePhotoFailed] = useState(false);
  const accountMenuRef = useRef(null);

  // eslint-disable-next-line react-hooks/rules-of-hooks
  const { data: unreadCount = 0 } = useSWR(
    user ? `notif_unread_${user.id_user}_${user.role}` : null,
    async () => {
      const { count } = await supabase
        .from('notifikasi')
        .select('id', { count: 'exact', head: true })
        .or(`id_user.eq.${user.id_user},and(id_user.is.null,role_target.eq.${user.role}),and(id_user.is.null,role_target.eq.Umum)`)
        .eq('is_read', false);
      return count || 0;
    },
    { refreshInterval: 30000 }
  );

  useEffect(() => {
    setProfilePhotoFailed(false);
  }, [user?.foto]);

  useEffect(() => {
    if (!isAccountMenuOpen) return;

    const handlePointerDown = event => {
      if (!accountMenuRef.current?.contains(event.target)) setIsAccountMenuOpen(false);
    };
    const handleKeyDown = event => {
      if (event.key === 'Escape') setIsAccountMenuOpen(false);
    };

    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAccountMenuOpen]);

  const navItems = NAV_CONFIG[user?.role] || EMPTY_NAV_ITEMS;
  const navGroups = useMemo(() => {
    const grouped = new Map();
    navItems.forEach(item => {
      const group = getNavGroup(item, user?.role);
      if (!grouped.has(group)) grouped.set(group, []);
      grouped.get(group).push(item);
    });
    return NAV_GROUP_ORDER
      .filter(group => grouped.has(group))
      .map(group => ({ label: group, items: grouped.get(group) }));
  }, [navItems, user?.role]);

  if (!user) return null;

  return (
    <aside className={`hidden lg:flex flex-col sticky top-0 h-screen transition-all duration-300 ${isCollapsed ? 'w-20' : 'w-72'} bg-white bg-gradient-to-b from-white via-emerald-50 to-teal-50 dark:from-slate-900 dark:via-[#0a1f1c] dark:to-slate-950 border-r border-slate-200 dark:border-white/10 shadow-lg relative z-50`}>
      <button
        type="button"
        onClick={() => setIsCollapsed(current => !current)}
        aria-label={isCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
        aria-expanded={!isCollapsed}
        className="absolute -right-3 top-8 bg-white dark:bg-slate-800 border border-slate-200 dark:border-white/10 rounded-full p-1.5 shadow-md text-slate-500 hover:text-emerald-500 dark:text-slate-400 dark:hover:text-emerald-400 z-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500"
      >
        {isCollapsed ? (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="m8.25 4.5 7.5 7.5-7.5 7.5" />
          </svg>
        ) : (
          <svg className="w-4 h-4" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor">
            <path strokeLinecap="round" strokeLinejoin="round" d="M15.75 19.5 8.25 12l7.5-7.5" />
          </svg>
        )}
      </button>

      <div className={`p-6 border-b border-slate-200 dark:border-white/10 flex items-center ${isCollapsed ? 'justify-center px-0' : 'gap-4'} transition-all duration-300`}>
        <div className="w-12 h-12 flex items-center justify-center shrink-0 bg-white dark:bg-slate-800 rounded-2xl shadow-sm border border-slate-100 dark:border-white/5">
          <img src="/logo.png" alt="Logo" className="w-8 h-8 object-contain drop-shadow-[0_0_8px_rgba(52,211,148,0.5)]" />
        </div>
        {!isCollapsed && (
          <div className="flex-1 min-w-0 transition-opacity duration-300">
            <p className="text-slate-900 dark:text-white font-bold truncate text-xl tracking-tight">Inovatif+</p>
            <p className="text-emerald-600 dark:text-emerald-400 font-medium text-[10px] uppercase tracking-[0.16em] mt-0.5">Sistem Informasi Akademik</p>
          </div>
        )}
      </div>
      
      <nav aria-label="Navigasi utama" className={`flex-1 min-h-0 ${isCollapsed ? 'px-2' : 'px-4'} py-6 space-y-1.5 overflow-y-auto hide-scrollbar transition-all`}>
        {navGroups.map(group => {
          const isGroupCollapsed = collapsedGroups[group.label] !== false;
          const groupHasActiveItem = group.items.some(item => isRouteActive(pathname, item.href));
          const groupId = getGroupId(group.label);
          return (
            <section key={group.label} className="mb-3 last:mb-0">
              {!isCollapsed ? (
                <button
                  type="button"
                  onClick={() => setCollapsedGroups(current => ({ ...current, [group.label]: isGroupCollapsed ? false : true }))}
                  aria-expanded={!isGroupCollapsed}
                  aria-controls={groupId}
                  className={`w-full flex items-center justify-between gap-2 px-3 py-2 font-[family-name:var(--font-inter)] text-[10px] font-bold uppercase tracking-[0.14em] transition-colors ${
                    groupHasActiveItem
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-400 dark:text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400'
                  }`}
                >
                  <span className="truncate text-left">{group.label}</span>
                  <span className="flex items-center gap-2 shrink-0">
                    {groupHasActiveItem && <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />}
                    <svg className={`w-3.5 h-3.5 transition-transform duration-200 ${isGroupCollapsed ? '-rotate-90' : 'rotate-0'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                      <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                    </svg>
                  </span>
                </button>
              ) : (
                <div
                  className={`mx-auto mb-2 h-px w-8 ${groupHasActiveItem ? 'bg-emerald-500' : 'bg-slate-200 dark:bg-white/10'}`}
                  title={group.label}
                  aria-label={group.label}
                />
              )}
              <div id={groupId} hidden={isGroupCollapsed && !isCollapsed} className="space-y-1" aria-label={group.label}>
                {group.items.map(item => {
                  const isActive = isRouteActive(pathname, item.href);
                  return (
                    <Link key={item.href} href={item.href}
                      title={isCollapsed ? item.label : ''}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full flex items-center min-w-0 ${isCollapsed ? 'justify-center p-3.5' : 'gap-3 px-4 py-3'} rounded-xl text-sm font-semibold transition-all duration-200 ${
                        isActive ? 'bg-emerald-500 text-white shadow-[0_4px_15px_rgba(16,185,129,0.3)]' : 'text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-white/5'
                      }`}>
                      <NavIcon d={item.icon} />
                      {!isCollapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </nav>
      
      <div className={`p-4 border-t border-slate-200 dark:border-white/10 space-y-2 bg-white/50 dark:bg-slate-900/50 backdrop-blur-md ${isCollapsed ? 'px-2' : ''}`}>
        <Link href="/dashboard/notifikasi"
          title={isCollapsed ? 'Notifikasi' : ''}
          className={`w-full flex items-center ${isCollapsed ? 'justify-center p-3.5 relative' : 'justify-between px-4 py-3.5'} rounded-2xl text-sm font-semibold transition-all duration-200 ${
            pathname === '/dashboard/notifikasi' ? 'bg-emerald-500 text-white shadow-[0_4px_15px_rgba(16,185,129,0.3)]' : 'text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-white/5'
          }`}>
          <div className="flex items-center gap-3">
            <NavIcon d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0" />
            {!isCollapsed && <span>Notifikasi</span>}
          </div>
          {unreadCount > 0 && (
            isCollapsed ? (
              <span className="absolute top-2 right-2 w-2 h-2 bg-rose-500 rounded-full border-2 border-white dark:border-slate-800" />
            ) : (
              <span className="min-w-[20px] h-[20px] px-1 bg-rose-500 text-white text-[11px] font-bold rounded-full flex items-center justify-center">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )
          )}
        </Link>

        <div ref={accountMenuRef} className="relative">
          {isAccountMenuOpen && (
            <div id="sidebar-account-menu" role="menu" aria-label="Menu akun"
              className={`absolute bottom-full mb-2 z-[60] w-64 rounded-2xl border border-slate-200 dark:border-white/10 bg-white dark:bg-slate-900 shadow-xl p-2 ${isCollapsed ? 'left-full ml-3' : 'left-0'}`}>
              <Link href="/dashboard/profil" role="menuitem" onClick={() => setIsAccountMenuOpen(false)}
                className={`flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold transition-colors ${
                  pathname === '/dashboard/profil'
                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-white/5'
                }`}>
                <NavIcon d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
                <span>Profil Saya</span>
              </Link>
              <button type="button" role="menuitem" onClick={toggleMode}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-white/5 transition-colors">
                {isEyeCare ? (
                  <NavIcon d="M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z" />
                ) : (
                  <NavIcon d="M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z" />
                )}
                <span>{isEyeCare ? 'Mode Terang' : 'Mode Gelap'}</span>
              </button>
              <div className="my-1 border-t border-slate-100 dark:border-white/10" />
              <button type="button" role="menuitem" onClick={() => { setIsAccountMenuOpen(false); logout(); }}
                className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-sm font-semibold text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors">
                <NavIcon d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9" />
                <span>Keluar</span>
              </button>
            </div>
          )}
          <button type="button" onClick={() => setIsAccountMenuOpen(current => !current)}
            aria-expanded={isAccountMenuOpen} aria-controls={isAccountMenuOpen ? 'sidebar-account-menu' : undefined}
            aria-label="Buka menu akun" title={isCollapsed ? 'Menu akun' : ''}
            className={`w-full flex items-center min-w-0 rounded-2xl px-3 py-3 text-sm font-semibold transition-all duration-200 text-slate-700 dark:text-slate-200 hover:bg-emerald-50 dark:hover:bg-white/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 ${isCollapsed ? 'justify-center' : 'gap-3'}`}>
            <span className="w-10 h-10 shrink-0 overflow-hidden rounded-full border-2 border-emerald-200 dark:border-emerald-500/40 bg-emerald-100 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-400 flex items-center justify-center shadow-sm">
              {user.foto && !profilePhotoFailed ? (
                <img
                  src={user.foto}
                  alt={`Foto profil ${user.nama}`}
                  className="w-full h-full object-cover"
                  onError={() => setProfilePhotoFailed(true)}
                />
              ) : (
                <NavIcon d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
              )}
            </span>
            {!isCollapsed && (
              <>
                <span className="flex-1 min-w-0 text-left">
                  <span className="block truncate">{user.nama}</span>
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">{user.role}</span>
                </span>
                <svg className={`w-4 h-4 shrink-0 transition-transform ${isAccountMenuOpen ? 'rotate-0' : 'rotate-180'}`} fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                </svg>
              </>
            )}
          </button>
        </div>
      </div>
    </aside>
  );
}
