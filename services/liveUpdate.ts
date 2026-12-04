import { BRAND } from '@brand';

// Two kinds of update for the installed Android app.
//
// 1. Live updates (like Instagram): every website deploy also publishes the app's screens as a bundle
//    (scripts/app-update-bundle.mjs → /app-update/<brand>.json + zip). The app checks on start and whenever it
//    comes back to the foreground and downloads a newer bundle quietly. It switches to it the next time the app
//    is opened fresh (applyDownloadedOnLaunch, before anyone has typed anything), or while in use after 10 minutes
//    in the background, so nobody loses a half-filled form. (The updater's own 10-minute "background" condition
//    alone never applied on a reopen, so a swiped-away app kept running the old version for days.) A bundle that
//    fails to start is rolled back automatically by the updater (notifyAppReady below never arrives).
//    Uses @capgo/capacitor-updater in self-hosted manual mode: no Capgo account, nothing is sent to Capgo.
//
// 2. Store updates: changes to the native app itself (new plugin, permissions, Android settings) still need a
//    Play Store release. When one is out, checkStoreUpdate() reports it and the app shows a pop-up whose button
//    opens the Play Store page (components/StoreUpdatePrompt.tsx).

const isNative = (): boolean => {
  const capacitor = (globalThis as any).Capacitor;
  return !!capacitor && typeof capacitor.isNativePlatform === 'function' && capacitor.isNativePlatform();
};

const MANIFEST_URL = `${BRAND.siteUrl}/app-update/${BRAND.id}.json`;
const CHECK_EVERY_MS = 30 * 60 * 1000;
let lastCheck = 0;
let checking = false;

interface Manifest { build: string; url: string; checksum?: string; minNative?: number }

async function checkLiveUpdate(): Promise<void> {
  if (checking || Date.now() - lastCheck < CHECK_EVERY_MS) return;
  checking = true;
  lastCheck = Date.now();
  try {
    const res = await fetch(MANIFEST_URL, { cache: 'no-store' });
    if (!res.ok) return;
    const m = (await res.json()) as Manifest;
    // builds are UTC yyyymmddhhmm stamps: only ever move forward
    if (!m?.build || !/^\d{12}$/.test(m.build) || m.build <= __APP_BUILD__) return;

    const [{ CapacitorUpdater }, { App }] = await Promise.all([import('@capgo/capacitor-updater'), import('@capacitor/app')]);
    const info = await App.getInfo();
    if (m.minNative && Number(info.build) < m.minNative) return; // needs a Play Store update first

    // Already on the phone? A downloaded bundle is 'success'; once queued with next() the updater marks it
    // 'pending' until it is applied. Matching only 'success' downloaded the same ~2 MB zip again on every check
    // (every 30 min while the app is in use) until the switch happened.
    const { bundles } = await CapacitorUpdater.list();
    let bundle = bundles.find(b => b.version === m.build && (b.status === 'success' || b.status === 'pending'));
    if (!bundle) {
      bundle = await CapacitorUpdater.download({ url: new URL(m.url, BRAND.siteUrl).href, version: m.build, checksum: m.checksum });
    }
    // while in use: switch after 10 minutes in the background (never mid-task); a fresh open switches at once
    // (applyDownloadedOnLaunch)
    await CapacitorUpdater.setMultiDelay({ delayConditions: [{ kind: 'background', value: String(10 * 60 * 1000) }] });
    await CapacitorUpdater.next({ id: bundle.id });
  } catch (err) {
    console.warn('[live-update] check failed', err); // offline or server hiccup: try again next time
  } finally {
    checking = false;
  }
}

// Opened fresh with a newer version already downloaded: switch to it now, while the first screen is loading and
// nothing can be lost. Returns true when the app is reloading into it.
async function applyDownloadedOnLaunch(CapacitorUpdater: any): Promise<boolean> {
  try {
    const { bundles } = await CapacitorUpdater.list();
    const ready = (bundles || [])
      .filter((b: any) => /^\d{12}$/.test(b.version) && b.version > __APP_BUILD__ && (b.status === 'success' || b.status === 'pending'))
      .sort((a: any, b: any) => b.version.localeCompare(a.version))[0];
    if (!ready) return false;
    try { await CapacitorUpdater.cancelDelay(); } catch { /* none set */ }
    await CapacitorUpdater.set({ id: ready.id }); // reloads into the new version
    return true;
  } catch (err) {
    console.warn('[live-update] could not switch to the downloaded version', err);
    return false;
  }
}

// Call once, as early as possible after the app has started.
export async function initLiveUpdates(): Promise<void> {
  if (!isNative()) return;
  try {
    const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
    // "this bundle started fine": without it the updater rolls back to the previous one
    await CapacitorUpdater.notifyAppReady();
  } catch (err) {
    console.warn('[live-update] updater not available', err);
    return;
  }
  // The web app's service worker would keep serving the old cached screens inside the app, defeating updates.
  // The Android app has its screens on the phone, so it has no use for one; remove any left by older versions.
  try {
    const regs = await navigator.serviceWorker?.getRegistrations?.();
    regs?.forEach(r => r.unregister());
  } catch { /* none */ }

  const { CapacitorUpdater } = await import('@capgo/capacitor-updater');
  if (await applyDownloadedOnLaunch(CapacitorUpdater)) return;

  checkLiveUpdate();
  const { App } = await import('@capacitor/app');
  App.addListener('appStateChange', ({ isActive }) => { if (isActive) checkLiveUpdate(); });
}

// Is a newer version of the app on the Play Store? (Android, installed from Play)
export async function checkStoreUpdate(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { AppUpdate, AppUpdateAvailability } = await import('@capawesome/capacitor-app-update');
    const info = await AppUpdate.getAppUpdateInfo();
    return info.updateAvailability === AppUpdateAvailability.UPDATE_AVAILABLE;
  } catch {
    return false; // not installed from Play (debug build, sideloaded APK) or Play unavailable
  }
}

export async function openStoreListing(): Promise<void> {
  try {
    const { AppUpdate } = await import('@capawesome/capacitor-app-update');
    await AppUpdate.openAppStore();
  } catch (err) {
    console.warn('[store-update] could not open the Play Store', err);
  }
}
