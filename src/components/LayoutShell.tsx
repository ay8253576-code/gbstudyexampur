import {useEffect, useRef, useState} from 'react';
import type {ReactNode} from 'react';
import {
  ChevronLeft,
  GraduationCap,
  HeartHandshake,
  History,
  Layers3,
  Laptop,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Sparkles,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import type {ExampurUser, ThemeMode} from '../types';
import {
  BRAND_ICON,
  BRAND_NAME,
  applyTheme,
  getSavedTheme,
  isSafeHttpUrl,
} from '../lib/storage';

interface LayoutShellProps {
  currentPath: string;
  onNavigate: (path: string) => void;
  onBack: () => void;
  user: ExampurUser | null;
  onOpenLogin: () => void;
  onLogout: () => void;
  onToggleDonation?: (enabled: boolean) => void;
  donationUpdating?: boolean;
  children: ReactNode;
}

export function LayoutShell({
  currentPath,
  onNavigate,
  onBack,
  user,
  onOpenLogin,
  onLogout,
  onToggleDonation,
  donationUpdating = false,
  children,
}: LayoutShellProps) {
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [profileMenuOpen, setProfileMenuOpen] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [isSystemDark, setIsSystemDark] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );
  const themeMenuRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    applyTheme(theme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onSystemChange = () => {
      setIsSystemDark(mq.matches);
      if (getSavedTheme() === 'SYSTEM') {
        applyTheme('SYSTEM');
      }
    };
    mq.addEventListener('change', onSystemChange);
    return () => mq.removeEventListener('change', onSystemChange);
  }, [theme]);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (themeMenuRef.current && !themeMenuRef.current.contains(target)) {
        setThemeMenuOpen(false);
      }
      if (profileMenuRef.current && !profileMenuRef.current.contains(target)) {
        setProfileMenuOpen(false);
      }
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, []);

  const handleSelectTheme = (mode: ThemeMode) => {
    setTheme(mode);
    applyTheme(mode);
    setThemeMenuOpen(false);
  };

  const showBackButton =
    currentPath !== '/' &&
    currentPath !== '/exampur' &&
    currentPath !== '/exampur/' &&
    currentPath !== '/study';

  const navItems = [
    {
      id: 'batches',
      label: 'Batches',
      href: '/exampur',
      active:
        currentPath === '/' ||
        currentPath === '/exampur' ||
        currentPath.startsWith('/exampur/') ||
        currentPath === '/study',
      icon: Sparkles,
    },
    {
      id: 'mybatches',
      label: 'My Batches',
      href: '/mybatches',
      active:
        currentPath === '/mybatches' || currentPath === '/study/mybatches',
      icon: Layers3,
    },
    {
      id: 'history',
      label: 'History',
      href: '/history',
      active: currentPath === '/history' || currentPath === '/study/history',
      icon: History,
    },
  ];

  const resolvedDark = theme === 'DARK' || (theme === 'SYSTEM' && isSystemDark);

  return (
    <div className="flex min-h-screen w-full max-w-full overflow-x-hidden bg-background">
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/50 xl:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
        />
      )}

      <aside
        className={`z-50 w-64 bg-background border-r shadow-md transform transition-transform duration-200 ease-in-out fixed top-0 left-0 h-full xl:fixed xl:top-0 xl:left-0 xl:translate-x-0 xl:h-screen xl:z-40 ${
          isMobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-4 border-b sticky top-0 bg-background z-10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-full dark:bg-foreground overflow-hidden shrink-0">
            <img
              src={BRAND_ICON}
              alt={BRAND_NAME}
              width={40}
              height={40}
              className="w-full h-full object-cover"
              referrerPolicy="no-referrer"
            />
          </div>
          <span className="font-semibold whitespace-nowrap truncate">
            {BRAND_NAME}
          </span>
          <GraduationCap className="w-5 h-5 text-[#5a4bda] shrink-0" />
        </div>

        <nav className="p-2 space-y-2 overflow-y-auto h-[calc(100vh-9.5rem)]">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onNavigate(item.href);
                }}
                className={`w-full flex items-center gap-3 px-4 py-3 rounded-lg cursor-pointer text-sm transition-colors duration-200 whitespace-nowrap ${
                  item.active
                    ? 'bg-foreground/90 text-background'
                    : 'text-foreground hover:bg-foreground/20'
                }`}
              >
                <Icon className="w-5 h-5 flex-shrink-0 text-[#5a4bda]" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t p-3 bg-background">
          {user ? (
            <div className="flex items-center justify-between gap-2 rounded-lg border bg-foreground/[0.03] px-3 py-2">
              <div className="min-w-0 flex-1">
                <p className="truncate text-xs font-semibold text-foreground">
                  {user.name}
                </p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {user.mobile || user.email || 'Exampur Account'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setIsMobileMenuOpen(false);
                  onLogout();
                }}
                title="Logout Exampur"
                className="rounded-md p-1.5 text-red-500 hover:bg-red-500/10 transition"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setIsMobileMenuOpen(false);
                onOpenLogin();
              }}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#7363FC] px-3 py-2.5 text-xs font-semibold text-white hover:bg-[#5a4bda] transition"
            >
              <LogIn className="h-4 w-4" />
              <span>Exampur Login</span>
            </button>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 w-full max-w-full flex-1 flex-col xl:ml-64">
        <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/50 p-2 backdrop-blur divshadow sm:p-4">
          <div className="flex items-center gap-2 rounded-lg bg-background/50 py-2 sm:px-2 md:ml-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground h-10 w-10 xl:hidden"
            >
              <Menu className="h-6 w-6" />
            </button>
            {showBackButton && (
              <button
                type="button"
                onClick={onBack}
                className="flex items-center gap-2 text-sm font-medium hover:opacity-80 transition-opacity whitespace-nowrap px-2 py-1"
              >
                <ChevronLeft className="h-5 w-5" />
                <span>Back</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            {user ? (
              <div ref={profileMenuRef} className="relative">
                <button
                  type="button"
                  onClick={() => setProfileMenuOpen((prev) => !prev)}
                  className="inline-flex items-center gap-2 rounded-lg border bg-background px-2.5 py-1.5 text-xs font-semibold hover:bg-muted transition-colors"
                >
                  {isSafeHttpUrl(user.profile_picture) ? (
                    <img
                      src={user.profile_picture}
                      alt={user.name}
                      className="h-5 w-5 rounded-full object-cover"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <UserIcon className="h-4 w-4 text-[#5a4bda]" />
                  )}
                  <span className="max-w-[110px] truncate">{user.name}</span>
                </button>

                {profileMenuOpen && (
                  <div className="absolute right-0 mt-2 w-60 rounded-md border bg-popover p-2 text-popover-foreground shadow-md z-50">
                    <div className="px-2 py-1.5">
                      <p className="truncate text-sm font-semibold">
                        {user.name}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        {user.mobile || user.email || 'Exampur Official'}
                      </p>
                    </div>
                    <div className="my-1.5 h-px bg-border" />
                    {onToggleDonation && (
                      <div className="my-1 rounded-md border bg-muted/40 px-2.5 py-2">
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <HeartHandshake
                              className={`h-3.5 w-3.5 shrink-0 ${
                                user.donating
                                  ? 'text-emerald-500'
                                  : 'text-muted-foreground'
                              }`}
                            />
                            <span className="truncate text-xs font-medium">
                              Batch Donate
                            </span>
                          </div>
                          <button
                            type="button"
                            role="switch"
                            aria-checked={Boolean(user.donating)}
                            disabled={donationUpdating}
                            onClick={() => onToggleDonation(!user.donating)}
                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors disabled:opacity-50 ${
                              user.donating
                                ? 'bg-emerald-500'
                                : 'bg-muted-foreground/35'
                            }`}
                          >
                            <span
                              className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform ${
                                user.donating ? 'translate-x-4' : 'translate-x-0'
                              }`}
                            />
                          </button>
                        </div>
                        <p className="mt-1 text-[10px] text-muted-foreground">
                          {user.donating
                            ? 'ON — Sharing your Exampur batches'
                            : 'OFF — Batches kept private'}
                        </p>
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onNavigate('/mybatches');
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm hover:bg-accent hover:text-accent-foreground"
                    >
                      <Layers3 className="h-4 w-4" />
                      <span>My Exampur Batches</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileMenuOpen(false);
                        onLogout();
                      }}
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-sm text-red-600 dark:text-red-400 hover:bg-red-500/10"
                    >
                      <LogOut className="h-4 w-4" />
                      <span>Logout</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenLogin}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[#7363FC] px-3 py-2 text-xs font-semibold text-white hover:bg-[#5a4bda] transition-colors"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Exampur Login</span>
              </button>
            )}

            <div ref={themeMenuRef} className="relative">
              <button
                type="button"
                onClick={() => setThemeMenuOpen((prev) => !prev)}
                className="rounded-md p-2 hover:bg-muted transition-colors"
                aria-label="Theme"
                aria-expanded={themeMenuOpen}
              >
                {resolvedDark ? (
                  <Moon className="h-5 w-5" />
                ) : (
                  <Sun className="h-5 w-5" />
                )}
              </button>

              {themeMenuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-md border bg-popover p-1 text-popover-foreground shadow-md z-50">
                  <button
                    type="button"
                    onClick={() => handleSelectTheme('LIGHT')}
                    className={`flex w-full items-center rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                      theme === 'LIGHT' ? 'bg-accent/60 font-medium' : ''
                    }`}
                  >
                    <Sun className="mr-2 h-4 w-4" />
                    <span>Light</span>
                  </button>
                  <div className="my-1 h-px bg-border" />
                  <button
                    type="button"
                    onClick={() => handleSelectTheme('DARK')}
                    className={`flex w-full items-center rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                      theme === 'DARK' ? 'bg-accent/60 font-medium' : ''
                    }`}
                  >
                    <Moon className="mr-2 h-4 w-4" />
                    <span>Dark</span>
                  </button>
                  <div className="my-1 h-px bg-border" />
                  <button
                    type="button"
                    onClick={() => handleSelectTheme('SYSTEM')}
                    className={`flex w-full items-center rounded-sm px-2 py-1.5 text-sm transition-colors hover:bg-accent hover:text-accent-foreground ${
                      theme === 'SYSTEM' ? 'bg-accent/60 font-medium' : ''
                    }`}
                  >
                    <Laptop className="mr-2 h-4 w-4" />
                    <span>System</span>
                  </button>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="min-w-0 w-full max-w-full flex-1 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
