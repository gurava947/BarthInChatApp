package com.gurava947.inchat;

import android.content.Context;
import android.content.res.AssetFileDescriptor;
import android.graphics.Color;
import android.media.MediaPlayer;
import android.view.SurfaceHolder;
import android.view.SurfaceView;

import java.io.IOException;

/**
 * INChat's opening film (tools/opening) while Chrome gets ready, for as long as that takes: the story once, then the
 * round after it again and again. index.html shows the same film while the app itself loads.
 *
 * A film goes on while the page's own thread stands still, which it does when Chrome answers.
 */
class OpeningView extends SurfaceView implements SurfaceHolder.Callback {
    private static final int WIDTH = 720;
    private static final int HEIGHT = 1600;
    private static final int ROUND_FROM_MS = 5_000;

    private MediaPlayer player;

    OpeningView(Context context) {
        super(context);
        // White until the first picture is there; the surface behind it would show as a black hole.
        setBackgroundColor(Color.WHITE);
        setContentDescription(getResources().getString(R.string.app_name));
        getHolder().addCallback(this);
    }

    /** Covers the whole screen, whatever its shape. What is too much hangs over the edges. */
    @Override
    protected void onMeasure(int widthSpec, int heightSpec) {
        float scale = Math.max(MeasureSpec.getSize(widthSpec) / (float) WIDTH, MeasureSpec.getSize(heightSpec) / (float) HEIGHT);
        setMeasuredDimension((int) Math.ceil(WIDTH * scale), (int) Math.ceil(HEIGHT * scale));
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) {
        player = new MediaPlayer();
        player.setOnPreparedListener(MediaPlayer::start);
        player.setOnInfoListener((film, what, extra) -> {
            if (what == MediaPlayer.MEDIA_INFO_VIDEO_RENDERING_START) setBackground(null);
            return false;
        });
        player.setOnCompletionListener((film) -> {
            film.seekTo(ROUND_FROM_MS);
            film.start();
        });
        player.setOnErrorListener((film, what, extra) -> {
            setBackgroundResource(R.drawable.opening_still);
            return true;
        });
        try (AssetFileDescriptor film = getResources().openRawResourceFd(R.raw.opening)) {
            player.setDataSource(film.getFileDescriptor(), film.getStartOffset(), film.getLength());
            player.setDisplay(holder);
            player.prepareAsync();
        } catch (IOException | IllegalStateException broken) {
            setBackgroundResource(R.drawable.opening_still);
        }
    }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
    }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        if (player != null) player.release();
        player = null;
    }
}
