package com.gurava947.inchat;

import android.app.Notification;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.service.notification.StatusBarNotification;

/** The Mute button of a ringing call: the notice stays, with its Accept and Decline, but it is quiet from now on. */
public class MuteRingReceiver extends BroadcastReceiver {
    static final String TAG = "tag";
    static final String ID = "id";

    @Override
    public void onReceive(Context context, Intent intent) {
        String tag = intent.getStringExtra(TAG);
        int id = intent.getIntExtra(ID, 0);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        for (StatusBarNotification shown : manager.getActiveNotifications()) {
            if (shown.getId() != id || tag == null || !tag.equals(shown.getTag())) continue;
            Notification.Builder quiet = Notification.Builder.recoverBuilder(context, shown.getNotification());
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) quiet.setChannelId(Channels.QUIET);
            else quiet.setSound(null).setVibrate(null);
            Notification notification = quiet.build();
            notification.flags &= ~Notification.FLAG_INSISTENT;
            notification.actions = NoticeService.withoutMute(context, notification.actions);
            // A notice that is only updated may keep its old sound, so it is taken away first.
            manager.cancel(tag, id);
            manager.notify(tag, id, notification);
            return;
        }
    }
}
