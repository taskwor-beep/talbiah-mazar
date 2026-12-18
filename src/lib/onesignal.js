// OneSignal Web & Android Native Push Integration for Mazar App
// Architecture: Zero-Click Server-Side Registration + Strict Secret Isolation (No Client REST Keys)
import { supabase } from './supabase';

export const ONESIGNAL_APP_ID = import.meta.env.VITE_ONESIGNAL_APP_ID || 'e1721f62-d261-4659-b205-28ca8e91c14c';
const DEFAULT_WEB_BASE_URL = (import.meta.env.VITE_FRONTEND_BASE_URL || 'https://taskiin.vercel.app').replace(/\/+$/, '');

let webInitRequested = false;
let foregroundListenerBound = false;
let swMessageListenerBound = false;
let lastIdentity = { userId: null, role: null, userName: null, driverId: null };

export function isNativePlatform() {
  if (typeof window === 'undefined') return false;
  return !!(window.Capacitor?.isNativePlatform?.() || window.NativeBridge);
}

export function getWebPushStatus() {
  const isNative = isNativePlatform();
  const supported = typeof window !== 'undefined' && 'Notification' in window;
  const permission = supported ? Notification.permission : (isNative ? 'granted' : 'unsupported');
  return { isNative, supported, permission };
}

function normalizeTargetUrl(targetUrl = '/') {
  const raw = String(targetUrl || '/').trim();
  if (/^https?:\/\//i.test(raw)) return raw;
  const cleanPath = raw.startsWith('/') ? raw : `/${raw}`;
  if (typeof window !== 'undefined' && window.location?.protocol === 'https:') {
    return `${window.location.origin}${cleanPath}`;
  }
  return `${DEFAULT_WEB_BASE_URL}${cleanPath}`;
}

/**
 * 1. Initialize OneSignal Web SDK (for Web/PWA browsers)
 * On Native Android APK, MainActivity.java handles native OneSignal SDK init.
 */
export async function initOneSignal() {
  if (typeof window === 'undefined') return;
  if (isNativePlatform()) return;

  if (!swMessageListenerBound && 'serviceWorker' in navigator) {
    swMessageListenerBound = true;
    navigator.serviceWorker.addEventListener('message', (event) => {
      if (event?.data?.type === 'mazar:push-received') {
        try {
          window.dispatchEvent(new CustomEvent('mazar:push-received', { detail: event.data?.payload || {} }));
        } catch (_) {}
      }
    });
  }

  if (webInitRequested) return;
  webInitRequested = true;

  if (!window.OneSignalDeferred) {
    window.OneSignalDeferred = [];
  }

  if (!document.getElementById('onesignal-sdk')) {
    const script = document.createElement('script');
    script.id = 'onesignal-sdk';
    script.src = 'https://cdn.onesignal.com/sdks/web/v16/OneSignalSDK.page.js';
    script.defer = true;
    document.head.appendChild(script);
  }

  window.OneSignalDeferred.push(async function (OneSignal) {
    try {
      await OneSignal.init({
        appId: ONESIGNAL_APP_ID,
        serviceWorkerParam: { scope: '/' },
        serviceWorkerPath: '/sw.js',
        notifyButton: { enable: false },
        allowLocalhostAsSecureOrigin: true,
      });

      if (!foregroundListenerBound && OneSignal?.Notifications?.addEventListener) {
        foregroundListenerBound = true;
        OneSignal.Notifications.addEventListener('foregroundWillDisplay', (event) => {
          try {
            window.dispatchEvent(new CustomEvent('mazar:push-received', { detail: event?.notification || {} }));
          } catch (_) {}
        });
        OneSignal.Notifications.addEventListener('click', (event) => {
          try {
            window.dispatchEvent(new CustomEvent('mazar:push-received', { detail: event?.notification || {} }));
          } catch (_) {}
        });
      }

      if (OneSignal?.User?.PushSubscription?.addEventListener) {
        const syncSub = async (subId) => {
          if (subId) {
            try { localStorage.setItem('onesignal_subscription_id', String(subId)); } catch (_) {}
          }
          if (lastIdentity.userId || lastIdentity.role) {
            await loginOneSignalUser(
              lastIdentity.userId,
              lastIdentity.role,
              lastIdentity.userName,
              lastIdentity.driverId,
              { force: true }
            );
          }
        };

        const existingId = OneSignal.User.PushSubscription.id;
        if (existingId) {
          try { localStorage.setItem('onesignal_subscription_id', String(existingId)); } catch (_) {}
        }

        OneSignal.User.PushSubscription.addEventListener('change', (ev) => {
          const newId = ev?.current?.id || OneSignal?.User?.PushSubscription?.id;
          if (ev?.current?.optedIn || newId) {
            syncSub(newId);
          }
        });
      }
    } catch (err) {
      console.warn('OneSignal web init warning:', err);
    }
  });
}

/**
 * Poll native Android bridge / OneSignal SDK briefly for FCM token
 */
async function waitForFcmToken(maxAttempts = 8, delayMs = 1000) {
  for (let i = 0; i < maxAttempts; i++) {
    try {
      const bridgeToken =
        window.NativeBridge?.getFcmToken?.() ||
        localStorage.getItem('fcm_token') ||
        localStorage.getItem('onesignal_fcm_token');
      if (bridgeToken && bridgeToken.length > 20) {
        return bridgeToken;
      }

      const subId = window.NativeBridge?.getOneSignalSubscriptionId?.();
      if (subId && subId.length > 10) {
        localStorage.setItem('onesignal_subscription_id', subId);
      }
    } catch (_) {}

    await new Promise((r) => setTimeout(r, delayMs));
  }
  return null;
}

/**
 * 2. Zero-Click Silent Device & Identity Registration
 */
export async function loginOneSignalUser(userId, role = null, userName = null, driverId = null, options = {}) {
  if (typeof window === 'undefined') return;
  const cleanId = String(userId || '').trim();
  const cleanRole = String(role || 'pilgrim').trim();
  const cleanDriverId = driverId ? String(driverId).trim() : '';
  const permState = typeof Notification !== 'undefined' ? Notification.permission : 'unknown';

  if (!cleanId && !cleanRole) return;

  lastIdentity = {
    userId: cleanId || lastIdentity.userId,
    role: cleanRole || lastIdentity.role,
    userName: userName || lastIdentity.userName,
    driverId: cleanDriverId || lastIdentity.driverId,
  };

  const sessionKey = `os_login_${cleanId}_${cleanRole}_${cleanDriverId}_${permState}`;
  if (!options?.force && sessionStorage.getItem(sessionKey) === 'done') {
    return;
  }

  try {
    if (isNativePlatform()) {
      try {
        window.NativeBridge?.requestPushPermissionNative?.();
      } catch (_) {}

      if (cleanId) {
        try {
          window.NativeBridge?.loginOneSignalNative?.(cleanId, cleanRole, cleanDriverId);
          localStorage.setItem('onesignal_external_id', cleanId);
        } catch (e) {
          console.warn('Native OneSignal login warning:', e);
        }

        // Silent Server-Side Device Registration Bridge if FCM token is available
        const fcmToken = await waitForFcmToken(5, 800);
        if (fcmToken) {
          const syncKey = `os_synced_${cleanId}_${cleanRole}_${cleanDriverId}_${fcmToken.slice(-10)}`;
          if (sessionStorage.getItem(syncKey) !== 'true') {
            const { data } = await supabase.functions.invoke('send-push', {
              body: {
                action: 'register_device',
                userId: cleanId,
                role: cleanRole,
                driverId: cleanDriverId || null,
                fcmToken: fcmToken.trim(),
              },
            });
            if (data?.pushId) {
              localStorage.setItem('mazar_verified_push_id', data.pushId);
              localStorage.setItem('onesignal_subscription_id', data.pushId);
              sessionStorage.setItem(syncKey, 'true');
            }
          }
        }
      }
      sessionStorage.setItem(sessionKey, 'done');
      return;
    }

    // Web / PWA path
    await initOneSignal();
    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal) {
      try {
        if ('Notification' in window && Notification.permission === 'granted') {
          try {
            await OneSignal?.User?.PushSubscription?.optIn?.();
          } catch (_) {}
        }
        if (cleanId && typeof OneSignal?.login === 'function') {
          await OneSignal.login(cleanId);
          localStorage.setItem('onesignal_external_id', cleanId);
        }
        if (OneSignal?.User?.addTag) {
          if (cleanRole) await OneSignal.User.addTag('role', cleanRole);
          if (userName) await OneSignal.User.addTag('name', String(userName));
          if (cleanId) await OneSignal.User.addTag('user_id', cleanId);
          if (cleanDriverId) await OneSignal.User.addTag('driver_id', cleanDriverId);
          if (cleanRole === 'driver') {
            const isOffline = localStorage.getItem('mazar_driver_offline') === 'true';
            await OneSignal.User.addTag('is_online', isOffline ? 'false' : 'true');
          }
        }
        if (OneSignal?.User?.PushSubscription?.id) {
          localStorage.setItem('onesignal_subscription_id', String(OneSignal.User.PushSubscription.id));
        }
        sessionStorage.setItem(sessionKey, 'done');
      } catch (e) {
        console.warn('OneSignal web login warning:', e);
      }
    });
  } catch (error) {
    console.warn('Silent OneSignal login error:', error);
  }
}

export const loginOneSignal = loginOneSignalUser;

export function setOneSignalRole(role, userName, userId = null, driverId = null) {
  return loginOneSignalUser(userId, role, userName, driverId);
}

/**
 * 3. Clean OneSignal Identity on Logout
 */
export async function logoutOneSignal() {
  if (typeof window === 'undefined') return;

  lastIdentity = { userId: null, role: null, userName: null, driverId: null };

  try {
    localStorage.removeItem('onesignal_external_id');
    localStorage.removeItem('mazar_verified_push_id');
    Object.keys(sessionStorage).forEach((k) => {
      if (k.startsWith('os_login_') || k.startsWith('os_synced_')) {
        sessionStorage.removeItem(k);
      }
    });
  } catch (_) {}

  if (isNativePlatform()) {
    try {
      window.NativeBridge?.logoutOneSignalNative?.();
    } catch (_) {}
    return;
  }

  window.OneSignalDeferred = window.OneSignalDeferred || [];
  window.OneSignalDeferred.push(async function (OneSignal) {
    try {
      if (typeof OneSignal?.logout === 'function') {
        await OneSignal.logout();
      }
    } catch (e) {
      console.warn('OneSignal logout warning:', e);
    }
  });
}

/**
 * 4. Request Notification Permission (Android 13+ / Browser)
 */
export async function requestNotificationPermission(identityOverride = null) {
  if (typeof window === 'undefined') return false;

  if (isNativePlatform()) {
    try {
      window.NativeBridge?.requestPushPermissionNative?.();
      return true;
    } catch (_) {
      return false;
    }
  }

  if ('Notification' in window && Notification.permission === 'default') {
    try {
      await Notification.requestPermission();
    } catch (_) {}
  }

  await initOneSignal();

  await new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    const fallbackTimer = setTimeout(finish, 4000);

    window.OneSignalDeferred = window.OneSignalDeferred || [];
    window.OneSignalDeferred.push(async function (OneSignal) {
      try {
        if (OneSignal?.Notifications?.requestPermission) {
          await OneSignal.Notifications.requestPermission();
        }
        if ('Notification' in window && Notification.permission === 'granted') {
          await OneSignal?.User?.PushSubscription?.optIn?.();
        }
      } catch (_) {
      } finally {
        clearTimeout(fallbackTimer);
        finish();
      }
    });
  });

  const granted = typeof Notification !== 'undefined' && Notification.permission === 'granted';
  const idToSync = identityOverride || lastIdentity;
  if (granted && (idToSync?.userId || idToSync?.role)) {
    await loginOneSignalUser(idToSync.userId, idToSync.role, idToSync.userName, idToSync.driverId, { force: true });
  }

  return granted;
}

/**
 * 5. Local System Notification Display (when app is open/foregrounded or tab in background)
 */
export async function showExternalNotification({
  title = 'مزار - إشعار جديد 🚗',
  message = 'لديك تحديث جديد في التطبيق',
  url = '/',
  icon = '/logo-circle.png',
}) {
  if (typeof window === 'undefined') return false;

  if (window.NativeBridge && typeof window.NativeBridge.showNotification === 'function') {
    try {
      window.NativeBridge.showNotification(title, message, url);
      return true;
    } catch (e) {
      console.warn('NativeBridge showNotification error:', e);
    }
  }

  if ('vibrate' in navigator) {
    try {
      navigator.vibrate([200, 100, 200, 100, 200]);
    } catch (_) {}
  }

  if ('Notification' in window && Notification.permission === 'granted') {
    if ('serviceWorker' in navigator) {
      try {
        const reg = await navigator.serviceWorker.getRegistration();
        if (reg && reg.showNotification) {
          await reg.showNotification(title, {
            body: message,
            icon,
            badge: icon,
            tag: 'mazar-alert-' + Date.now(),
            renotify: true,
            requireInteraction: true,
            vibrate: [200, 100, 200, 100, 200],
            data: { url },
          });
          return true;
        }
      } catch (_) {}
    }

    try {
      new Notification(title, { body: message, icon });
      return true;
    } catch (_) {}
  }

  return false;
}

/**
 * Notify other open tabs in the same browser immediately (zero network cost)
 */
export function notifyLocalTabs(eventType = 'order-updated', detail = {}) {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel('mazar-sync');
      ch.postMessage({ type: eventType, detail, timestamp: Date.now() });
      ch.close();
    }
  } catch (_) {}
}

/**
 * 6. Server-to-Device Push Dispatcher (Strictly via Supabase Edge Function `send-push`)
 * Zero client-side OneSignal REST API calls!
 */
export async function sendPushNotification({
  title,
  message,
  targetRole = null,
  targetUserId = null,
  userIds = null,
  targetDriverId = null,
  broadcastAll = false,
  allowRoleFallback = false,
  targetUrl = '/',
  data = {},
}) {
  // Enforce strict isolation: never fall back to role broadcast when targeting a specific user or driver unless explicitly requested
  const hasSpecificTarget = !!(targetUserId || (Array.isArray(userIds) && userIds.length > 0) || targetDriverId);

  try {
    const { data: responseData, error } = await supabase.functions.invoke('send-push', {
      body: {
        title,
        message,
        targetUserId: targetUserId ? String(targetUserId).trim() : null,
        userIds: Array.isArray(userIds) ? userIds.map((id) => String(id).trim()).filter(Boolean) : null,
        targetDriverId: targetDriverId ? String(targetDriverId).trim() : null,
        targetRole: (hasSpecificTarget && !allowRoleFallback) ? null : targetRole,
        broadcastAll: !!broadcastAll,
        allowRoleFallback: !!allowRoleFallback,
        targetUrl: normalizeTargetUrl(targetUrl),
        data: data || {},
      },
    });

    if (error) {
      console.warn('send-push invoke error:', error);
      return { error };
    }

    const res = responseData?.result;
    const hasInvalidAliases = !!(res?.errors && !Array.isArray(res.errors) && res.errors.invalid_aliases);
    const hasUnsubscribedArr = Array.isArray(res?.errors) &&
      res.errors.some((e) => typeof e === 'string' && (e.includes('not subscribed') || e.includes('All included players')));
    const hasUnsubscribedStr = typeof res?.errors === 'string' &&
      (res.errors.includes('not subscribed') || res.errors.includes('All included players'));
    const deliveredZero = !res?.id || res?.recipients === 0;

    if (
      (targetUserId || (Array.isArray(userIds) && userIds.length > 0)) &&
      targetDriverId &&
      !responseData?.fallbackUsed &&
      (hasInvalidAliases || hasUnsubscribedArr || hasUnsubscribedStr || deliveredZero)
    ) {
      const { data: retryData } = await supabase.functions.invoke('send-push', {
        body: {
          title,
          message,
          targetUserId: null,
          userIds: null,
          targetDriverId: String(targetDriverId).trim(),
          targetRole: allowRoleFallback ? targetRole : null,
          broadcastAll: false,
          allowRoleFallback: !!allowRoleFallback,
          targetUrl: normalizeTargetUrl(targetUrl),
          data: data || {},
        },
      });
      if (retryData) return retryData;
    }

    return responseData;
  } catch (err) {
    console.error('send-push failed:', err);
    return { error: err };
  }
}
