import { serve } from "https://deno.land/std@0.168.0/http/server.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
};

function cleanSecret(val: string | undefined | null): string {
  return (val || '').trim().replace(/^["']|["']$/g, '');
}

function getAuthHeader(key: string): string {
  return key.startsWith('os_v2_') ? `Key ${key}` : `Basic ${key}`;
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders });
  }

  try {
    const body = await req.json();

    const ONESIGNAL_APP_ID = cleanSecret(Deno.env.get('ONESIGNAL_APP_ID')) || 'e1721f62-d261-4659-b205-28ca8e91c14c';
    const ONESIGNAL_REST_API_KEY = cleanSecret(Deno.env.get('ONESIGNAL_REST_API_KEY'));

    if (!ONESIGNAL_APP_ID || !ONESIGNAL_REST_API_KEY) {
      return new Response(
        JSON.stringify({ error: 'ONESIGNAL_APP_ID or ONESIGNAL_REST_API_KEY is not configured in Supabase Secrets.' }),
        { headers: { ...corsHeaders, 'Content-Type': 'application/json' }, status: 500 }
      );
    }

    const authHeaderValue = getAuthHeader(ONESIGNAL_REST_API_KEY);

    // =========================================================================
    // Action 1: Server-Side Device Registration Bridge (Doc 1 v3.1)
    // =========================================================================
    if (body.action === 'register_device') {
      const cleanUserId = String(body.userId || '').trim();
      const cleanFcmToken = String(body.fcmToken || '').trim();
      const cleanRole = String(body.role || 'pilgrim').trim();
      const cleanDriverId = body.driverId ? String(body.driverId).trim() : '';

      if (!cleanUserId || !cleanFcmToken) {
        return new Response(
          JSON.stringify({ error: 'Missing userId or fcmToken' }),
          { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      const tags: Record<string, string> = {
        user_id: cleanUserId,
        role: cleanRole,
      };
      if (cleanDriverId) {
        tags.driver_id = cleanDriverId;
      }

      // Step 1: Register or update player via POST /api/v1/players
      const createRes = await fetch('https://onesignal.com/api/v1/players', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': authHeaderValue,
        },
        body: JSON.stringify({
          app_id: ONESIGNAL_APP_ID,
          device_type: 1, // Android FCM
          identifier: cleanFcmToken,
          external_user_id: cleanUserId,
          notification_types: 1,
          tags,
        }),
      });

      const registerResult = await createRes.json().catch(() => ({}));
      const pushId = registerResult?.id || null;

      // Step 2 & 3: Enforce subscription + v5 external_id identity mapping
      if (pushId) {
        await fetch(`https://onesignal.com/api/v1/players/${pushId}`, {
          method: 'PUT',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeaderValue,
          },
          body: JSON.stringify({
            app_id: ONESIGNAL_APP_ID,
            notification_types: 1,
            external_user_id: cleanUserId,
            tags,
          }),
        }).catch(() => {});

        await fetch(`https://api.onesignal.com/apps/${ONESIGNAL_APP_ID}/subscriptions/${pushId}/user/identity`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeaderValue,
          },
          body: JSON.stringify({
            identity: { external_id: cleanUserId },
          }),
        }).catch(() => {});
      }

      return new Response(
        JSON.stringify({ ok: true, pushId, result: registerResult }),
        { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    // =========================================================================
    // Action 2: High-Priority Push Notification Dispatch + Auto-Fallback
    // =========================================================================
    const {
      title,
      message,
      targetUserId = null,
      userIds = null,
      targetDriverId = null,
      targetRole = null,
      broadcastAll = false,
      allowRoleFallback = false,
      targetUrl = '/',
      data = {},
    } = body;

    const externalIds: string[] = Array.isArray(userIds)
      ? userIds.map((id: any) => String(id).trim()).filter(Boolean)
      : targetUserId
        ? [String(targetUserId).trim()].filter(Boolean)
        : [];

function normalizeWebUrl(rawUrl: string | undefined | null): string {
  const val = (rawUrl || '').trim();
  if (/^https:\/\//i.test(val)) return val;
  if (/^http:\/\//i.test(val)) return val;
  const cleanPath = val.startsWith('/') ? val : `/${val}`;
  return `https://taskiin.vercel.app${cleanPath === '/' ? '/' : cleanPath}`;
}

const oneSignalPayload: Record<string, any> = {
      app_id: ONESIGNAL_APP_ID,
      headings: {
        ar: title || 'مزار - إشعار جديد 🚗',
        en: title || 'Mazar Notification',
      },
      contents: {
        ar: message || 'لديك تحديث جديد في تطبيق مزار',
        en: message || 'You have a new update in Mazar App',
      },
      url: normalizeWebUrl(targetUrl),
      chrome_web_icon: 'https://taskiin.vercel.app/logo-circle.png',
      data: data || {},
      priority: 10,
      ttl: 300,
      ios_interruption_level: 'time-sensitive',
      huawei_msg_type: 'message',
      existing_android_channel_id: 'urgent_notification_channel',
      android_accent_color: 'FFE65100',
      android_visibility: 1,
      small_icon: 'ic_stat_onesignal_default',
    };

    if (externalIds.length > 0) {
      oneSignalPayload.include_aliases = { external_id: externalIds };
      oneSignalPayload.target_channel = 'push';
    } else if (targetDriverId) {
      oneSignalPayload.filters = [
        { field: 'tag', key: 'driver_id', relation: '=', value: String(targetDriverId).trim() },
      ];
    } else if (targetRole) {
      oneSignalPayload.filters = [
        { field: 'tag', key: 'role', relation: '=', value: String(targetRole).trim() },
      ];
    } else if (broadcastAll === true) {
      oneSignalPayload.included_segments = ['Total Subscriptions'];
    } else {
      return new Response(
        JSON.stringify({ error: 'No valid push target specified (targetUserId, userIds, targetDriverId, targetRole, or broadcastAll).' }),
        { status: 400, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
      );
    }

    const oneSignalRes = await fetch('https://onesignal.com/api/v1/notifications', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': authHeaderValue,
      },
      body: JSON.stringify(oneSignalPayload),
    });

    let osResult = await oneSignalRes.json().catch(() => ({}));
    let fallbackUsed = false;

    const hasInvalidAliases = !!(osResult?.errors && !Array.isArray(osResult.errors) && osResult.errors.invalid_aliases);
    const hasUnsubscribedError = Array.isArray(osResult?.errors)
      ? osResult.errors.some((e: any) => typeof e === 'string' && (e.includes('All included players are not subscribed') || e.includes('not subscribed')))
      : (typeof osResult?.errors === 'string' && osResult.errors.includes('All included players are not subscribed')) ||
        hasInvalidAliases ||
        !osResult?.id ||
        osResult?.recipients === 0;

    // Auto-Fallback Tag Targeting when external_id sync lags in OneSignal
    if (hasUnsubscribedError && externalIds.length > 0 && externalIds.length <= 50) {
      fallbackUsed = true;
      const tagFilters: any[] = [];
      externalIds.forEach((id, idx) => {
        if (idx > 0) tagFilters.push({ operator: 'OR' });
        tagFilters.push({ field: 'tag', key: 'user_id', relation: '=', value: id });
      });

      if (targetDriverId) {
        tagFilters.push({ operator: 'OR' });
        tagFilters.push({ field: 'tag', key: 'driver_id', relation: '=', value: String(targetDriverId).trim() });
      }
      if (allowRoleFallback && targetRole) {
        tagFilters.push({ operator: 'OR' });
        tagFilters.push({ field: 'tag', key: 'role', relation: '=', value: String(targetRole).trim() });
      }

      const fallbackPayload: Record<string, any> = {
        ...oneSignalPayload,
        filters: tagFilters,
      };
      delete fallbackPayload.include_aliases;
      delete fallbackPayload.target_channel;

      const retryRes = await fetch('https://onesignal.com/api/v1/notifications', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': authHeaderValue,
        },
        body: JSON.stringify(fallbackPayload),
      });
      osResult = await retryRes.json().catch(() => ({}));
    }

    return new Response(
      JSON.stringify({ ok: true, result: osResult, fallbackUsed }),
      { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  } catch (err: any) {
    return new Response(
      JSON.stringify({ error: err?.message || 'Internal Server Error' }),
      { status: 500, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );
  }
});
