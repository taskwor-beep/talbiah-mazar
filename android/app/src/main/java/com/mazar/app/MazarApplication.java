package com.mazar.app;

import android.app.Application;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import com.onesignal.OneSignal;

public class MazarApplication extends Application {

    public static final String URGENT_CHANNEL_ID = "urgent_notification_channel";
    public static final String DEFAULT_CHANNEL_ID = "default_notification_channel";
    private static final String ONESIGNAL_APP_ID = "e1721f62-d261-4659-b205-28ca8e91c14c";

    @Override
    public void onCreate() {
        super.onCreate();

        // Create high-importance notification channels at Application startup (works when app is killed/backgrounded)
        createNotificationChannel(
            URGENT_CHANNEL_ID,
            "إشعارات مزار الفورية العاجلة",
            "تنبيهات الطلبات وتحديثات الرحلة الفورية"
        );
        createNotificationChannel(
            DEFAULT_CHANNEL_ID,
            "إشعارات مزار العامة",
            "قناة الإشعارات الافتراضية لتطبيق مزار"
        );

        // Initialize OneSignal in Application context so background/killed FCM pushes are handled immediately
        try {
            OneSignal.initWithContext(this, ONESIGNAL_APP_ID);
        } catch (Throwable t) {
            t.printStackTrace();
        }
    }

    private void createNotificationChannel(String channelId, String channelName, String description) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager notificationManager =
                    (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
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
            } catch (Throwable ignored) {}
        }
    }
}
