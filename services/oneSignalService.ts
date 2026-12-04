import { PUSH_RECEIVED_EVENT } from './notificationsStore';
// Track initialization state
let initPromise: Promise<void> | null = null;
// Android: true only once the native SDK has really started. Calling the native plugin before that (or in a build
// with no OneSignal app id, where it never starts) can throw inside the SDK's Java code and close the app.
let nativeReady = false;

const isNativePlatform = (): boolean => {
  const capacitor = (globalThis as any).Capacitor;
  return !!capacitor && typeof capacitor.isNativePlatform === 'function' && capacitor.isNativePlatform();
};

/**
 * Helper to wait for OneSignal internal state to be ready.
 *
 * `OneSignal.login`/`OneSignal.User` existing is not enough — the SDK keeps
 * setting up internal managers (subscription/session state) as background
 * tasks after `init()` resolves. Calling `login()` while those are still in
 * flight throws deep inside the SDK's own minified code ("Cannot read
 * properties of undefined"), which no external check can fully prevent —
 * so this also checks the deeper `PushSubscription` object as a stronger
 * (though still not perfect) readiness signal, and waits longer overall.
 */
async function waitForOneSignalReady(OneSignal: any, maxAttempts = 14): Promise<boolean> {
  for (let i = 0; i < maxAttempts; i++) {
    if (OneSignal.login && OneSignal.User && OneSignal.User.PushSubscription) {
      // Additional delay to ensure internal hydration completes
      await new Promise(r => setTimeout(r, 300));
      return true;
    }
    await new Promise(r => setTimeout(r, 300));
  }
  return false;
}

// False in a build without its own OneSignal app id (push is then off everywhere in that build).
export const PUSH_ENABLED = !!import.meta.env.VITE_ONESIGNAL_APP_ID;

// In a browser with push on, OneSignal registers the app's service worker itself, as "/sw.js?appId=..&sdkVersion=..".
// The PWA update helper registers "/sw.js". Two different URLs on one scope keep replacing each other, and every
// swap reloaded the page (the reload loop seen on ssg.vjas.in). So in that case OneSignal is the only registrar;
// the file is the same sw.js (Workbox precache + OneSignal), so offline support and updates are unchanged.
export const ONESIGNAL_OWNS_SERVICE_WORKER = PUSH_ENABLED && !isNativePlatform();

// If OneSignal could not start (blocked, offline, wrong domain), still register the app's worker so the PWA works.
const ensureServiceWorker = async () => {
  try {
    if (!('serviceWorker' in navigator)) return;
    const existing = await navigator.serviceWorker.getRegistration('/');
    if (!existing) await navigator.serviceWorker.register('/sw.js', { scope: '/' });
  } catch (err) {
    console.warn('Service worker fallback registration failed', err);
  }
};

/** The native OneSignal plugin, only after it has started; null when push is off or it failed to start. */
export const getNativeOneSignal = async () => {
  if (!isNativePlatform() || !PUSH_ENABLED) return null;
  await initOneSignal();
  if (!nativeReady) return null;
  const { default: OneSignal } = await import('@onesignal/capacitor-plugin');
  return OneSignal;
};

export const initOneSignal = async () => {
  if (initPromise) return initPromise;

  // Confirmed via Logcat: the OneSignal Web SDK (loaded in index.html) logs
  // "Incompatible browser" inside the Capacitor Android WebView and never
  // functions there. Same VSeva notification events remain the source of
  // truth either way — only the delivery layer differs here: native uses
  // OneSignal's own Capacitor plugin (FCM-backed, configured via the
  // Firebase project's google-services.json placed in android/app/), never
  // the web SDK.
  if (isNativePlatform()) {
    initPromise = (async () => {
      try {
        const appId = import.meta.env.VITE_ONESIGNAL_APP_ID;
        if (!appId) {
          // e.g. an SSG test build made before SSG's own OneSignal app id was configured: skip push rather than
          // register the device in another brand's OneSignal app.
          console.warn('OneSignal: no VITE_ONESIGNAL_APP_ID in this build - push notifications are off');
          return;
        }
        const { default: OneSignal } = await import('@onesignal/capacitor-plugin');
        await OneSignal.initialize(appId);
        nativeReady = true;
        // A push arriving while the app is open: refresh the bell now instead of at its next 3-minute check.
        // Listening only; how the notification is shown is unchanged.
        try { OneSignal.Notifications.addEventListener('foregroundWillDisplay', () => window.dispatchEvent(new Event(PUSH_RECEIVED_EVENT))); } catch { /* optional */ }
        // The notification permission is asked later, once someone is signed in and the app is on screen
        // (askNativePushPermission, from loginToOneSignal), never during start-up: see there.
        console.log('OneSignal: Native SDK initialized');
      } catch (err) {
        console.error('OneSignal: Native initialization failed', err);
      }
    })();
    return initPromise;
  }

  if (!import.meta.env.VITE_ONESIGNAL_APP_ID) {
    // e.g. a white-label build whose own OneSignal app is not configured yet (see vite.config.ts)
    console.warn('OneSignal: no VITE_ONESIGNAL_APP_ID in this build - push notifications are off');
    initPromise = Promise.resolve();
    return initPromise;
  }

  initPromise = new Promise((resolve) => {
    // @ts-ignore
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    // @ts-ignore
    window.OneSignalDeferred.push(async function(OneSignal: any) {
      console.log('OneSignal: Starting initialization...');
      try {
        await OneSignal.init({
          appId: import.meta.env.VITE_ONESIGNAL_APP_ID,
          allowLocalhostAsSecureOrigin: true,
          serviceWorkerPath: 'sw.js', // Match VitePWA config
          notifyButton: {
            enable: false,
          },
        });
        // init() resolving doesn't mean the SDK's internal managers have
        // finished hydrating — a login attempted right after init still
        // races them. This settle delay is what actually closes that race,
        // more than any property-existence check made afterwards.
        await new Promise(r => setTimeout(r, 800));
        console.log('OneSignal: Initialized');
        // same as on Android: refresh the bell when a push arrives while the page is open (listening only)
        try { OneSignal.Notifications.addEventListener('foregroundWillDisplay', () => window.dispatchEvent(new Event(PUSH_RECEIVED_EVENT))); } catch { /* optional */ }
      } catch (err) {
        console.error('OneSignal: Initialization failed', err);
      } finally {
        await ensureServiceWorker();
        resolve();
      }
    });
  });

  return initPromise;
};

// Android 13+ needs the user's permission for notifications. Asked once someone is signed in and the app is on
// screen, by the app itself (services/notificationPermission.ts). Never through OneSignal's requestPermission():
// its separate permission screen was seen staying, invisible, on top of the app so no tap reached the login form.
// Asked automatically once per install; after that the Profile notification switch is the way to turn it on.
const PERMISSION_ASKED_KEY = 'pushPermissionAsked';
const askNativePushPermission = async (OneSignal: any) => {
  try {
    if (localStorage.getItem(PERMISSION_ASKED_KEY)) return;
    if (await OneSignal.Notifications.hasPermission()) return;
    localStorage.setItem(PERMISSION_ASKED_KEY, '1');
    if (document.visibilityState !== 'visible') {
      await new Promise<void>(resolve => {
        const onShow = () => { if (document.visibilityState === 'visible') { document.removeEventListener('visibilitychange', onShow); resolve(); } };
        document.addEventListener('visibilitychange', onShow);
      });
    }
    await new Promise(r => setTimeout(r, 1500)); // let the signed-in screen settle first
    const { NotificationPermission } = await import('./notificationPermission');
    await NotificationPermission.request();
  } catch (err) {
    console.warn('OneSignal: could not ask for notification permission', err);
  }
};

export const loginToOneSignal = async (username: string, retries = 3) => {
  if (!username || !PUSH_ENABLED) return;

  await initOneSignal();

  if (isNativePlatform()) {
    try {
      const { default: OneSignal } = await import('@onesignal/capacitor-plugin');
      // Same identifier VSeva already uses to target a user's notifications
      // (see the Web SDK path below — both associate on this externalId).
      await OneSignal.login(username);
      console.log(`OneSignal: Native login successful as ${username}`);
      askNativePushPermission(OneSignal);
    } catch (err) {
      console.warn('OneSignal: Native login failed — push notifications may not be targeted correctly until the next app open', err);
    }
    return;
  }

  // @ts-ignore
  window.OneSignalDeferred.push(async function(OneSignal: any) {
    const attemptLogin = async (remaining: number): Promise<void> => {
      try {
        const isReady = await waitForOneSignalReady(OneSignal);
        if (!isReady) {
          throw new Error("SDK readiness timeout");
        }

        if (OneSignal.User.externalId === username) {
          console.log(`OneSignal: Already logged in as ${username}`);
          return;
        }

        await OneSignal.login(username);
        console.log(`OneSignal: Logged in successfully as ${username}`);
      } catch (err) {
        if (remaining > 0) {
          // The SDK's internal hydration race (see waitForOneSignalReady) is
          // the expected cause here, not a real fault — logged quietly at
          // debug level so it doesn't read as an app error on every login,
          // with a growing backoff to give the SDK more time to settle.
          const attemptNumber = retries - remaining + 1;
          console.debug(`OneSignal: Login attempt ${attemptNumber} not ready yet, retrying...`);
          await new Promise(r => setTimeout(r, 1200 * attemptNumber));
          return attemptLogin(remaining - 1);
        }
        // Non-critical — this only affects push-notification targeting, not
        // login itself, and the next app open (or another login elsewhere in
        // the app) will retry it.
        console.warn("OneSignal: Login did not complete after retries — push notifications may not be targeted correctly until the next app open", err);
      }
    };

    await attemptLogin(retries);
  });
};

// Registers the in-app handler for a tapped native push notification (no-op
// on web — the web push flow doesn't route through this). Fires with
// whatever the notification's `additionalData` carries, which is exactly
// send-push.js's `data` object (`{ url, type, payload }`) — same shape the
// web notifications already use, just delivered a different way.
export const onNotificationClick = async (handler: (data: any) => void) => {
  if (!isNativePlatform() || !PUSH_ENABLED) return;
  await initOneSignal();
  try {
    const { default: OneSignal } = await import('@onesignal/capacitor-plugin');
    OneSignal.Notifications.addEventListener('click', (event) => {
      handler(event?.notification?.additionalData || {});
    });
  } catch (err) {
    console.error('OneSignal: Failed to register native click listener', err);
  }
};

export const logoutFromOneSignal = async () => {
  if (!PUSH_ENABLED) return;
  if (isNativePlatform()) {
    try {
      const { default: OneSignal } = await import('@onesignal/capacitor-plugin');
      console.log('OneSignal: Native logout');
      await OneSignal.logout();
    } catch (err) {
      console.error('OneSignal: Native logout failed', err);
    }
    return;
  }

  await initOneSignal();

  // @ts-ignore
  window.OneSignalDeferred.push(async function(OneSignal: any) {
    try {
      if (!OneSignal.logout) return;
      console.log('OneSignal: Logging out');
      await OneSignal.logout();
    } catch (err) {
      console.error("OneSignal: Logout failed", err);
    }
  });
};
