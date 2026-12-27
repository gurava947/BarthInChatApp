package com.gurava947.inchat;

import android.content.Intent;
import android.os.Bundle;

import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Opens INChat full screen. The very first time, the phone's permissions come before it. */
public class StartActivity extends LauncherActivity {
    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (!SetupActivity.isDone(this) && !isFinishing()) {
            startActivity(new Intent(this, SetupActivity.class));
            finish();
        }
    }

    @Override
    protected boolean shouldLaunchImmediately() {
        return SetupActivity.isDone(this);
    }
}
