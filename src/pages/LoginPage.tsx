import {useEffect, useState} from 'react';
import type {FormEvent} from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Laptop,
  Moon,
  Sun,
} from 'lucide-react';
import type {ExampurCourse, ExampurUser, ThemeMode} from '../types';
import {
  BRAND_ICON,
  BRAND_NAME,
  applyTheme,
  getSavedTheme,
} from '../lib/storage';

interface LoginPageProps {
  onSuccess: (user: ExampurUser, myCourses: ExampurCourse[]) => void;
}

type AuthScreen = 'identifier' | 'password' | 'register' | 'forgot';
type LoginMode = 'mobile' | 'email';

export function LoginPage({onSuccess}: LoginPageProps) {
  const [theme, setTheme] = useState<ThemeMode>(() => getSavedTheme());
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [isSystemDark, setIsSystemDark] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : false,
  );

  const [mode, setMode] = useState<LoginMode>('mobile');
  const [screen, setScreen] = useState<AuthScreen>('identifier');
  const [mobile, setMobile] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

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

  const resolvedDark = theme === 'DARK' || (theme === 'SYSTEM' && isSystemDark);
  const identifier = mode === 'mobile' ? mobile.trim() : email.trim();

  const resetMessages = () => {
    setError(null);
    setInfo(null);
  };

  const handleSelectTheme = (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    applyTheme(nextTheme);
    setThemeMenuOpen(false);
  };

  const handleCheckIdentifier = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();

    if (mode === 'mobile' && !/^[6-9]\d{9}$/.test(mobile.trim())) {
      setError('Please enter a valid 10-digit Exampur mobile number.');
      return;
    }
    if (
      mode === 'email' &&
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    ) {
      setError('Please enter a valid Exampur email address.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/exampur-auth/check-user', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify(
          mode === 'mobile' ? {mobile: mobile.trim()} : {email: email.trim()},
        ),
      });
      const json = await res.json();
      if (json?.is_register) {
        setScreen('password');
        setInfo('Exampur account found. Enter your password to continue.');
      } else {
        setScreen('register');
        setOtpSent(false);
        setInfo(
          'No Exampur account found for this number. Register with OTP below.',
        );
      }
    } catch {
      setError('Unable to reach Exampur server. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handlePasswordLogin = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (password.length < 4) {
      setError('Please enter your Exampur password.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/exampur-auth/login', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          ...(mode === 'mobile'
            ? {mobile: mobile.trim()}
            : {email: email.trim()}),
          password,
        }),
      });
      const json = await res.json();
      if (json?.status && json?.user) {
        onSuccess(
          json.user as ExampurUser,
          Array.isArray(json.myCourses) ? json.myCourses : [],
        );
      } else {
        setError(json?.message || 'Incorrect Exampur password.');
      }
    } catch {
      setError('Login failed. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  const handleSendOtp = async (isRegistration: number) => {
    resetMessages();
    if (!identifier) {
      setError('Please enter your mobile number or email first.');
      return;
    }
    if (isRegistration === 1 && !name.trim()) {
      setError('Please enter your full name.');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/exampur-auth/send-otp', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          mobile: identifier,
          name: name.trim(),
          is_registration: isRegistration,
          resend: otpSent ? 1 : 0,
        }),
      });
      const json = await res.json();
      if (json?.status) {
        if (json?.loggedIn && json?.user) {
          onSuccess(
            json.user as ExampurUser,
            Array.isArray(json.myCourses) ? json.myCourses : [],
          );
          return;
        }
        setOtpSent(true);
        setInfo(json.message || 'OTP sent successfully.');
      } else {
        setError(json?.message || 'Unable to send OTP.');
      }
    } catch {
      setError('Failed to send OTP.');
    } finally {
      setLoading(false);
    }
  };

  const handleCompleteRegister = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!otpSent) {
      await handleSendOtp(1);
      return;
    }
    if (otp.trim().length < 4 || password.length < 6) {
      setError('Enter the OTP and a password (min 6 characters).');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/exampur-auth/register', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          name: name.trim(),
          mobile: mode === 'mobile' ? mobile.trim() : '',
          email: mode === 'email' ? email.trim() : '',
          password,
          otp: otp.trim(),
        }),
      });
      const json = await res.json();
      if (json?.status && json?.user) {
        onSuccess(json.user as ExampurUser, []);
      } else {
        setError(json?.message || 'Registration failed.');
      }
    } catch {
      setError('Registration request failed.');
    } finally {
      setLoading(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    resetMessages();
    if (!otpSent) {
      await handleSendOtp(0);
      return;
    }
    if (otp.trim().length < 4 || password.length < 6) {
      setError('Enter the OTP and new password (min 6 characters).');
      return;
    }

    setLoading(true);
    try {
      const res = await fetch('/api/exampur-auth/reset-password', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({
          mobile: identifier,
          password,
          otp: otp.trim(),
        }),
      });
      const json = await res.json();
      if (json?.status) {
        setScreen('password');
        setOtp('');
        setOtpSent(false);
        setPassword('');
        setInfo(
          json.message ||
            'Password updated! Sign in now with your new password.',
        );
      } else {
        setError(json?.message || 'Could not reset password.');
      }
    } catch {
      setError('Password reset failed.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-background text-foreground">
      {/* Top Navbar */}
      <header className="sticky top-0 z-30 flex items-center justify-between border-b bg-background/85 px-4 py-3 backdrop-blur sm:px-6">
        <div className="flex items-center gap-3">
          <img
            src={BRAND_ICON}
            alt={BRAND_NAME}
            className="h-9 w-9 rounded-lg object-cover shadow-sm"
          />
          <span className="text-base font-bold tracking-tight">
            {BRAND_NAME}
          </span>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => setThemeMenuOpen((prev) => !prev)}
            className="flex h-9 w-9 items-center justify-center rounded-lg border bg-background hover:bg-muted transition-colors"
            aria-label="Theme"
          >
            {resolvedDark ? (
              <Moon className="h-4 w-4" />
            ) : (
              <Sun className="h-4 w-4" />
            )}
          </button>

          {themeMenuOpen && (
            <div className="absolute right-0 mt-2 w-48 rounded-md border bg-popover p-1 text-popover-foreground shadow-md z-50">
              <button
                type="button"
                onClick={() => handleSelectTheme('LIGHT')}
                className={`flex w-full items-center rounded-sm px-2.5 py-1.5 text-sm hover:bg-accent ${
                  theme === 'LIGHT' ? 'bg-accent/60 font-medium' : ''
                }`}
              >
                <Sun className="mr-2 h-4 w-4" />
                <span>Light</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTheme('DARK')}
                className={`flex w-full items-center rounded-sm px-2.5 py-1.5 text-sm hover:bg-accent ${
                  theme === 'DARK' ? 'bg-accent/60 font-medium' : ''
                }`}
              >
                <Moon className="mr-2 h-4 w-4" />
                <span>Dark</span>
              </button>
              <button
                type="button"
                onClick={() => handleSelectTheme('SYSTEM')}
                className={`flex w-full items-center rounded-sm px-2.5 py-1.5 text-sm hover:bg-accent ${
                  theme === 'SYSTEM' ? 'bg-accent/60 font-medium' : ''
                }`}
              >
                <Laptop className="mr-2 h-4 w-4" />
                <span>System</span>
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Centered Login Card with soft purple top glow */}
      <main className="relative flex flex-1 items-center justify-center px-4 py-10 bg-[radial-gradient(ellipse_at_top,rgba(115,99,252,0.13),transparent_62%)] dark:bg-[radial-gradient(ellipse_at_top,rgba(115,99,252,0.22),transparent_62%)]">
        <div className="w-full max-w-[440px] rounded-2xl border bg-background p-7 shadow-[0_14px_45px_rgba(15,23,42,0.08)] dark:shadow-[0_14px_45px_rgba(0,0,0,0.45)] sm:p-8">
          <div className="flex flex-col items-center text-center">
            <img
              src={BRAND_ICON}
              alt={BRAND_NAME}
              className="h-14 w-14 rounded-xl object-cover shadow-md"
            />
            <h1 className="mt-5 text-2xl font-bold tracking-tight">
              Welcome to {BRAND_NAME}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              Sign in with your Exampur registered mobile number to unlock
              Batches, Live &amp; Recorded Lectures, Notes PDFs &amp; Tests.
            </p>
          </div>

          <div className="mt-6">
            {screen !== 'identifier' && (
              <button
                type="button"
                onClick={() => {
                  setScreen('identifier');
                  setOtpSent(false);
                  setOtp('');
                  setPassword('');
                  resetMessages();
                }}
                className="mb-4 inline-flex items-center gap-1.5 text-xs font-medium text-[#5a4bda] hover:underline dark:text-[#29ff94]"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                <span>
                  Change {mode === 'mobile' ? 'mobile number' : 'email'}
                </span>
              </button>
            )}

            {error && (
              <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-600 dark:text-red-400">
                {error}
              </div>
            )}

            {info && (
              <div className="mb-4 rounded-lg border border-[#5a4bda]/30 bg-[#5a4bda]/10 px-3 py-2.5 text-xs text-[#5a4bda] dark:border-[#3dc280]/30 dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
                {info}
              </div>
            )}

            {screen === 'identifier' && (
              <form onSubmit={handleCheckIdentifier} className="space-y-4">
                <div>
                  <div className="mb-1.5 flex items-center justify-between">
                    <label className="text-xs font-semibold text-foreground">
                      {mode === 'mobile' ? 'Mobile Number' : 'Email ID'}
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setMode((m) => (m === 'mobile' ? 'email' : 'mobile'));
                        resetMessages();
                      }}
                      className="text-xs font-medium text-[#5a4bda] hover:underline dark:text-[#29ff94]"
                    >
                      {mode === 'mobile'
                        ? 'Use Email instead'
                        : 'Use Mobile instead'}
                    </button>
                  </div>

                  {mode === 'mobile' ? (
                    <div className="flex items-center overflow-hidden rounded-lg border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                      <span className="border-r bg-muted/30 px-3.5 py-3 text-sm font-medium text-foreground">
                        +91
                      </span>
                      <input
                        type="tel"
                        inputMode="numeric"
                        maxLength={10}
                        value={mobile}
                        onChange={(e) =>
                          setMobile(
                            e.target.value.replace(/\D/g, '').slice(0, 10),
                          )
                        }
                        placeholder="Enter 10-digit mobile number"
                        className="w-full bg-transparent px-3.5 py-3 text-sm outline-none"
                        autoFocus
                      />
                    </div>
                  ) : (
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter your Exampur email ID"
                      className="w-full rounded-lg border bg-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-[#5a4bda]"
                      autoFocus
                    />
                  )}
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#5a4bda] py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#4b3dc7] transition disabled:opacity-60"
                >
                  {loading ? 'Please wait...' : 'Continue'}
                </button>
              </form>
            )}

            {screen === 'password' && (
              <form onSubmit={handlePasswordLogin} className="space-y-4">
                <div className="rounded-lg border bg-muted/35 px-3 py-2 text-xs text-muted-foreground">
                  Exampur Account:{' '}
                  <span className="font-semibold text-foreground">
                    {mode === 'mobile' ? `+91 ${mobile}` : email}
                  </span>
                </div>

                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-foreground">
                    Password
                  </label>
                  <div className="flex items-center overflow-hidden rounded-lg border bg-background focus-within:ring-2 focus-within:ring-[#5a4bda]">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your Exampur password"
                      className="w-full bg-transparent px-3.5 py-3 text-sm outline-none"
                      autoFocus
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="px-3 py-3 text-muted-foreground hover:text-foreground"
                      aria-label={
                        showPassword ? 'Hide password' : 'Show password'
                      }
                    >
                      {showPassword ? (
                        <EyeOff className="h-4 w-4" />
                      ) : (
                        <Eye className="h-4 w-4" />
                      )}
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setScreen('forgot');
                      setOtpSent(false);
                      setOtp('');
                      setPassword('');
                      resetMessages();
                    }}
                    className="mt-2 text-xs font-medium text-[#5a4bda] hover:underline dark:text-[#29ff94]"
                  >
                    Forgot Password? Verify via OTP
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#5a4bda] py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#4b3dc7] transition disabled:opacity-60"
                >
                  {loading ? 'Signing in...' : 'Sign In'}
                </button>
              </form>
            )}

            {screen === 'register' && (
              <form onSubmit={handleCompleteRegister} className="space-y-4">
                <div>
                  <label className="mb-1.5 block text-xs font-semibold text-foreground">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full rounded-lg border bg-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-[#5a4bda]"
                  />
                </div>

                {otpSent && (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-foreground">
                        OTP
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otp}
                        onChange={(e) =>
                          setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="Enter 6-digit OTP"
                        className="w-full rounded-lg border bg-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-[#5a4bda]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-foreground">
                        Create Password (min 6 characters)
                      </label>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Set your Exampur password"
                        className="w-full rounded-lg border bg-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-[#5a4bda]"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#5a4bda] py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#4b3dc7] transition disabled:opacity-60"
                >
                  {loading
                    ? 'Please wait...'
                    : otpSent
                      ? 'Verify OTP & Sign In'
                      : 'Send OTP'}
                </button>
              </form>
            )}

            {screen === 'forgot' && (
              <form onSubmit={handleResetPassword} className="space-y-4">
                {otpSent && (
                  <>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-foreground">
                        OTP
                      </label>
                      <input
                        type="text"
                        inputMode="numeric"
                        maxLength={6}
                        value={otp}
                        onChange={(e) =>
                          setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                        }
                        placeholder="Enter 6-digit OTP"
                        className="w-full rounded-lg border bg-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-[#5a4bda]"
                      />
                    </div>
                    <div>
                      <label className="mb-1.5 block text-xs font-semibold text-foreground">
                        New Password (min 6 characters)
                      </label>
                      <input
                        type="password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter new password"
                        className="w-full rounded-lg border bg-background px-3.5 py-3 text-sm outline-none focus:ring-2 focus:ring-[#5a4bda]"
                      />
                    </div>
                  </>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full rounded-lg bg-[#5a4bda] py-3 text-sm font-semibold text-white shadow-sm hover:bg-[#4b3dc7] transition disabled:opacity-60"
                >
                  {loading
                    ? 'Please wait...'
                    : otpSent
                      ? 'Update Password'
                      : 'Send OTP'}
                </button>
              </form>
            )}
          </div>

          <div className="my-6 h-px bg-border" />

          <div className="flex items-center justify-center gap-3 text-xs text-muted-foreground">
            <a
              href="https://t.me/parikshagarh"
              target="_blank"
              rel="noopener noreferrer"
              className="hover:text-foreground transition-colors"
            >
              Join Telegram
            </a>
            <span>•</span>
            <a
              href="mailto:help@exampur.com"
              className="hover:text-foreground transition-colors"
            >
              Contact Support
            </a>
          </div>

          <p className="mt-3 text-center text-[11px] font-semibold tracking-[0.18em] text-muted-foreground uppercase">
            POWERED BY {BRAND_NAME}
          </p>
        </div>
      </main>
    </div>
  );
}
