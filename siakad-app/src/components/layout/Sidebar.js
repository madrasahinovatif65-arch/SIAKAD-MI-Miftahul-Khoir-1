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

const FOCUS_RING =
  'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/50 focus-visible:ring-offset-1 focus-visible:ring-offset-white dark:focus-visible:ring-offset-slate-900';

function NavIcon({ d, active = false, className = 'w-[18px] h-[18px]' }) {
  return (
    <svg
      className={`${className} shrink-0`}
      fill="none"
      viewBox="0 0 24 24"
      strokeWidth={active ? 1.9 : 1.6}
      stroke="currentColor"
      aria-hidden="true"
    >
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

function getInitials(name) {
  if (!name) return 'MI';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return (parts[0] || 'MI').substring(0, 2).toUpperCase();
}

export default function Sidebar() {
  const { user, logout } = useAuth();
  const pathname = usePathname();
  const { isEyeCare, toggleMode } = useTheme();
  const [isCollapsed, setIsCollapsed] = useState(false);
  const [collapsedGroups, setCollapsedGroups] = useState({});
  const [isAccountMenuOpen, setIsAccountMenuOpen] = useState(false);
  const [failedPhotoUrl, setFailedPhotoUrl] = useState(null);
  const accountMenuRef = useRef(null);
  const userRole = user?.role;

  const { data: unreadCount = 0 } = useSWR(
    user ? `notif_unread_${user.id_user}_${userRole}` : null,
    async () => {
      const { count } = await supabase
        .from('notifikasi')
        .select('id', { count: 'exact', head: true })
        .or(`id_user.eq.${user.id_user},and(id_user.is.null,role_target.eq.${userRole}),and(id_user.is.null,role_target.eq.Umum)`)
        .eq('is_read', false);
      return count || 0;
    },
    { refreshInterval: 30000 }
  );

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

  const navItems = NAV_CONFIG[userRole] || EMPTY_NAV_ITEMS;
  const navGroups = useMemo(() => {
    const grouped = new Map();
    navItems.forEach(item => {
      const group = getNavGroup(item, userRole);
      if (!grouped.has(group)) grouped.set(group, []);
      grouped.get(group).push(item);
    });
    return NAV_GROUP_ORDER
      .filter(group => grouped.has(group))
      .map(group => ({ label: group, items: grouped.get(group) }));
  }, [navItems, userRole]);

  if (!user) return null;

  const isNotificationsActive = isRouteActive(pathname, '/dashboard/notifikasi');
  const isProfileActive = isRouteActive(pathname, '/dashboard/profil');

  return (
    <aside
      className={`hidden lg:flex flex-col sticky top-0 h-screen shrink-0 z-50 transition-[width] duration-200 ease-out bg-white dark:bg-slate-900 border-r border-slate-200/80 dark:border-slate-800/80 ${
        isCollapsed ? 'w-[72px]' : 'w-64'
      }`}
    >
      {/* Brand header */}
      <div
        className={`border-b border-slate-200/80 dark:border-slate-800/80 shrink-0 ${
          isCollapsed
            ? 'flex flex-col items-center gap-2 py-3.5 px-2'
            : 'flex items-center justify-between gap-2 px-4 h-16'
        }`}
      >
        <Link
          href="/dashboard"
          className={`flex items-center min-w-0 rounded-lg transition-colors ${FOCUS_RING} ${
            isCollapsed ? 'justify-center' : 'gap-2.5 flex-1'
          }`}
          title={isCollapsed ? 'Inovatif+' : undefined}
        >
          <span className="w-9 h-9 flex items-center justify-center shrink-0 rounded-lg bg-slate-50 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/80">
            <img src="/logo.png" alt="Logo Inovatif+" className="w-6 h-6 object-contain" />
          </span>
          {!isCollapsed && (
            <span className="min-w-0 flex-1">
              <span className="block text-[15px] font-semibold leading-tight tracking-tight text-slate-900 dark:text-white truncate">
                Inovatif+
              </span>
              <span className="block text-[11px] font-medium leading-tight text-slate-500 dark:text-slate-400 truncate mt-0.5">
                Sistem Informasi Akademik
              </span>
            </span>
          )}
        </Link>

        <button
          type="button"
          onClick={() => setIsCollapsed(current => !current)}
          aria-label={isCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
          aria-expanded={!isCollapsed}
          title={isCollapsed ? 'Perluas sidebar' : 'Ciutkan sidebar'}
          className={`w-8 h-8 flex items-center justify-center shrink-0 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 dark:text-slate-500 dark:hover:text-slate-200 dark:hover:bg-slate-800 transition-colors ${FOCUS_RING}`}
        >
          <svg
            className="w-[18px] h-[18px]"
            fill="none"
            viewBox="0 0 24 24"
            strokeWidth={1.6}
            stroke="currentColor"
            aria-hidden="true"
          >
            {isCollapsed ? (
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 0 1 6 3.75h12A2.25 2.25 0 0 1 20.25 6v12A2.25 2.25 0 0 1 18 20.25H6A2.25 2.25 0 0 1 3.75 18V6ZM9 3.75v16.5m3.75-10.5 2.25 2.25-2.25 2.25" />
            ) : (
              <path strokeLinecap="round" strokeLinejoin="round" d="M3.75 6A2.25 2.25 0 0 1 6 3.75h12A2.25 2.25 0 0 1 20.25 6v12A2.25 2.25 0 0 1 18 20.25H6A2.25 2.25 0 0 1 3.75 18V6ZM9 3.75v16.5m6-10.5-2.25 2.25 2.25 2.25" />
            )}
          </svg>
        </button>
      </div>

      {/* Navigation */}
      <nav
        aria-label="Navigasi utama"
        className={`flex-1 min-h-0 overflow-y-auto hide-scrollbar py-3 ${isCollapsed ? 'px-2.5' : 'px-3'}`}
      >
        {navGroups.map(group => {
          const isGroupCollapsed = collapsedGroups[group.label] !== false;
          const groupHasActiveItem = group.items.some(item => isRouteActive(pathname, item.href));
          const groupId = getGroupId(group.label);

          return (
            <section key={group.label} className="mb-2.5 last:mb-0">
              {!isCollapsed ? (
                <button
                  type="button"
                  onClick={() => setCollapsedGroups(current => ({ ...current, [group.label]: isGroupCollapsed ? false : true }))}
                  aria-expanded={!isGroupCollapsed}
                  aria-controls={groupId}
                  className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md text-[11px] font-semibold uppercase tracking-[0.05em] transition-colors ${FOCUS_RING} ${
                    groupHasActiveItem
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <span className="truncate text-left">{group.label}</span>
                  <span className="flex items-center gap-1.5 shrink-0">
                    {groupHasActiveItem && isGroupCollapsed && (
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
                    )}
                    <svg
                      className={`w-3.5 h-3.5 transition-transform duration-150 ${isGroupCollapsed ? '-rotate-90' : 'rotate-0'}`}
                      fill="none"
                      viewBox="0 0 24 24"
                      stroke="currentColor"
                      strokeWidth={2}
                      aria-hidden="true"
                    >
                      <path strokeLinecap="round" strokeLinejoin="round" d="m19.5 8.25-7.5 7.5-7.5-7.5" />
                    </svg>
                  </span>
                </button>
              ) : (
                <div
                  role="separator"
                  aria-label={group.label}
                  title={group.label}
                  className={`mx-auto my-2 h-px w-6 ${
                    groupHasActiveItem ? 'bg-emerald-500/70' : 'bg-slate-200 dark:bg-slate-800'
                  }`}
                />
              )}

              <div id={groupId} hidden={isGroupCollapsed && !isCollapsed} className="mt-0.5 space-y-0.5" aria-label={group.label}>
                {group.items.map(item => {
                  const isActive = isRouteActive(pathname, item.href);
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      title={isCollapsed ? item.label : undefined}
                      aria-label={isCollapsed ? item.label : undefined}
                      aria-current={isActive ? 'page' : undefined}
                      className={`relative w-full flex items-center min-w-0 rounded-lg text-[13px] transition-colors ${FOCUS_RING} ${
                        isCollapsed ? 'justify-center h-10 w-10 mx-auto' : 'gap-2.5 px-2.5 h-9'
                      } ${
                        isActive
                          ? 'bg-emerald-50 text-emerald-800 font-semibold dark:bg-emerald-500/15 dark:text-emerald-300'
                          : 'text-slate-600 font-medium dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      {isActive && !isCollapsed && (
                        <span
                          aria-hidden="true"
                          className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-emerald-600 dark:bg-emerald-400"
                        />
                      )}
                      <NavIcon d={item.icon} active={isActive} />
                      {!isCollapsed && <span className="truncate">{item.label}</span>}
                    </Link>
                  );
                })}
              </div>
            </section>
          );
        })}
      </nav>

      {/* Footer: notifications & account */}
      <div className={`shrink-0 border-t border-slate-200/80 dark:border-slate-800/80 space-y-1 ${isCollapsed ? 'p-2.5' : 'p-3'}`}>
        <Link
          href="/dashboard/notifikasi"
          title={isCollapsed ? 'Notifikasi' : undefined}
          aria-label={isCollapsed ? 'Notifikasi' : undefined}
          aria-current={isNotificationsActive ? 'page' : undefined}
          className={`relative w-full flex items-center rounded-lg text-[13px] transition-colors ${FOCUS_RING} ${
            isCollapsed ? 'justify-center h-10 w-10 mx-auto' : 'justify-between px-2.5 h-9'
          } ${
            isNotificationsActive
              ? 'bg-emerald-50 text-emerald-800 font-semibold dark:bg-emerald-500/15 dark:text-emerald-300'
              : 'text-slate-600 font-medium dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
          }`}
        >
          {isNotificationsActive && !isCollapsed && (
            <span
              aria-hidden="true"
              className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-4 rounded-r-full bg-emerald-600 dark:bg-emerald-400"
            />
          )}
          <span className="flex items-center gap-2.5 min-w-0">
            <NavIcon
              active={isNotificationsActive}
              d="M14.857 17.082a23.848 23.848 0 005.454-1.31A8.967 8.967 0 0118 9.75v-.7V9A6 6 0 006 9v.75a8.967 8.967 0 01-2.312 6.022c1.733.64 3.56 1.085 5.455 1.31m5.714 0a24.255 24.255 0 01-5.714 0m5.714 0a3 3 0 11-5.714 0"
            />
            {!isCollapsed && <span className="truncate">Notifikasi</span>}
          </span>
          {unreadCount > 0 && (
            isCollapsed ? (
              <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-rose-500 rounded-full ring-2 ring-white dark:ring-slate-900" aria-hidden="true" />
            ) : (
              <span className="min-w-[18px] h-[18px] px-1.5 bg-rose-500 text-white text-[10px] font-semibold tabular-nums rounded-full flex items-center justify-center shrink-0">
                {unreadCount > 99 ? '99+' : unreadCount}
              </span>
            )
          )}
        </Link>

        <div ref={accountMenuRef} className="relative">
          {isAccountMenuOpen && (
            <div
              id="sidebar-account-menu"
              role="menu"
              aria-label="Menu akun"
              className={`absolute z-[60] rounded-xl border border-slate-200/90 dark:border-slate-700/80 bg-white dark:bg-slate-900 shadow-lg shadow-slate-900/10 dark:shadow-black/40 p-1.5 ${
                isCollapsed ? 'bottom-0 left-full ml-3 w-56' : 'bottom-full left-0 right-0 mb-2'
              }`}
            >
              {isCollapsed && (
                <div className="px-2.5 py-2 mb-1 border-b border-slate-100 dark:border-slate-800">
                  <p className="text-[13px] font-semibold text-slate-900 dark:text-white truncate">{user.nama}</p>
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 truncate">{user.role}</p>
                </div>
              )}
              <Link
                href="/dashboard/profil"
                role="menuitem"
                aria-current={isProfileActive ? 'page' : undefined}
                onClick={() => setIsAccountMenuOpen(false)}
                className={`flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-[13px] font-medium transition-colors ${FOCUS_RING} ${
                  isProfileActive
                    ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'
                    : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
              >
                <NavIcon active={isProfileActive} d="M15.75 6a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0ZM4.501 20.118a7.5 7.5 0 0 1 14.998 0A17.933 17.933 0 0 1 12 21.75c-2.676 0-5.216-.584-7.499-1.632Z" />
                <span>Profil Saya</span>
              </Link>
              <button
                type="button"
                role="menuitem"
                onClick={toggleMode}
                className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-[13px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors ${FOCUS_RING}`}
              >
                {isEyeCare ? (
                  <NavIcon d="M12 3v2.25m6.364.386-1.591 1.591M21 12h-2.25m-.386 6.364-1.591-1.591M12 18.75V21m-4.773-4.227-1.591 1.591M5.25 12H3m4.227-4.773L5.636 5.636M15.75 12a3.75 3.75 0 1 1-7.5 0 3.75 3.75 0 0 1 7.5 0Z" />
                ) : (
                  <NavIcon d="M21.752 15.002A9.72 9.72 0 0 1 18 15.75c-5.385 0-9.75-4.365-9.75-9.75 0-1.33.266-2.597.748-3.752A9.753 9.753 0 0 0 3 11.25C3 16.635 7.365 21 12.75 21a9.753 9.753 0 0 0 9.002-5.998Z" />
                )}
                <span>{isEyeCare ? 'Mode Terang' : 'Mode Gelap'}</span>
              </button>
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setIsAccountMenuOpen(false);
                  logout();
                }}
                className={`w-full flex items-center gap-2.5 rounded-lg px-2.5 h-9 text-[13px] font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-500/10 transition-colors ${FOCUS_RING}`}
              >
                <NavIcon d="M15.75 9V5.25A2.25 2.25 0 0 0 13.5 3h-6a2.25 2.25 0 0 0-2.25 2.25v13.5A2.25 2.25 0 0 0 7.5 21h6a2.25 2.25 0 0 0 2.25-2.25V15m3 0 3-3m0 0-3-3m3 3H9" />
                <span>Keluar</span>
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => setIsAccountMenuOpen(current => !current)}
            aria-expanded={isAccountMenuOpen}
            aria-controls={isAccountMenuOpen ? 'sidebar-account-menu' : undefined}
            aria-label="Buka menu akun"
            title={isCollapsed ? user.nama || 'Menu akun' : undefined}
            className={`w-full flex items-center min-w-0 rounded-lg text-left transition-colors ${FOCUS_RING} ${
              isCollapsed ? 'justify-center p-1' : 'gap-2.5 px-2 py-1.5'
            } ${
              isAccountMenuOpen
                ? 'bg-slate-100 dark:bg-slate-800'
                : 'hover:bg-slate-100/80 dark:hover:bg-slate-800/70'
            }`}
          >
            <span className="w-8 h-8 shrink-0 overflow-hidden rounded-full border border-slate-200 dark:border-slate-700 bg-emerald-50 dark:bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 flex items-center justify-center text-xs font-semibold">
              {user.foto && failedPhotoUrl !== user.foto ? (
                <img
                  src={user.foto}
                  alt={`Foto profil ${user.nama}`}
                  className="w-full h-full object-cover"
                  onError={() => setFailedPhotoUrl(user.foto)}
                />
              ) : (
                <span aria-hidden="true">{getInitials(user.nama)}</span>
              )}
            </span>
            {!isCollapsed && (
              <>
                <span className="flex-1 min-w-0">
                  <span className="block text-[13px] font-semibold leading-tight text-slate-900 dark:text-white truncate">
                    {user.nama}
                  </span>
                  <span className="block text-[11px] font-medium leading-tight text-slate-500 dark:text-slate-400 truncate mt-0.5">
                    {user.role}
                  </span>
                </span>
                <svg
                  className={`w-4 h-4 shrink-0 text-slate-400 dark:text-slate-500 transition-transform duration-150 ${
                    isAccountMenuOpen ? 'rotate-0' : 'rotate-180'
                  }`}
                  fill="none"
                  viewBox="0 0 24 24"
                  stroke="currentColor"
                  strokeWidth={2}
                  aria-hidden="true"
                >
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
