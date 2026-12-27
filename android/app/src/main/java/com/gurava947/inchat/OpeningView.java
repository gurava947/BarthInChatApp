package com.gurava947.inchat;

import android.content.Context;
import android.graphics.Color;
import android.view.Gravity;
import android.view.animation.DecelerateInterpolator;
import android.widget.FrameLayout;
import android.widget.ImageView;

/**
 * INChat's logo while Chrome gets ready: it comes in once, in half a second, and rests. index.html goes on with the same
 * logo while the app itself loads. Nothing waits for the move to end.
 */
class OpeningView extends FrameLayout {
    private static final int MOVE_MS = 500;
    /** The same size as in index.html: 76% of the width, at most 340. */
    private static final int LOGO_DP = 340;

    private final ImageView logo;

    OpeningView(Context context) {
        super(context);
        setBackgroundColor(Color.WHITE);
        setContentDescription(getResources().getString(R.string.app_name));
        logo = new ImageView(context);
        logo.setImageResource(R.drawable.opening_mark);
        int size = Math.round(Math.min(LOGO_DP * getResources().getDisplayMetrics().density, getResources().getDisplayMetrics().widthPixels * .76f));
        addView(logo, new LayoutParams(size, size, Gravity.CENTER));
    }

    @Override
    protected void onAttachedToWindow() {
        super.onAttachedToWindow();
        logo.setAlpha(0f);
        logo.setScaleX(.7f);
        logo.setScaleY(.7f);
        logo.setRotation(-10f);
        logo.animate().alpha(1f).scaleX(1f).scaleY(1f).rotation(0f).setDuration(MOVE_MS).setInterpolator(new DecelerateInterpolator(2f));
    }
}
