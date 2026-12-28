package com.gurava947.inchat;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.net.Uri;
import android.os.Build;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationManagerCompat;

import com.google.androidbrowserhelper.trusted.DelegationService;

import java.util.ArrayList;
import java.util.List;

/** The browser receives INChat's pushes and hands each notification to this service, which shows it with the app's own sound. */
public class NoticeService extends DelegationService {
    /** In the tag of a call that rings while INChat itself is on the screen (src/utils/callSounds.ts). */
    private static final String OPEN = "~open";
    /** As long as the server lets a call ring. */
    private static final long RING_MS = 90_000;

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
            builder.setSound(isRinging(platformTag, notification) ? Channels.ringtone() : Channels.messageSound(this)).setPriority(Notification.PRIORITY_HIGH);
        }
        boolean rings = isRinging(platformTag, notification);
        if (rings) {
            // Like a phone call: it goes on until it is answered, muted or over; at the latest when the call itself gives up.
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) builder.setTimeoutAfter(RING_MS);
            if (!platformTag.contains(OPEN)) builder.addAction(muteAction(platformTag, platformId));
        }
        Notification ready = builder.build();
        if (rings) ready.flags |= Notification.FLAG_INSISTENT;
        getSystemService(NotificationManager.class).notify(platformTag, platformId, ready);
        return true;
    }

    /** The web app marks its notices in their tags (public/service-worker.js); only a ringing call has buttons. */
    private static String channelFor(String tag, Notification notification) {
        if (tag.contains("~quiet")) return Channels.QUIET;
        if (!isRinging(tag, notification)) return Channels.MESSAGES;
        return tag.contains(OPEN) ? Channels.CALLS_OPEN : Channels.CALLS;
    }

    private static boolean isRinging(String tag, Notification notification) {
        if (!tag.contains("call-") || tag.contains("~quiet")) return false;
        return tag.contains(OPEN) || (notification.actions != null && notification.actions.length > 1);
    }

    private Notification.Action muteAction(String tag, int id) {
        // The address makes each call's button its own; without it a second call would reuse the first one's.
        Intent mute = new Intent(this, MuteRingReceiver.class).setData(Uri.fromParts("inchat-mute", tag, String.valueOf(id)))
                .putExtra(MuteRingReceiver.TAG, tag).putExtra(MuteRingReceiver.ID, id);
        PendingIntent press = PendingIntent.getBroadcast(this, 0, mute, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Action.Builder(Icon.createWithResource(this, R.drawable.ic_notice), getString(R.string.mute_ring), press).build();
    }

    static Notification.Action[] withoutMute(Context context, Notification.Action[] actions) {
        if (actions == null) return null;
        String mute = context.getString(R.string.mute_ring);
        List<Notification.Action> kept = new ArrayList<>();
        for (Notification.Action action : actions) if (!mute.contentEquals(action.title)) kept.add(action);
        return kept.toArray(new Notification.Action[0]);
    }

    /** Asked with the browser's own channel name, which this app does not use. */
    @Override
    public boolean onAreNotificationsEnabled(@NonNull String channelName) {
        return NotificationManagerCompat.from(this).areNotificationsEnabled();
    }
}
