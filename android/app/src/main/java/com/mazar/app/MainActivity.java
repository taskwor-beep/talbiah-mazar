package com.mazar.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import org.json.JSONObject;
import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.BridgeActivity;
import com.google.firebase.FirebaseApp;
import com.google.firebase.messaging.FirebaseMessaging;
import com.onesignal.Continue;
import com.onesignal.OneSignal;
import com.onesignal.notifications.INotificationClickEvent;
import com.onesignal.notifications.INotificationClickListener;
import com.onesignal.notifications.INotificationLifecycleListener;
import com.onesignal.notifications.INotificationWillDisplayEvent;

public class MainActivity extends BridgeActivity {

    public static final String URGENT_CHANNEL_ID = "urgent_notification_channel";
    public static final String DEFAULT_CHANNEL_ID = "default_notification_channel";
    private static final String ONESIGNAL_APP_ID = "e1721f62-d261-4659-b205-28ca8e91c14c";
    private static final String PREFS_NAME = "mazar_prefs";
    private static volatile String cachedFcmToken = "";
    private INotificationLifecycleListener fgListener;
    private INotificationClickListener clickListener;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 1. Setup high-importance Android notification channels (Doc 1 & Doc 2)
        createNotificationChannel(URGENT_CHANNEL_ID, "إشعارات مزار الفورية العاجلة", "تنبيهات الطلبات وتحديثات الرحلة الفورية");
        createNotificationChannel(DEFAULT_CHANNEL_ID, "إشعارات مزار العامة", "قناة الإشعارات الافتراضية لتطبيق مزار");

        // 2. Request POST_NOTIFICATIONS runtime permission on Android 13+ (API 33+)
        requestNotificationRuntimePermission();

        // 3. Initialize OneSignal Android Native SDK safely
        initNativeOneSignal();

        // 4. Cache FCM token safely if google-services.json / FirebaseApp is configured
        fetchAndCacheFcmToken();

        // 5. Expose NativeBridge to WebView
        setupNativeBridge();

        // 6. Handle payment deep link if launched via mazar://payment-callback
        handlePaymentDeepLink(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handlePaymentDeepLink(intent);
    }

    private void handlePaymentDeepLink(Intent intent) {
        try {
            if (intent == null || intent.getData() == null) return;
            Uri uri = intent.getData();
            if ("mazar".equals(uri.getScheme()) && "payment-callback".equals(uri.getHost())) {
                String pStatus = uri.getQueryParameter("payment_status");
                String oId = uri.getQueryParameter("order_id");
                JSONObject detail = new JSONObject();
                detail.put("payment_status", pStatus != null ? pStatus : "success");
                detail.put("order_id", oId != null ? oId : "");
                final String js = "window.dispatchEvent(new CustomEvent('mazar:payment-callback', { detail: " + detail.toString() + " }));";
                if (this.bridge != null && this.bridge.getWebView() != null) {
                    this.bridge.getWebView().post(() -> {
                        if (this.bridge != null && this.bridge.getWebView() != null) {
                            this.bridge.getWebView().evaluateJavascript(js, null);
                        }
                    });
                }
            }
        } catch (Throwable ignored) {}
    }

    @Override
    public void onStart() {
        super.onStart();
        setupNativeBridge();
    }

    @Override
    public void onResume() {
        super.onResume();
        setupNativeBridge();
        fetchAndCacheFcmToken();
    }

    private void dispatchPushEventToWebView() {
        try {
            final String js = "window.dispatchEvent(new CustomEvent('mazar:push-received'));";
            if (this.bridge != null && this.bridge.getWebView() != null) {
                this.bridge.getWebView().post(() -> {
                    if (this.bridge != null && this.bridge.getWebView() != null) {
                        this.bridge.getWebView().evaluateJavascript(js, null);
                    }
                });
            }
        } catch (Throwable ignored) {}
    }

    private void initNativeOneSignal() {
        try {
            OneSignal.initWithContext(this, ONESIGNAL_APP_ID);

            if (fgListener == null) {
                fgListener = new INotificationLifecycleListener() {
                    @Override
                    public void onWillDisplay(@NonNull INotificationWillDisplayEvent event) {
                        dispatchPushEventToWebView();
                    }
                };
                OneSignal.getNotifications().addForegroundLifecycleListener(fgListener);
            }

            if (clickListener == null) {
                clickListener = new INotificationClickListener() {
                    @Override
                    public void onClick(@NonNull INotificationClickEvent event) {
                        dispatchPushEventToWebView();
                    }
                };
                OneSignal.getNotifications().addClickListener(clickListener);
            }
        } catch (Throwable t) {
            t.printStackTrace();
        }
    }

    @Override
    public void onDestroy() {
        try {
            if (fgListener != null) {
                OneSignal.getNotifications().removeForegroundLifecycleListener(fgListener);
                fgListener = null;
            }
            if (clickListener != null) {
                OneSignal.getNotifications().removeClickListener(clickListener);
                clickListener = null;
            }
        } catch (Throwable ignored) {}
        super.onDestroy();
    }

    private void fetchAndCacheFcmToken() {
        try {
            if (FirebaseApp.getApps(this).isEmpty()) {
                FirebaseApp.initializeApp(this);
            }
            if (FirebaseApp.getApps(this).isEmpty()) {
                return;
            }
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (task.isSuccessful() && task.getResult() != null && !task.getResult().isEmpty()) {
                    cachedFcmToken = task.getResult();
                    try {
                        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                        prefs.edit().putString("fcm_token", cachedFcmToken).apply();
                    } catch (Exception ignored) {}
                }
            });
        } catch (Throwable ignored) {}
    }

    private void requestNotificationRuntimePermission() {
        if (Build.VERSION.SDK_INT >= 33) {
            if (checkSelfPermission("android.permission.POST_NOTIFICATIONS") != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"}, 101);
            }
        }
    }

    private void createNotificationChannel(String channelId, String channelName, String description) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager notificationManager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (notificationManager != null) {
                NotificationChannel channel = new NotificationChannel(
                    channelId,
                    channelName,
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.setDescription(description);
                channel.enableLights(true);
                channel.setLightColor(Color.parseColor("#E65100"));
                channel.enableVibration(true);
                channel.setVibrationPattern(new long[]{0, 250, 200, 250, 200, 500});
                channel.setShowBadge(true);
                channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);

                Uri defaultSoundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION);
                AudioAttributes audioAttributes = new AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                    .build();
                channel.setSound(defaultSoundUri, audioAttributes);

                notificationManager.createNotificationChannel(channel);
            }
        }
    }

    private void setupNativeBridge() {
        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().addJavascriptInterface(new NativeOEMBridge(this), "NativeBridge");
        }
    }

    public static class NativeOEMBridge {
        private final Context context;

        public NativeOEMBridge(Context context) {
            this.context = context;
        }

        @JavascriptInterface
        public String getFcmToken() {
            if (cachedFcmToken != null && !cachedFcmToken.isEmpty()) {
                return cachedFcmToken;
            }
            try {
                SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
                return prefs.getString("fcm_token", "");
            } catch (Exception ignored) {}
            return "";
        }

        @JavascriptInterface
        public String getOneSignalSubscriptionId() {
            try {
                String id = OneSignal.getUser().getPushSubscription().getId();
                return id != null ? id : "";
            } catch (Throwable ignored) {}
            return "";
        }

        @JavascriptInterface
        public void requestPushPermissionNative() {
            try {
                OneSignal.getNotifications().requestPermission(true, Continue.none());
                OneSignal.getUser().getPushSubscription().optIn();
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void loginOneSignalNative(String userId, String role, String driverId) {
            try {
                if (userId != null && !userId.trim().isEmpty()) {
                    OneSignal.login(userId.trim());
                    OneSignal.getUser().addTag("user_id", userId.trim());
                }
                if (role != null && !role.trim().isEmpty()) {
                    OneSignal.getUser().addTag("role", role.trim());
                }
                if (driverId != null && !driverId.trim().isEmpty()) {
                    OneSignal.getUser().addTag("driver_id", driverId.trim());
                }
            } catch (Throwable t) {
                t.printStackTrace();
            }
        }

        @JavascriptInterface
        public void logoutOneSignalNative() {
            try {
                OneSignal.logout();
            } catch (Throwable ignored) {}
        }

        @JavascriptInterface
        public void showNotification(String title, String message, String url) {
            try {
                NotificationManager notificationManager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                if (notificationManager == null) return;

                Intent intent = new Intent(context, MainActivity.class);
                intent.addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                if (url != null) {
                    intent.putExtra("url", url);
                }

                int flags = PendingIntent.FLAG_UPDATE_CURRENT;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    flags |= PendingIntent.FLAG_IMMUTABLE;
                }

                PendingIntent pendingIntent = PendingIntent.getActivity(
                    context,
                    (int) System.currentTimeMillis(),
                    intent,
                    flags
                );

                int smallIcon = context.getApplicationInfo().icon;
                if (smallIcon == 0) {
                    smallIcon = android.R.drawable.ic_dialog_info;
                }

                NotificationCompat.Builder builder = new NotificationCompat.Builder(context, URGENT_CHANNEL_ID)
                    .setSmallIcon(smallIcon)
                    .setContentTitle(title != null ? title : "مزار")
                    .setContentText(message != null ? message : "")
                    .setStyle(new NotificationCompat.BigTextStyle().bigText(message != null ? message : ""))
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setDefaults(Notification.DEFAULT_ALL)
                    .setAutoCancel(true)
                    .setContentIntent(pendingIntent)
                    .setVibrate(new long[]{0, 300, 200, 300, 200, 500})
                    .setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION))
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC);

                int notificationId = (int) (System.currentTimeMillis() % Integer.MAX_VALUE);
                notificationManager.notify(notificationId, builder.build());
            } catch (Exception e) {
                e.printStackTrace();
            }
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimizations() {
            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    String packageName = context.getPackageName();
                    PowerManager pm = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
                    if (pm != null && !pm.isIgnoringBatteryOptimizations(packageName)) {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        intent.setData(Uri.parse("package:" + packageName));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        context.startActivity(intent);
                        return;
                    }
                }
            } catch (Exception ignored) {}

            try {
                Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(fallback);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void openAutoStartSettings() {
            String[][] intents = {
                {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
                {"com.letv.android.letvsafe", "com.letv.android.letvsafe.AutobootManageActivity"},
                {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
                {"com.huawei.systemmanager", "com.huawei.systemmanager.optimize.process.ProtectActivity"},
                {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
                {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
                {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.AddWhiteListActivity"},
                {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"}
            };

            for (String[] pair : intents) {
                try {
                    Intent intent = new Intent();
                    intent.setComponent(new ComponentName(pair[0], pair[1]));
                    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    context.startActivity(intent);
                    return;
                } catch (Exception ignored) {}
            }

            try {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(Uri.parse("package:" + context.getPackageName()));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            } catch (Exception ignored) {}
        }

        @JavascriptInterface
        public void openBatterySaverSettings() {
            try {
                Intent intent = new Intent();
                intent.setComponent(new ComponentName("com.miui.powerkeeper", "com.miui.powerkeeper.ui.HiddenAppsConfigActivity"));
                intent.putExtra("package_name", context.getPackageName());
                intent.putExtra("package_label", "مزار");
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            } catch (Exception e) {
                requestIgnoreBatteryOptimizations();
            }
        }

        @JavascriptInterface
        public void openBrowser(String url) {
            try {
                if (url == null || url.trim().isEmpty()) return;
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                context.startActivity(intent);
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
    }
}
