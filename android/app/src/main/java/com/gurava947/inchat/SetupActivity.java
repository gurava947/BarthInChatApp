package com.gurava947.inchat;

import android.Manifest;
import android.app.Activity;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.PowerManager;
import android.provider.Settings;
import android.widget.Button;

import androidx.core.app.NotificationManagerCompat;

/** What a phone wants before it lets messages ring while INChat is closed: notifications, no battery limit, auto start. */
public class SetupActivity extends Activity {
    private static final String STORE = "setup";

    /** Where phone makers keep their auto start switch; there is no common one. The first that opens is used. */
    private static final String[][] AUTO_START = {
        {"com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
        {"com.coloros.safecenter", "com.coloros.safecenter.permission.startup.StartupAppListActivity"},
        {"com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
        {"com.oppo.safe", "com.oppo.safe.permission.startup.StartupAppListActivity"},
        {"com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
        {"com.iqoo.secure", "com.iqoo.secure.ui.phoneoptimize.BgStartUpManager"},
        {"com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"com.hihonor.systemmanager", "com.hihonor.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
        {"com.transsion.phonemanager", "com.itel.autobootmanager.activity.AutoBootMgrActivity"},
        {"com.asus.mobilemanager", "com.asus.mobilemanager.autostart.AutoStartActivity"},
        {"com.samsung.android.lool", "com.samsung.android.sm.battery.ui.BatteryActivity"},
    };

    static boolean isDone(Context context) {
        return context.getSharedPreferences(STORE, MODE_PRIVATE).getBoolean("done", false);
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        Channels.create(this);
        if (onlyAutoStart(getIntent())) {
            openAutoStart();
            finish();
            return;
        }
        setContentView(R.layout.setup);
        findViewById(R.id.notices).setOnClickListener((view) -> askNotices());
        findViewById(R.id.battery).setOnClickListener((view) -> askBattery());
        findViewById(R.id.autostart).setOnClickListener((view) -> openAutoStart());
        findViewById(R.id.sound).setOnClickListener((view) -> openSound());
        findViewById(R.id.done).setOnClickListener((view) -> {
            boolean cameFromChat = isDone(this) && !isTaskRoot();
            getSharedPreferences(STORE, MODE_PRIVATE).edit().putBoolean("done", true).apply();
            // INChat is right behind this page. Opening it once more would pile up the same pages.
            if (cameFromChat) {
                finish();
                return;
            }
            startActivity(new Intent(this, StartActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
            finish();
        });
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (onlyAutoStart(intent)) openAutoStart();
    }

    /** inchat://setup/autostart, from Settings › Permissions in INChat: straight to the phone's own list. */
    private static boolean onlyAutoStart(Intent intent) {
        return intent.getData() != null && "/autostart".equals(intent.getData().getPath());
    }

    @Override
    protected void onResume() {
        super.onResume();
        mark(R.id.notices, NotificationManagerCompat.from(this).areNotificationsEnabled());
        mark(R.id.battery, getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()));
        // Phones do not tell whether auto start is on, so this one is ticked once it has been opened.
        mark(R.id.autostart, getSharedPreferences(STORE, MODE_PRIVATE).getBoolean("autostart", false));
    }

    private void mark(int id, boolean ready) {
        Button button = findViewById(id);
        button.setText(ready ? R.string.ready : R.string.allow);
        button.setAlpha(ready ? 0.55f : 1f);
    }

    private void askNotices() {
        boolean asked = getSharedPreferences(STORE, MODE_PRIVATE).getBoolean("asked", false);
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && (!asked || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS))) {
            getSharedPreferences(STORE, MODE_PRIVATE).edit().putBoolean("asked", true).apply();
            requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 1);
        } else if (Build.VERSION.SDK_INT >= 26) {
            open(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        } else openDetails();
    }

    @SuppressWarnings("BatteryLife")
    private void askBattery() {
        if (getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
        if (!open(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())))) openDetails();
    }

    private void openAutoStart() {
        getSharedPreferences(STORE, MODE_PRIVATE).edit().putBoolean("autostart", true).apply();
        for (String[] place : AUTO_START) {
            if (open(new Intent().setComponent(new ComponentName(place[0], place[1])))) return;
        }
        openDetails();
    }

    private void openSound() {
        if (Build.VERSION.SDK_INT >= 26) {
            open(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, Channels.MESSAGES));
        } else openDetails();
    }

    private void openDetails() {
        open(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }

    private boolean open(Intent intent) {
        try {
            startActivity(intent);
            return true;
        } catch (RuntimeException missing) {
            // Another maker's screen, or one that this phone does not let apps open.
            return false;
        }
    }
}
