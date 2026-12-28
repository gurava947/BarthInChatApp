package com.gurava947.inchat;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.view.Gravity;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.Toast;

import androidx.browser.customtabs.CustomTabsIntent;

import com.google.androidbrowserhelper.trusted.LauncherActivity;
import com.google.androidbrowserhelper.trusted.LauncherActivityMetadata;
import com.google.androidbrowserhelper.trusted.TwaLauncher;

/**
 * Opens INChat full screen. The very first time, the phone's permissions come before it.
 *
 * The browser helper asks Chrome's service for a session and opens INChat when the answer comes, however long that takes.
 * Some phones (Xiaomi and others that limit auto start) do not let one app start another's service after the recent apps
 * were cleared: the answer takes many seconds or never comes. Meanwhile OpeningView shows the logo. It asks once
 * more, and then opens INChat as a browser page, which needs no answer and starts Chrome for the next time.
 */
public class StartActivity extends LauncherActivity {
    private static final long ASK_AGAIN_MS = 8_000;
    private static final long OPEN_ANYWAY_MS = 15_000;

    private final Handler clock = new Handler(Looper.getMainLooper());
    private TwaLauncher launcher;

    @Override
    protected void onCreate(Bundle state) {
        // Without an address the helper closes this page at once while an older one is still around, and nothing opens.
        if (getIntent().getData() == null) setIntent(new Intent(getIntent()).setData(Uri.parse(LauncherActivityMetadata.parse(this).defaultUrl)));
        super.onCreate(state);
        if (!SetupActivity.isDone(this) && !isFinishing()) {
            startActivity(new Intent(this, SetupActivity.class));
            finish();
        }
        if (isFinishing()) return;
        // Drawn from edge to edge, with dark signs in the phone's own bars on the white.
        int bars = View.SYSTEM_UI_FLAG_LAYOUT_STABLE | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR;
        getWindow().getDecorView().setSystemUiVisibility(Build.VERSION.SDK_INT >= 26 ? bars | View.SYSTEM_UI_FLAG_LIGHT_NAVIGATION_BAR : bars);
        setContentView(new OpeningView(this), new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT, Gravity.CENTER));
    }

    @Override
    protected boolean shouldLaunchImmediately() {
        return SetupActivity.isDone(this);
    }

    /** Tells INChat which version of this app it runs in, so that it knows what the app can do (src/utils/callSounds.ts). */
    @Override
    protected Uri getLaunchingUrl() {
        Uri page = super.getLaunchingUrl();
        return page.getQueryParameter("app") != null ? page : page.buildUpon().appendQueryParameter("app", String.valueOf(version())).build();
    }

    private int version() {
        try {
            return getPackageManager().getPackageInfo(getPackageName(), 0).versionCode;
        } catch (PackageManager.NameNotFoundException impossible) {
            return 0;
        }
    }

    @Override
    protected TwaLauncher createTwaLauncher() {
        launcher = super.createTwaLauncher();
        return launcher;
    }

    // While this page is the one in front, INChat has not opened. That is also so after the screen was off for a while.
    @Override
    protected void onResume() {
        super.onResume();
        if (isFinishing() || launcher == null) return;
        clock.postDelayed(this::askAgain, ASK_AGAIN_MS);
        clock.postDelayed(this::openAnyway, OPEN_ANYWAY_MS);
    }

    @Override
    protected void onPause() {
        clock.removeCallbacksAndMessages(null);
        super.onPause();
    }

    // Something opens, so nothing is left to wait for. Without this a late answer and the page below could both open.
    @Override
    public void startActivity(Intent intent, Bundle options) {
        clock.removeCallbacksAndMessages(null);
        super.startActivity(intent, options);
    }

    private void askAgain() {
        Log.w("INChat", "The browser has not answered, asking again");
        // Without this both could open INChat.
        launcher.destroy();
        launchTwa();
    }

    private void openAnyway() {
        Log.w("INChat", "The browser does not answer, opening a page in it");
        String browser = launcher.getProviderPackage();
        launcher.destroy();
        CustomTabsIntent page = new CustomTabsIntent.Builder().setShowTitle(true).setUrlBarHidingEnabled(true).build();
        // Named, because this app itself opens links to INChat.
        page.intent.setPackage(browser == null ? "com.android.chrome" : browser);
        try {
            page.launchUrl(this, getLaunchingUrl());
        } catch (ActivityNotFoundException missing) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
        }
        finish();
    }
}
