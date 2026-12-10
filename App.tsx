import React, { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { isAuthRetryableFetchError } from '@supabase/supabase-js';
import { supabase, storedSessionUserId } from './services/supabase';
import { UserRole, UserProfile, ViharEntry, Organization, UserNotification, UpcomingVihar } from './types';
import { getNotificationTarget } from './services/notificationRouting';
import { dataService } from './services/dataService';
import { brandAccessError } from './services/brandAccess';
import { clearAll as clearRequestCache, setCacheScope } from './services/requestCache';
import { startDataSync, stopDataSync, touchDataSync } from './services/dataSync';
import OpenedAsBanner from './components/OpenedAsBanner';
import Login from './pages/Login';
// The website's landing page: only for a browser visitor (never the installed or Android app), so it loads on demand
const Landing = React.lazy(() => import('@brand/Landing'));
import { PUBLIC_PATHS } from '@brand/publicPaths';
import { BRAND } from '@brand';
import BrandSplash from './components/BrandSplash';
import { initOneSignal, loginToOneSignal, logoutFromOneSignal, onNotificationClick, ONESIGNAL_OWNS_SERVICE_WORKER } from './services/oneSignalService';
import StatusScreen from './components/StatusScreen';
import { ViharYearProvider } from './context/ViharYearContext';

// Lazy load the inner components to reduce initial JS bundle size. The signed-in shell (Layout and the gates around
// it) is lazy too, so the public website pages don't download it; it renders inside the Suspense below.
const Layout = React.lazy(() => import('./components/Layout'));
const OnboardingWalkthrough = React.lazy(() => import('./components/OnboardingWalkthrough'));
const SankalpGate = React.lazy(() => import('./components/SankalpGate'));
const UpdateAppBanner = React.lazy(() => import('./components/UpdateAppBanner'));
const StoreUpdatePrompt = React.lazy(() => import('./components/StoreUpdatePrompt'));
const Dashboard = React.lazy(() => import('./pages/Dashboard'));
const NewEntry = React.lazy(() => import('./pages/NewEntry'));
const AddSevak = React.lazy(() => import('./pages/AddSevak'));
const PublicSevakProfile = React.lazy(() => import('./pages/PublicSevakProfile'));
const ManageRoutes = React.lazy(() => import('./pages/ManageRoutes'));
const ViewEntries = React.lazy(() => import('./pages/ViewEntries'));
const SuperAdminDashboard = React.lazy(() => import('./pages/SuperAdminDashboard'));
const ProfileSection = React.lazy(() => import('./components/ProfileSection'));
const AboutApp = React.lazy(() => import('./pages/AboutApp'));
const Contacts = React.lazy(() => import('./pages/Contacts'));
const AdminContacts = React.lazy(() => import('./pages/AdminContacts'));
const ViewReports = React.lazy(() => import('./pages/ViewReports'));
const SubmitReport = React.lazy(() => import('./pages/SubmitReport'));
const NearbyDerasar = React.lazy(() => import('./pages/NearbyDerasar'));
const Notifications = React.lazy(() => import('./pages/Notifications'));
const Statistics = React.lazy(() => import('./pages/Statistics'));
const PendingApprovals = React.lazy(() => import('./pages/PendingApprovals'));
const DirectoryRouter = React.lazy(() => import('./pages/DirectoryRouter'));
const Channel = React.lazy(() => import('./pages/Channel'));
const ChannelOrganization = React.lazy(() => import('./pages/ChannelOrganization'));
const SosDetail = React.lazy(() => import('./pages/SosDetail'));
const ContactUs = React.lazy(() => import('./pages/ContactUs'));
// The brand's own public website pages (/documentation, /contact, /support-us for vSeva; none for other brands)
const PublicRoutes = React.lazy(() => import('@brand/PublicRoutes'));
const ChildSafetyStandards = React.lazy(() => import('./pages/LegalPages').then(m => ({ default: m.ChildSafetyStandards })));
const PrivacyPolicy = React.lazy(() => import('./pages/LegalPages').then(m => ({ default: m.PrivacyPolicy })));
const UpdatePassword = React.lazy(() => import('./pages/UpdatePassword'));
const DeleteAccount = React.lazy(() => import('./pages/LegalPages').then(m => ({ default: m.DeleteAccount })));

// Shown inside the app shell while a page's code is still downloading (the first visit to that page). The header,
// side bar and bottom bar stay put; before, the whole screen went back to the brand loading screen on every such
// page change.
const PageLoading: React.FC = () => (
  <div className="mx-auto max-w-5xl space-y-4 pb-10" aria-busy="true" aria-label="Loading">
    <div className="h-9 w-48 rounded-xl bg-sunken/80 animate-pulse" />
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      {[0, 1, 2, 3].map(i => <div key={i} className="h-[92px] rounded-tile bg-sunken/70 animate-pulse" />)}
    </div>
    <div className="h-[160px] rounded-card bg-sunken/60 animate-pulse" />
    <div className="h-[220px] rounded-card bg-sunken/50 animate-pulse" />
  </div>
);

// After sign-in, quietly download the code of the pages people open from the menu, so changing pages later
// shows the page straight away instead of waiting (or a loading screen).
const prefetchAppPages = () => {
  const pages = [
    () => import('./pages/Dashboard'), () => import('./pages/NewEntry'), () => import('./pages/ViewEntries'),
    () => import('./pages/Statistics'), () => import('./pages/AddSevak'), () => import('./pages/ManageRoutes'),
    () => import('./pages/PendingApprovals'), () => import('./pages/Notifications'), () => import('./components/ProfileSection'),
    () => import('./pages/Contacts'), () => import('./pages/AdminContacts'), () => import('./pages/Channel'),
    () => import('./pages/ViewReports'), () => import('./pages/SubmitReport'), () => import('./pages/AboutApp'),
  ];
  let i = 0;
  const next = () => {
    if (i >= pages.length) return;
    pages[i++]().catch(() => {}).finally(() => idle(next));
  };
  const idle = (fn: () => void) => ((window as any).requestIdleCallback ? (window as any).requestIdleCallback(fn, { timeout: 2000 }) : window.setTimeout(fn, 300));
  idle(next);
};


// Suppress XAxis/YAxis defaultProps warning from Recharts in React 18+
// This is a known issue with the library and safe to ignore until they release a fix.
const originalConsoleError = console.error;
console.error = (...args) => {
  if (typeof args[0] === 'string' && args[0].includes('Support for defaultProps will be removed from function components')) {
    return;
  }
  originalConsoleError(...args);
};

const App: React.FC = () => {
  // Check PWA standalone mode. The Capacitor Android WebView never matches
  // `display-mode: standalone` (it isn't a browser-installed PWA), so treat
  // native the same way — an installed app has no reason to show the
  // marketing landing page, that's a website-only concern.
  const isNativeApp = (() => {
    const capacitor = (globalThis as any).Capacitor;
    return !!capacitor && typeof capacitor.isNativePlatform === 'function' && capacitor.isNativePlatform();
  })();
  // iOS Home-Screen apps report `navigator.standalone`; other browsers use the display-mode query.
  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || (window.navigator as any).standalone === true || isNativeApp;

  const [user, setUser] = useState<UserProfile | null>(null);
  // A Super Admin login with no Captain profile (only ever set on /super-admin; access is decided by the server)
  const [adminAccount, setAdminAccount] = useState<{ id: string; email: string } | null>(null);
  const [orgDetails, setOrgDetails] = useState<Organization | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionError, setSessionError] = useState<'offline' | 'error' | null>(null);
  const [currentPage, setCurrentPage] = useState<string>('dashboard');
  // read by the update reload in index.tsx, so the app reopens on the same page
  useEffect(() => { (window as any).__appCurrentPage = currentPage; }, [currentPage]);
  const [editingEntry, setEditingEntry] = useState<ViharEntry | null>(null);
  // an announced (Upcoming) Vihar that has happened, being turned into a Vihar Entry
  const [convertingVihar, setConvertingVihar] = useState<UpcomingVihar | null>(null);
  const [channelOrgId, setChannelOrgId] = useState<string | null>(null);
  const [sosId, setSosId] = useState<string | null>(null);
  const [showOnboarding, setShowOnboarding] = useState(false);
  // Captured once from a shared WhatsApp Vihar link (?vihar=<id>) — routes
  // straight to that Vihar's card on Notifications once logged in.
  const [pendingViharId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('vihar'));
  // Show landing page only if NOT in standalone mode (PWA) and not on /login
  const isLoginRoute = window.location.pathname === '/login';
  const [showLanding, setShowLanding] = useState(!isStandalone && !isLoginRoute && !pendingViharId);
  // No saved sign-in on this device (supabase-js keeps it under "sb-<project>-auth-token"): the landing page can
  // show straight away instead of waiting for the session check, which can only come back empty.
  const [hasStoredSession] = useState(() => {
    try { return Object.keys(localStorage).some(k => k.startsWith('sb-') && k.endsWith('-auth-token')); } catch { return true; }
  });

  // Check if onboarding should be shown for a given role
  const shouldShowOnboarding = (role: UserRole): boolean => {
    const key = `vseva_onboarding_done_${role}`;
    return !localStorage.getItem(key);
  };

  const markOnboardingDone = (role: UserRole) => {
    localStorage.setItem(`vseva_onboarding_done_${role}`, '1');
    setShowOnboarding(false);
  };

  useEffect(() => {
    initOneSignal();
  }, []);

  useEffect(() => {
    if (pendingViharId) {
      // Clean the URL so a refresh or back-navigation doesn't keep re-triggering this.
      window.history.replaceState({}, '', window.location.pathname);
    }
  }, [pendingViharId]);

  const handleEditEntry = (entry: ViharEntry) => {
    setConvertingVihar(null);
    setEditingEntry(entry);
    setCurrentPage('new-entry');
  };

  const handleConvertVihar = (v: UpcomingVihar) => {
    setEditingEntry(null);
    setConvertingVihar(v);
    setCurrentPage('new-entry');
  };

  // Wrap setCurrentPage so navigating away from new-entry always clears the editing state
  const handleSetCurrentPage = (page: string) => {
    if (page !== 'new-entry') {
      setEditingEntry(null);
      setConvertingVihar(null);
    }
    if (page !== 'channel') {
      setChannelOrgId(null);
    }
    if (page !== 'sos-detail') {
      setSosId(null);
    }
    touchDataSync(); // a cheap "did anything change?" check, so the page opens on current data
    setCurrentPage(page);
  };

  // In-memory back-stack for the Android hardware/gesture back button. The
  // app's main navigation (currentPage above) never touches browser history —
  // only DirectoryRouter's own pushState/popstate does, scoped to /directory/*
  // — so this is a separate, additive mechanism rather than a rewrite of it.
  // The on-device "last time's data" cache belongs to exactly one signed-in user. A layout effect, so it is
  // set before any screen's own loading effect runs.
  useLayoutEffect(() => { setCacheScope(user?.id ?? null); }, [user?.id]);
  // Data saved on the device is reused until the server says it changed (services/dataSync.ts)
  useLayoutEffect(() => {
    if (user?.id && user.organization_id) startDataSync(user.id, user.organization_id);
    else stopDataSync();
  }, [user?.id, user?.organization_id]);

  // Back button: from any page, one Back goes to the home page; Back on the home page closes the app (Android)
  // or leaves the site (web). There is deliberately no page-by-page history: replaying every visited page made
  // Back loop through the same pages over and over, even past the home page.
  const homePageRef = useRef('dashboard');
  useEffect(() => { homePageRef.current = user?.role === UserRole.SEVAK ? 'analytics' : 'dashboard'; }, [user?.role]);
  // Once signed in, fetch the other pages' code in the background (see prefetchAppPages)
  const signedInUserId = user?.id;
  useEffect(() => { if (signedInUserId) prefetchAppPages(); }, [signedInUserId]);
  const currentPageRef = useRef(currentPage);
  useEffect(() => { currentPageRef.current = currentPage; }, [currentPage]);

  const goHomeFromBack = () => {
    setEditingEntry(null);
    setConvertingVihar(null);
    setChannelOrgId(null);
    setSosId(null);
    setCurrentPage(homePageRef.current);
  };
  const closeOpenModal = () => {
    // every pop-up shares Modal, which renders .app-modal-backdrop while open and closes on Escape
    if (!document.querySelector('.app-modal-backdrop')) return false;
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return true;
  };

  // Android hardware / gesture Back
  useEffect(() => {
    if (!isNativeApp) return;
    let listenerHandle: { remove: () => void } | undefined;
    let cancelled = false;
    import('@capacitor/app').then(({ App: CapacitorApp }) => {
      if (cancelled) return;
      CapacitorApp.addListener('backButton', () => {
        // /directory/* has its own pushState router (DirectoryRouter.tsx)
        if (window.location.pathname.startsWith('/directory')) { window.history.back(); return; }
        // an open pop-up closes first
        if (closeOpenModal()) return;
        // any other page: straight to home
        if (currentPageRef.current !== homePageRef.current && userRef.current) { goHomeFromBack(); return; }
        // standalone pages opened by a full page load (Find Derasar, Privacy, ...) step back to where they came from
        if (window.location.pathname !== '/' && window.history.length > 1) { window.history.back(); return; }
        CapacitorApp.exitApp();
      }).then(handle => { listenerHandle = handle; });
    });
    return () => { cancelled = true; listenerHandle?.remove(); };
  }, []);

  // Web / installed web app: the browser's Back. Away from home the app keeps exactly one extra history entry, so
  // Back lands on home; on home there is none, so the next Back leaves the site.
  const backGuardRef = useRef(false);
  useEffect(() => {
    if (isNativeApp || !user || window.location.pathname.startsWith('/directory')) return;
    const atHome = currentPage === homePageRef.current;
    if (!atHome && !backGuardRef.current) {
      window.history.pushState({ vsevaBack: true }, '');
      backGuardRef.current = true;
    } else if (atHome && backGuardRef.current && window.history.state?.vsevaBack) {
      // came home from the menu: drop the extra entry so one Back leaves the site
      backGuardRef.current = false;
      window.history.back();
    }
  }, [currentPage, user]);
  useEffect(() => {
    if (isNativeApp) return;
    const onPop = () => {
      if (window.location.pathname.startsWith('/directory')) return;
      if (!backGuardRef.current) return; // our own clean-up step, or leaving the site
      backGuardRef.current = false;
      if (closeOpenModal()) {
        // Back closed a pop-up: stay on this page and keep the step that leads home
        window.history.pushState({ vsevaBack: true }, '');
        backGuardRef.current = true;
        return;
      }
      goHomeFromBack();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Tapping a native push notification should land on the relevant page
  // in-app, not just open to whatever's already on screen. Stores the raw
  // click data (not a resolved page — resolving needs the user's role,
  // which isn't known yet on a cold start) for checkSession's post-login
  // logic below to consume once; the listener itself also covers the app
  // already being open in the foreground.
  const pendingNotificationDataRef = useRef<any>(null);
  const userRef = useRef(user);
  useEffect(() => { userRef.current = user; }, [user]);

  // Pure by design (role passed in, not read off a ref) — the caller right
  // after setUser(profile) in checkSession below needs the just-fetched
  // profile's role, which userRef won't reflect until the next render.
  // The rules live in services/notificationRouting.ts, shared with the Notifications page and the bell, so a
  // lock-screen push, a card and a bell item all land on the same screen. (channelOrgId / sosId are set
  // alongside this at the call sites below.)
  const resolveNotificationTargetPage = (data: any, role: UserRole | undefined): string =>
    getNotificationTarget(data, role)?.page ?? 'notifications';

  // Tapping a card in the in-app Notifications page / bell: go to the screen it is about.
  const openNotification = (n: UserNotification) => {
    const target = getNotificationTarget(n, userRef.current?.role);
    if (!target) return;
    if (target.channelOrgId) setChannelOrgId(target.channelOrgId);
    if (target.sosId) setSosId(target.sosId);
    handleSetCurrentPage(target.page);
  };

  useEffect(() => {
    onNotificationClick((data) => {
      if (data?.payload?.kind === 'channel_post' && data?.payload?.organization_id) {
        setChannelOrgId(data.payload.organization_id);
      }
      if (data?.payload?.kind === 'sos' && data?.payload?.sos_id) {
        setSosId(data.payload.sos_id);
      }
      if (userRef.current) {
        handleSetCurrentPage(resolveNotificationTargetPage(data, userRef.current.role));
      } else {
        pendingNotificationDataRef.current = data;
      }
    });
  }, []);

  // Check for public routes
  const path = window.location.pathname;
  
  if (path.startsWith('/verify/')) {
    return (
      <React.Suspense fallback={<BrandSplash />}>
        <PublicSevakProfile />
      </React.Suspense>
    );
  }
  
  const seoDerasarRoutes = [
    '/nearby-derasar',
    '/jain-temple-navi-mumbai',
    '/jain-temple-mumbai',
    '/jain-temple-gujarat',
    '/derasar-near-me',
    '/jain-temple-india'
  ];
  
  const normalizedPath = (path.endsWith('/') && path.length > 1 ? path.slice(0, -1) : path).toLowerCase();
  
  if (seoDerasarRoutes.includes(normalizedPath)) {
    return (
      <React.Suspense fallback={<BrandSplash />}>
        <NearbyDerasar />
      </React.Suspense>
    );
  }

  // Fully public — no login, no PIN gate, reachable by anyone including a
  // crawler or a WhatsApp-shared link. Checked before the auth gate below.
  if (normalizedPath === '/directory' || normalizedPath.startsWith('/directory/')) {
    return (
      <React.Suspense fallback={<BrandSplash />}>
        <DirectoryRouter />
      </React.Suspense>
    );
  }

  // Public child-safety standards page (Google Play requires a published URL)
  if (normalizedPath === '/child-safety') {
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-[#FDFBF7]" />}>
        <ChildSafetyStandards />
      </React.Suspense>
    );
  }

  // The brand's public website pages (vSeva: /documentation, /contact, /support-us), prerendered at build time
  if (PUBLIC_PATHS.includes(normalizedPath)) {
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-[#F2EEE7]" />}>
        <PublicRoutes path={normalizedPath} />
      </React.Suspense>
    );
  }

  // Public contact page (linked from the login screen)
  if (normalizedPath === '/contact') {
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-[#FDFBF7]" />}>
        <ContactUs />
      </React.Suspense>
    );
  }

  // Public legal pages (Google Play requires a reachable privacy-policy URL
  // and a web account-deletion URL) — no login, checked before the auth gate.
  if (normalizedPath === '/privacy' || normalizedPath === '/delete-account') {
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-[#FDFBF7]" />}>
        {normalizedPath === '/privacy' ? <PrivacyPolicy /> : <DeleteAccount />}
      </React.Suspense>
    );
  }

  // Landing page of the Captain "reset password" email — works from the temporary session in the link.
  if (normalizedPath === '/update-password') {
    return (
      <React.Suspense fallback={<div className="min-h-screen bg-saffron-50" />}>
        <UpdatePassword />
      </React.Suspense>
    );
  }

  // /super-admin (dashboard). The old per-group pages (/super-admin/org/<id>) were removed; their links land on the
  // dashboard. normalizedPath: also /super-admin/ (trailing slash) and any capitals.
  const isSuperAdmin = normalizedPath === '/super-admin' || normalizedPath.startsWith('/super-admin/');
  if (isSuperAdmin && normalizedPath !== '/super-admin') window.history.replaceState(null, '', '/super-admin');

  const checkSession = async () => {
      setLoading(true);
      setSessionError(null);
      try {
        // Safety net: session restore should resolve or reject in a few
        // seconds. If it ever hangs indefinitely for any reason, don't leave
        // the user stuck on the loading screen forever — surface the
        // existing offline/error retry screen instead, same as any other
        // failure caught below.
        const sessionTimeout = new Promise<never>((_, reject) => {
          setTimeout(() => reject(new Error('Session restore timed out')), 15000);
        });
        const { data: { session }, error: sessionErr } = await Promise.race([supabase.auth.getSession(), sessionTimeout]);
        // Offline with an expired access token: no session comes back, but the saved one is kept. Open on it.
        const userId = session?.user?.id ?? (sessionErr && isAuthRetryableFetchError(sessionErr) ? storedSessionUserId() : null);
        if (userId) {
          setCacheScope(userId); // so the profile and data kept on this device can be read before `user` is set
          let profile = await dataService.getProfile(userId);
          if (!profile && isSuperAdmin && session?.user) setAdminAccount({ id: session.user.id, email: session.user.email || '' });
          // Offline on a device that has never kept this profile: show the offline screen, not the login page
          if (!profile && !navigator.onLine) throw new Error('Offline and no saved profile');
          if (profile) {
            // A session from another platform (e.g. a vSeva account opened on the SSG site) is not admitted.
            const blocked = await brandAccessError(profile.organization_id);
            if (blocked && isSuperAdmin && session?.user) {
              // e.g. the platform owner's SSG Captain login opening vSeva's /super-admin: keep the session, but only
              // as a Super Admin (no Captain app). The dashboard asks the server, which refuses anyone else.
              setAdminAccount({ id: session.user.id, email: session.user.email || '' });
              profile = null;
            } else if (blocked) {
              try { sessionStorage.setItem('brandBlock', blocked); } catch { /* optional */ }
              await supabase.auth.signOut();
              clearRequestCache();
              profile = null;
            }
          }
          if (profile) {
            startDataSync(profile.id, profile.organization_id); // before any screen reads its data
            setUser(profile);
            // Fetched separately (not on the login-critical path) — see
            // dataService.getAvatarUrl for why.
            dataService.getAvatarUrl(profile.id).then(url => {
              if (url) setUser(prev => (prev ? { ...prev, avatar_url: url } : prev));
            });
            const org = await dataService.getOrganization(profile.organization_id);
            if (org) setOrgDetails(org);
            // Link to OneSignal
            loginToOneSignal(profile.username);
            // Redirect based on role if at root — unless a shared Vihar link,
            // or a tapped native notification (cold start), brought them here
            if (pendingNotificationDataRef.current) {
              const pendingData = pendingNotificationDataRef.current;
              if (pendingData?.payload?.kind === 'channel_post' && pendingData?.payload?.organization_id) {
                setChannelOrgId(pendingData.payload.organization_id);
              }
              if (pendingData?.payload?.kind === 'sos' && pendingData?.payload?.sos_id) {
                setSosId(pendingData.payload.sos_id);
              }
              setCurrentPage(resolveNotificationTargetPage(pendingData, profile.role));
              pendingNotificationDataRef.current = null;
            } else {
              // back from an app-update reload: reopen the page they were on
              let resumePage: string | null = null;
              try { resumePage = sessionStorage.getItem('resume_page'); sessionStorage.removeItem('resume_page'); } catch { /* optional */ }
              setCurrentPage(pendingViharId ? 'notifications' : (resumePage || (profile.role === UserRole.SEVAK ? 'analytics' : 'dashboard')));
            }
            // Show onboarding walkthrough on first-ever session resume too
            if (shouldShowOnboarding(profile.role)) setShowOnboarding(true);
            // Track app open time (fire-and-forget)
            supabase
              .from('profiles')
              .update({ last_login_at: new Date().toISOString() })
              .eq('id', userId)
              .then(({ error }) => {
                if (error) console.warn('Could not update last_login_at:', error.message);
              });
          }
        }
      } catch (e) {
        // A network hiccup here used to force a sign-out, silently logging out
        // anyone who opened the app with a flaky connection. Now it's shown as
        // a recoverable "offline"/"error" screen with Retry instead — the
        // session itself is left untouched.
        console.error("Session restore failed", e);
        setSessionError(navigator.onLine ? 'error' : 'offline');
      } finally {
        setLoading(false);
      }
  };

  useEffect(() => {
    checkSession();
  }, []);

  // The group's details are read once at start-up. If that read failed (no network yet, or the login was still
  // being refreshed), try again a few times, and whenever the phone comes back online, so the group name shows.
  useEffect(() => {
    if (!user?.organization_id || orgDetails) return;
    let alive = true;
    const retry = () => {
      dataService.getOrganization(user.organization_id).then(org => { if (alive && org) setOrgDetails(org); });
    };
    const timers = [3000, 10000, 30000].map(ms => window.setTimeout(retry, ms));
    window.addEventListener('online', retry);
    return () => { alive = false; timers.forEach(t => window.clearTimeout(t)); window.removeEventListener('online', retry); };
  }, [user?.organization_id, orgDetails]);

  const handleLoginSuccess = async (profile: UserProfile) => {
    startDataSync(profile.id, profile.organization_id);
    setUser(profile);
    dataService.getAvatarUrl(profile.id).then(url => {
      if (url) setUser(prev => (prev ? { ...prev, avatar_url: url } : prev));
    });
    setShowLanding(false);
    loginToOneSignal(profile.username);
    setCurrentPage(pendingViharId ? 'notifications' : (profile.role === UserRole.SEVAK ? 'analytics' : 'dashboard'));
    // Show onboarding walkthrough on first login
    if (shouldShowOnboarding(profile.role)) setShowOnboarding(true);
    // Also fetch org details so they appear correctly in profile page & dashboard
    try {
      const org = await dataService.getOrganization(profile.organization_id);
      if (org) setOrgDetails(org);
    } catch (e) {
      console.warn('Could not fetch org details:', e);
    }
  };

  const handleLogout = async () => {
    await supabase.auth.signOut();
    logoutFromOneSignal();
    stopDataSync();
    clearRequestCache(); // never let the next person to use this device/browser see a leftover cached response
    setUser(null);
    setOrgDetails(null);
    sessionStorage.removeItem('hasSeenCompletenessPrompt');
    // Sign-out should return to the login screen, not the marketing landing page.
    setShowLanding(false);
  };

  // While the session restores (e.g. right after login): the brand logo, gently breathing.
  // A visitor with no saved sign-in skips this and sees the landing page at once.
  if (loading && !(showLanding && !hasStoredSession)) return <BrandSplash />;

  // Couldn't even restore the session — show a full-screen retry instead of
  // silently dropping to the login page (which used to happen on any network hiccup).
  if (sessionError) return (
    <div style={{ position: 'fixed', inset: 0, background: '#F9FAFB', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16, zIndex: 9999 }}>
      <div style={{ width: '100%', maxWidth: 380 }}>
        <StatusScreen variant={sessionError} onRetry={checkSession} />
      </div>
    </div>
  );

  // Route: Super Admin (Protected)
  if (isSuperAdmin) {
    if (!user && !adminAccount && !loading) return <Login onLoginSuccess={handleLoginSuccess} onAdminLogin={setAdminAccount} />;
    if (user && user.role !== UserRole.ORG_ADMIN) {
      // Not an admin? Send them to their default dashboard
      setCurrentPage(user.role === UserRole.SEVAK ? 'analytics' : 'dashboard');
      window.location.href = '/'; 
      return null;
    }
    return (
      <React.Suspense fallback={<BrandSplash />}>
        <SuperAdminDashboard currentUser={user ?? (adminAccount && { id: adminAccount.id, full_name: adminAccount.email })} />
      </React.Suspense>
    );
  }

  if (!user) {
    if (showLanding) {
      return (
        <React.Suspense fallback={<div className="min-h-screen bg-[#F2EEE7]" />}>
          <Landing onGetStarted={() => { window.location.href = '/login'; }} />
        </React.Suspense>
      );
    }
    return <Login onLoginSuccess={handleLoginSuccess} />;
  }

  const getInitials = (name: string) => {
    if (!name) return 'VS';
    const parts = name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
    }
    return name.substring(0, 2).toUpperCase();
  };

  return (
    <React.Suspense fallback={<BrandSplash />}>
      {showOnboarding && user && (
        <OnboardingWalkthrough
          role={user.role}
          name={user.full_name}
          username={user.username}
          onDone={() => markOnboardingDone(user.role)}
        />
      )}
      {user && !showOnboarding && <SankalpGate key={user.id} user={user} />}
      <OpenedAsBanner />
      <ViharYearProvider>
      <Layout
        role={user.role}
        userInitials={getInitials(user.full_name)}
        userName={user.full_name}
        avatarUrl={user.avatar_url}
        userId={user.id}
        onLogout={handleLogout}
        currentPage={currentPage}
        setCurrentPage={handleSetCurrentPage}
        onOpenNotification={openNotification}
      >
        <React.Suspense fallback={<PageLoading />}>
        {/* Admin Routes */}
        {currentPage === 'dashboard' && user.role === UserRole.ORG_ADMIN && (
          <Dashboard
            currentUser={user}
            navigateToProfile={() => handleSetCurrentPage('profile')}
            navigateToNotifications={() => handleSetCurrentPage('notifications')}
            navigateToEntries={() => handleSetCurrentPage('view-entries')}
            onAddVihar={() => handleSetCurrentPage('new-entry')}
            orgDetails={orgDetails}
          />
        )}

        {currentPage === 'new-entry' && (
          <NewEntry
            currentUser={user}
            entry={editingEntry || undefined}
            fromUpcoming={convertingVihar || undefined}
            onCancel={() => {
              // A Captain correcting a pending/rejected submission returns to the
              // review queue; every other case returns where it did before.
              const isReviewingPending = !!editingEntry && editingEntry.status && editingEntry.status !== 'approved';
              const backTo = isReviewingPending
                ? 'pending-approvals'
                : editingEntry || convertingVihar
                  ? 'view-entries'
                  : (user.role === UserRole.SEVAK ? 'my-vihars' : 'dashboard');
              setEditingEntry(null);
              setConvertingVihar(null);
              setCurrentPage(backTo);
            }}
            onSubmit={() => {
              const isReviewingPending = !!editingEntry && editingEntry.status && editingEntry.status !== 'approved';
              const backTo = isReviewingPending
                ? 'pending-approvals'
                : convertingVihar
                  ? 'view-entries'
                  : (user.role === UserRole.SEVAK ? 'my-vihars' : 'dashboard');
              setEditingEntry(null);
              setConvertingVihar(null);
              setCurrentPage(backTo);
            }}
          />
        )}

        {currentPage === 'pending-approvals' && user.role === UserRole.ORG_ADMIN && (
          <PendingApprovals currentUser={user} onEdit={handleEditEntry} />
        )}

        {currentPage === 'manage-routes' && user.role === UserRole.ORG_ADMIN && (
          <ManageRoutes currentUser={user} />
        )}

        {currentPage === 'add-sevak' && user.role === UserRole.ORG_ADMIN && (
          <AddSevak currentUser={user} />
        )}

        {/* Sevak Routes */}
        {currentPage === 'analytics' && (
          <Dashboard
            currentUser={user}
            navigateToProfile={() => handleSetCurrentPage('profile')}
            navigateToNotifications={() => handleSetCurrentPage('notifications')}
            navigateToEntries={() => handleSetCurrentPage('my-vihars')}
            onAddVihar={() => handleSetCurrentPage('new-entry')}
            orgDetails={orgDetails}
          />
        )}

        {currentPage === 'about' && <AboutApp onBack={() => handleSetCurrentPage('profile')} />}

        {currentPage === 'notifications' && (
          <Notifications currentUser={user} highlightViharId={pendingViharId} onOpenNotification={openNotification} />
        )}

        {currentPage === 'statistics' && (
          <Statistics currentUser={user} />
        )}
        {currentPage === 'view-entries' && user.role === UserRole.ORG_ADMIN && (
          <ViewEntries currentUser={user} onEdit={handleEditEntry} onConvert={handleConvertVihar} />
        )}

        {currentPage === 'profile' && (
          <ProfileSection
            user={user}
            orgDetails={orgDetails}
            onProfileUpdated={async () => {
              try {
                const [updated, avatarUrl, org] = await Promise.all([
                  dataService.getProfile(user.id),
                  dataService.getAvatarUrl(user.id),
                  dataService.getOrganization(user.organization_id),
                ]);
                if (updated) setUser({ ...updated, avatar_url: avatarUrl });
                if (org) setOrgDetails(org);
              } catch (e) {
                console.warn('Could not refresh profile after update:', e);
              }
            }}
            onLogout={handleLogout}
            onOpenSos={(id) => { setSosId(id); handleSetCurrentPage('sos-detail'); }}
            onOpenAbout={() => handleSetCurrentPage('about')}
          />
        )}

        {currentPage === 'my-vihars' && (
          <ViewEntries currentUser={user} onEdit={user.role === UserRole.ORG_ADMIN ? handleEditEntry : undefined} />
        )}

        {currentPage === 'contacts' && user.role === UserRole.ORG_ADMIN && (
          <AdminContacts currentUser={user} />
        )}

        {currentPage === 'contacts' && user.role === UserRole.SEVAK && (
          <Contacts currentUser={user} />
        )}

        {currentPage === 'reports' && user.role === UserRole.ORG_ADMIN && (
          <ViewReports currentUser={user} />
        )}

        {currentPage === 'reports' && user.role === UserRole.SEVAK && (
          <SubmitReport currentUser={user} />
        )}

        {currentPage === 'channel' && (
          channelOrgId ? (
            <ChannelOrganization
              currentUser={user}
              organizationId={channelOrgId}
              onBack={() => setChannelOrgId(null)}
            />
          ) : (
            <Channel currentUser={user} onOpenOrganization={setChannelOrgId} />
          )
        )}

        {currentPage === 'sos-detail' && sosId && (
          <SosDetail currentUser={user} sosId={sosId} onBack={() => handleSetCurrentPage('notifications')} />
        )}
        </React.Suspense>
      </Layout>
      </ViharYearProvider>
      {/* When OneSignal registers the worker (web push on), it must be the only registrar: see oneSignalService.
          The Android app has no service worker (it updates itself, see services/liveUpdate.ts); it asks for Play Store updates instead. */}
      {!ONESIGNAL_OWNS_SERVICE_WORKER && !isNativeApp && <UpdateAppBanner />}
      {isNativeApp && <StoreUpdatePrompt />}
    </React.Suspense>
  );
};

export default App;