package com.gurava947.inchat;

import android.app.Notification;
import android.app.NotificationManager;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationManagerCompat;

import com.google.androidbrowserhelper.trusted.DelegationService;

/** The browser receives INChat's pushes and hands each notification to this service, which shows it with the app's own sound. */
public class NoticeService extends DelegationService {
    @Override
    public void onCreate() {
        super.onCreate();
        Channels.create(this);
    }

    @Override
    public boolean onNotifyNotificationWithChannel(@NonNull String platformTag, int platformId, @NonNull Notification notification, @NonNull String channelName) {
        if (!NotificationManagerCompat.from(this).areNotificationsEnabled()) return false;
        Notification.Builder builder = Notification.Builder.recoverBuilder(this, notification).setColor(getColor(R.color.brand));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            builder.setChannelId(channelFor(platformTag, notification)).setGroupAlertBehavior(Notification.GROUP_ALERT_ALL);
        } else if (!platformTag.contains("~quiet")) {
            builder.setSound(Channels.messageSound(this)).setPriority(Notification.PRIORITY_HIGH);
        }
        getSystemService(NotificationManager.class).notify(platformTag, platformId, builder.build());
        return true;
    }

    /** The web app marks its notices in their tags (public/service-worker.js); only a ringing call has buttons. */
    private static String channelFor(String tag, Notification notification) {
        if (tag.contains("~quiet")) return Channels.QUIET;
        return tag.contains("call-") && notification.actions != null && notification.actions.length > 1 ? Channels.CALLS : Channels.MESSAGES;
    }

    /** Asked with the browser's own channel name, which this app does not use. */
    @Override
    public boolean onAreNotificationsEnabled(@NonNull String channelName) {
        return NotificationManagerCompat.from(this).areNotificationsEnabled();
    }
}
