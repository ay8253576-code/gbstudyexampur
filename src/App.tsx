import {useCallback, useEffect, useState} from 'react';
import {LayoutShell} from './components/LayoutShell';
import {ExampurLoginModal} from './components/ExampurLoginModal';
import {LoginPage} from './pages/LoginPage';
import {BatchesPage} from './pages/BatchesPage';
import {CourseDetailPage} from './pages/CourseDetailPage';
import {PlayerPage} from './pages/PlayerPage';
import {MyBatchesPage} from './pages/MyBatchesPage';
import {HistoryPage} from './pages/HistoryPage';
import {BRAND_ICON, BRAND_NAME, recordWatchHistory} from './lib/storage';
import type {ExampurCourse, ExampurUser} from './types';

function getCurrentLocation(): {pathname: string; search: string} {
  return {
    pathname: window.location.pathname || '/exampur',
    search: window.location.search || '',
  };
}

export default function App() {
  const [loc, setLoc] = useState(getCurrentLocation);
  const [authChecked, setAuthChecked] = useState(false);
  const [user, setUser] = useState<ExampurUser | null>(null);
  const [accountCourses, setAccountCourses] = useState<ExampurCourse[]>([]);
  const [loginOpen, setLoginOpen] = useState(false);
  const [donationUpdating, setDonationUpdating] = useState(false);

  useEffect(() => {
    const onPopState = () => setLoc(getCurrentLocation());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    let active = true;
    fetch('/api/exampur-auth/me')
      .then((r) => r.json())
      .then((json) => {
        if (!active) return;
        if (json?.authenticated && json?.user) {
          setUser(json.user as ExampurUser);
          setAccountCourses(
            Array.isArray(json.myCourses) ? json.myCourses : [],
          );
        } else {
          setUser(null);
          setAccountCourses([]);
        }
      })
      .catch(() => {
        if (active) setUser(null);
      })
      .finally(() => {
        if (active) setAuthChecked(true);
      });
    return () => {
      active = false;
    };
  }, []);

  const navigate = useCallback((to: string) => {
    const targetUrl = new URL(to, window.location.origin);
    const next = targetUrl.pathname + targetUrl.search;
    window.history.pushState(null, '', next);
    setLoc({pathname: targetUrl.pathname, search: targetUrl.search});
    window.scrollTo({top: 0});
  }, []);

  const handleBack = useCallback(() => {
    if (window.history.length > 1) {
      window.history.back();
    } else {
      navigate('/exampur');
    }
  }, [navigate]);

  const handleLogout = useCallback(async () => {
    try {
      await fetch('/api/exampur-auth/logout', {method: 'POST'});
    } catch {
      // Ignore logout network error
    }
    setUser(null);
    setAccountCourses([]);
  }, []);

  const handleToggleDonation = useCallback(
    async (enabled: boolean) => {
      if (!user || donationUpdating) return;
      setDonationUpdating(true);
      try {
        const res = await fetch('/api/exampur/donation-setting', {
          method: 'POST',
          headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({enabled}),
        });
        const json = await res.json();
        if (json?.success) {
          setUser((prev) =>
            prev
              ? {
                  ...prev,
                  donating: Boolean(json.donating),
                  donatedCount: Number(json.donatedCount ?? 0),
                }
              : prev,
          );
          if (Array.isArray(json.myCourses)) {
            setAccountCourses(json.myCourses as ExampurCourse[]);
          }
          window.dispatchEvent(new Event('gbstudy:donations-updated'));
        }
      } catch {
        // Ignore transient network error
      } finally {
        setDonationUpdating(false);
      }
    },
    [user, donationUpdating],
  );

  if (!authChecked) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center bg-background text-foreground gap-4">
        <img
          src={BRAND_ICON}
          alt={BRAND_NAME}
          className="h-14 w-14 rounded-xl object-cover shadow-md animate-pulse"
        />
        <div className="h-5 w-5 animate-spin rounded-full border-2 border-[#5a4bda] border-t-transparent" />
      </div>
    );
  }

  if (!user) {
    return (
      <LoginPage
        onSuccess={(loggedInUser, myCourses) => {
          setUser(loggedInUser);
          setAccountCourses(myCourses);
          if (loc.pathname === '/login') {
            navigate('/exampur');
          }
        }}
      />
    );
  }

  if (loc.pathname === '/player') {
    const params = new URLSearchParams(loc.search);
    const url = params.get('url') || '';
    const title = params.get('title') || 'Lecture Player';
    const drmToken = params.get('drmToken') || '';
    return (
      <PlayerPage
        url={url}
        title={title}
        drmToken={drmToken}
        onBack={handleBack}
      />
    );
  }

  const courseMatch = loc.pathname.match(/^\/exampur\/([^/]+)$/);

  return (
    <>
      <LayoutShell
        currentPath={loc.pathname}
        onNavigate={navigate}
        onBack={handleBack}
        user={user}
        onOpenLogin={() => setLoginOpen(true)}
        onLogout={handleLogout}
        onToggleDonation={handleToggleDonation}
        donationUpdating={donationUpdating}
      >
        {loc.pathname === '/mybatches' || loc.pathname === '/study/mybatches' ? (
          <MyBatchesPage
            onOpenCourse={(id) => navigate(`/exampur/${encodeURIComponent(id)}`)}
            onBrowseAll={() => navigate('/exampur')}
            user={user}
            accountCourses={accountCourses}
            onOpenLogin={() => setLoginOpen(true)}
            onToggleDonation={handleToggleDonation}
            donationUpdating={donationUpdating}
          />
        ) : loc.pathname === '/history' || loc.pathname === '/study/history' ? (
          <HistoryPage
            onPlayEntry={(entry) => {
              recordWatchHistory({
                id: entry.id,
                title: entry.title,
                url: entry.url,
                courseId: entry.courseId,
                courseTitle: entry.courseTitle,
                thumbnail: entry.thumbnail,
              });
              const qs = new URLSearchParams({
                url: entry.url,
                title: entry.title,
              });
              navigate(`/player?${qs.toString()}`);
            }}
          />
        ) : courseMatch ? (
          <CourseDetailPage
            courseId={decodeURIComponent(courseMatch[1])}
            onOpenCourse={(id) => navigate(`/exampur/${encodeURIComponent(id)}`)}
            onOpenPlayer={({url, title, drmToken}) => {
              const qs = new URLSearchParams({url, title});
              if (drmToken) qs.set('drmToken', drmToken);
              navigate(`/player?${qs.toString()}`);
            }}
          />
        ) : (
          <BatchesPage
            onOpenCourse={(id) => navigate(`/exampur/${encodeURIComponent(id)}`)}
          />
        )}
      </LayoutShell>

      <ExampurLoginModal
        open={loginOpen}
        onClose={() => setLoginOpen(false)}
        onSuccess={(loggedInUser, myCourses) => {
          setUser(loggedInUser);
          setAccountCourses(myCourses);
          setLoginOpen(false);
        }}
      />
    </>
  );
}
