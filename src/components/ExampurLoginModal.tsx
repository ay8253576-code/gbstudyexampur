import {useState} from 'react';
import type {FormEvent} from 'react';
import {
  ArrowLeft,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  Mail,
  Phone,
  ShieldCheck,
  User,
  X,
} from 'lucide-react';
import type {ExampurCourse, ExampurUser} from '../types';
import {BRAND_ICON, BRAND_NAME} from '../lib/storage';

interface ExampurLoginModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (user: ExampurUser, myCourses: ExampurCourse[]) => void;
}

type AuthScreen = 'identifier' | 'password' | 'register' | 'forgot';
type LoginMode = 'mobile' | 'email';

export function ExampurLoginModal({
  open,
  onClose,
  onSuccess,
}: ExampurLoginModalProps) {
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

  if (!open) return null;

  const identifier = mode === 'mobile' ? mobile.trim() : email.trim();

  const resetMessages = () => {
    setError(null);
    setInfo(null);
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
        setInfo('Exampur account found. Enter your password to sign in.');
      } else {
        setScreen('register');
        setOtpSent(false);
        setInfo(
          'New on Exampur? Complete quick OTP registration to create your account.',
        );
      }
    } catch {
      setError('Could not connect to Exampur server. Please try again.');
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
        onClose();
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
      setError('Enter mobile number or email first.');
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
          onClose();
          return;
        }
        setOtpSent(true);
        setInfo(json.message || 'OTP sent to your Exampur mobile/email.');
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
        onClose();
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
          json.message || 'Password updated! Sign in with your new password.',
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
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-md overflow-hidden rounded-2xl border bg-background text-foreground shadow-2xl"
      >
        {/* Top purple Exampur + GB STUDY banner */}
        <div className="relative bg-[#7363FC] px-6 py-5 text-white">
          <button
            type="button"
            onClick={onClose}
            aria-label="Close login dialog"
            className="absolute right-4 top-4 rounded-full bg-white/15 p-1.5 text-white hover:bg-white/25 transition"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-3">
            <img
              src={BRAND_ICON}
              alt={BRAND_NAME}
              className="h-12 w-12 rounded-xl object-cover ring-2 ring-white/40"
            />
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold leading-tight">
                  Exampur Official Login
                </h2>
              </div>
              <p className="text-xs text-white/85">
                Sign in with your real app.exampur.com account
              </p>
            </div>
          </div>
        </div>

        <div className="p-6">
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
              <span>Change {mode === 'mobile' ? 'mobile number' : 'email'}</span>
            </button>
          )}

          {error && (
            <div className="mb-4 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2.5 text-xs text-red-600 dark:text-red-400">
              {error}
            </div>
          )}

          {info && (
            <div className="mb-4 rounded-lg border border-[#7567ee]/30 bg-[#7567ee]/10 px-3 py-2.5 text-xs text-[#5a4bda] dark:border-[#3dc280]/30 dark:bg-[#3dc280]/10 dark:text-[#29ff94]">
              {info}
            </div>
          )}

          {screen === 'identifier' && (
            <form onSubmit={handleCheckIdentifier} className="space-y-4">
              <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted p-1">
                <button
                  type="button"
                  onClick={() => {
                    setMode('mobile');
                    resetMessages();
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition ${
                    mode === 'mobile'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Phone className="h-3.5 w-3.5" />
                  <span>Mobile Number</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMode('email');
                    resetMessages();
                  }}
                  className={`flex items-center justify-center gap-1.5 rounded-md py-2 text-xs font-semibold transition ${
                    mode === 'email'
                      ? 'bg-background text-foreground shadow-sm'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Mail className="h-3.5 w-3.5" />
                  <span>Email ID</span>
                </button>
              </div>

              {mode === 'mobile' ? (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold">
                    Mobile Number
                  </label>
                  <div className="flex items-center overflow-hidden rounded-lg border bg-foreground/[0.04] focus-within:ring-2 focus-within:ring-[#7363fc]">
                    <span className="border-r px-3 py-2.5 text-sm font-semibold text-muted-foreground">
                      +91
                    </span>
                    <input
                      type="tel"
                      inputMode="numeric"
                      maxLength={10}
                      value={mobile}
                      onChange={(e) =>
                        setMobile(e.target.value.replace(/\D/g, '').slice(0, 10))
                      }
                      placeholder="Enter 10-digit Exampur number"
                      className="w-full bg-transparent px-3 py-2.5 text-sm outline-none"
                      autoFocus
                    />
                  </div>
                </div>
              ) : (
                <div>
                  <label className="mb-1.5 block text-xs font-semibold">
                    Email ID
                  </label>
                  <div className="flex items-center overflow-hidden rounded-lg border bg-foreground/[0.04] focus-within:ring-2 focus-within:ring-[#7363fc]">
                    <span className="border-r px-3 py-2.5 text-muted-foreground">
                      <Mail className="h-4 w-4" />
                    </span>
                    <input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="Enter your Exampur email ID"
                      className="w-full bg-transparent px-3 py-2.5 text-sm outline-none"
                      autoFocus
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-600 transition disabled:opacity-60"
              >
                <LogIn className="h-4 w-4" />
                <span>{loading ? 'Checking...' : 'Continue'}</span>
              </button>
            </form>
          )}

          {screen === 'password' && (
            <form onSubmit={handlePasswordLogin} className="space-y-4">
              <div className="rounded-lg border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
                Signing in as{' '}
                <span className="font-semibold text-foreground">
                  {mode === 'mobile' ? `+91 ${mobile}` : email}
                </span>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-semibold">
                  Exampur Password
                </label>
                <div className="flex items-center overflow-hidden rounded-lg border bg-foreground/[0.04] focus-within:ring-2 focus-within:ring-[#7363fc]">
                  <span className="border-r px-3 py-2.5 text-muted-foreground">
                    <KeyRound className="h-4 w-4" />
                  </span>
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter your Exampur password"
                    className="w-full bg-transparent px-3 py-2.5 text-sm outline-none"
                    autoFocus
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    className="px-3 py-2.5 text-muted-foreground hover:text-foreground"
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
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
                  Forgot Password? Reset with OTP
                </button>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-600 transition disabled:opacity-60"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>{loading ? 'Signing in...' : 'Login to Exampur'}</span>
              </button>
            </form>
          )}

          {screen === 'register' && (
            <form onSubmit={handleCompleteRegister} className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-semibold">
                  Full Name
                </label>
                <div className="flex items-center overflow-hidden rounded-lg border bg-foreground/[0.04]">
                  <span className="border-r px-3 py-2.5 text-muted-foreground">
                    <User className="h-4 w-4" />
                  </span>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="Enter your name"
                    className="w-full bg-transparent px-3 py-2.5 text-sm outline-none"
                  />
                </div>
              </div>

              {otpSent && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold">
                      6-Digit OTP
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otp}
                      onChange={(e) =>
                        setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="Enter OTP sent to your number"
                      className="w-full rounded-lg border bg-foreground/[0.04] px-3 py-2.5 text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold">
                      Create Password (min 6 characters)
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Set a password"
                      className="w-full rounded-lg border bg-foreground/[0.04] px-3 py-2.5 text-sm outline-none"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-green-500 px-4 py-2.5 text-sm font-semibold text-white hover:bg-green-600 transition disabled:opacity-60"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : otpSent
                      ? 'Verify & Create Exampur Account'
                      : 'Send Verification OTP'}
                </span>
              </button>
            </form>
          )}

          {screen === 'forgot' && (
            <form onSubmit={handleResetPassword} className="space-y-4">
              {otpSent && (
                <>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold">
                      6-Digit OTP
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      value={otp}
                      onChange={(e) =>
                        setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))
                      }
                      placeholder="Enter OTP"
                      className="w-full rounded-lg border bg-foreground/[0.04] px-3 py-2.5 text-sm outline-none"
                    />
                  </div>
                  <div>
                    <label className="mb-1.5 block text-xs font-semibold">
                      New Password
                    </label>
                    <input
                      type="password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter new password (6+ chars)"
                      className="w-full rounded-lg border bg-foreground/[0.04] px-3 py-2.5 text-sm outline-none"
                    />
                  </div>
                </>
              )}

              <button
                type="submit"
                disabled={loading}
                className="flex w-full items-center justify-center gap-2 rounded-lg bg-[#7363fc] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#5a4bda] transition disabled:opacity-60"
              >
                <span>
                  {loading
                    ? 'Please wait...'
                    : otpSent
                      ? 'Update Password'
                      : 'Send OTP to Reset Password'}
                </span>
              </button>
            </form>
          )}

          <p className="mt-4 text-center text-[11px] text-muted-foreground">
            Connected directly to Exampur&apos;s official authentication service
          </p>
        </div>
      </div>
    </div>
  );
}
