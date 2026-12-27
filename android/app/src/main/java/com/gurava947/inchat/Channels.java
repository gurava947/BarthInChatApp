package com.gurava947.inchat;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;

/** The kinds of notifications in the phone's settings. A person can change the sound of each, or silence it. */
final class Channels {
    // A channel's sound is fixed once it exists: to ship another one, give the channel a new id.
    static final String MESSAGES = "messages_1";
    static final String QUIET = "quiet_1";
    static final String CALLS = "calls_1";

    private Channels() {}

    static void create(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = context.getSystemService(NotificationManager.class);

        NotificationChannel messages = new NotificationChannel(MESSAGES, context.getString(R.string.channel_messages), NotificationManager.IMPORTANCE_HIGH);
        messages.setSound(messageSound(context), new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        messages.enableVibration(true);
        messages.setVibrationPattern(new long[] {0, 120, 60, 120});
        messages.enableLights(true);
        manager.createNotificationChannel(messages);

        NotificationChannel calls = new NotificationChannel(CALLS, context.getString(R.string.channel_calls), NotificationManager.IMPORTANCE_HIGH);
        calls.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE), new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build());
        calls.enableVibration(true);
        calls.setVibrationPattern(new long[] {0, 400, 200, 400, 200, 400});
        manager.createNotificationChannel(calls);

        manager.createNotificationChannel(new NotificationChannel(QUIET, context.getString(R.string.channel_quiet), NotificationManager.IMPORTANCE_LOW));
    }

    static Uri messageSound(Context context) {
        return Uri.parse("android.resource://" + context.getPackageName() + "/" + R.raw.message);
    }
}
