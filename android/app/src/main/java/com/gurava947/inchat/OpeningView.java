package com.gurava947.inchat;

import android.content.Context;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.LinearGradient;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.RadialGradient;
import android.graphics.RectF;
import android.graphics.Shader;
import android.graphics.Typeface;
import android.os.Build;
import android.os.SystemClock;
import android.view.SurfaceHolder;
import android.view.SurfaceView;

/**
 * INChat's logo at work while Chrome gets ready, for as long as that takes. index.html shows the same picture
 * (#app-splash) while the app itself loads: change both.
 *
 * It draws on a thread of its own, because the page's thread stands still while Chrome answers.
 */
class OpeningView extends SurfaceView implements SurfaceHolder.Callback, Runnable {
    /** One round of the logo: lens flash, shields, shine. */
    private static final float ROUND = 5f;
    /** Sizes below are those of the logo's picture, 545 wide. */
    private static final float LOGO = 545f;
    private static final int[] SAFFRON = {0xFFFFC88F, 0xFFFFB066, 0xFFFF9933, 0xFFF57F17};
    private static final int[] GREEN = {0xFFA9DB93, 0xFF6CBF56, 0xFF2F9C3C, 0xFF138808};
    private static final float[] LENGTH = {1.5f, 1.2f, 1.7f, 1.3f};
    private static final float[] SECONDS = {9f, 7f, 8f, 6f};
    private static final float[][] SPARKS = {
        {452, 60, 26, -34, 0xFF2F7FD0}, {486, 78, 40, -8, 0xFFF58A2A}, {505, 160, 30, 22, 0xFF5CB531}, {462, 24, 20, -26, 0xFF58B7F0},
        {30, 262, -26, 14, 0xFF58B7F0}, {34, 338, -28, 20, 0xFFF58A2A}, {86, 384, -22, 26, 0xFF2F7FD0}, {492, 210, 28, 24, 0xFF5CB531},
    };

    private final Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint cut = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
    private final Paint words = new Paint(Paint.ANTI_ALIAS_FLAG);
    private final Bitmap mark;
    private final Bitmap name;
    private final String made;
    private final Path blades = new Path();
    private final Path shield = new Path();
    private final Path[] cloth = new Path[8];
    private final Shader[] folds = new Shader[4];
    private final long start = SystemClock.uptimeMillis();
    private Shader roll;
    private float width;
    private float height;
    private volatile boolean running;
    private Thread thread;

    OpeningView(Context context) {
        super(context);
        BitmapFactory.Options same = new BitmapFactory.Options();
        same.inScaled = false;
        mark = BitmapFactory.decodeResource(getResources(), R.drawable.open_mark, same);
        name = BitmapFactory.decodeResource(getResources(), R.drawable.open_word, same);
        made = getResources().getString(R.string.made_in_india);
        cut.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.DST_IN));
        words.setColor(0xFF5B6475);
        words.setTypeface(Typeface.create("sans-serif-medium", Typeface.NORMAL));
        words.setTextAlign(Paint.Align.CENTER);
        blades.addCircle(152, 138, 44, Path.Direction.CW);
        shield.moveTo(0, -1);
        shield.cubicTo(.3f, -.8f, .6f, -.7f, .85f, -.68f);
        shield.cubicTo(.9f, .1f, .6f, .7f, 0, 1);
        shield.cubicTo(-.6f, .7f, -.9f, .1f, -.85f, -.68f);
        shield.cubicTo(-.6f, -.7f, -.3f, -.8f, 0, -1);
        shield.close();
        // White until the first picture is there; the surface behind it would show as a black hole.
        setBackgroundColor(Color.WHITE);
        setContentDescription(getResources().getString(R.string.app_name));
        getHolder().addCallback(this);
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) {
    }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int newWidth, int newHeight) {
        stop();
        measureCloth(newWidth, newHeight);
        running = true;
        thread = new Thread(this, "opening");
        thread.start();
    }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        stop();
    }

    private void stop() {
        running = false;
        if (thread == null) return;
        try {
            thread.join();
        } catch (InterruptedException stopped) {
            Thread.currentThread().interrupt();
        }
        thread = null;
    }

    @Override
    public void run() {
        SurfaceHolder holder = getHolder();
        boolean first = true;
        while (running) {
            Canvas canvas = null;
            try {
                canvas = Build.VERSION.SDK_INT >= 26 ? holder.lockHardwareCanvas() : holder.lockCanvas();
                if (canvas == null) return;
                paint(canvas, (SystemClock.uptimeMillis() - start) / 1000f);
            } catch (IllegalStateException gone) {
                return;
            } finally {
                if (canvas != null) holder.unlockCanvasAndPost(canvas);
            }
            if (first) post(() -> setBackground(null));
            first = false;
        }
    }

    /** The edges of the cloth, drawn once and then only moved: a wave that repeats can slide for ever. */
    private void measureCloth(int newWidth, int newHeight) {
        width = newWidth;
        height = newHeight;
        for (int layer = 0; layer < 4; layer++) {
            float length = width * LENGTH[layer];
            float depth = height * (.235f - .05f * layer);
            float swing = height * .024f;
            for (int side = 0; side < 2; side++) {
                Path path = new Path();
                path.moveTo(0, -height * .1f);
                for (int step = 0; step <= 96; step++) {
                    float x = (width + length) * step / 96;
                    double turn = 2 * Math.PI * x / length + layer * 1.7 + side * 2.4;
                    path.lineTo(x, depth + swing * (float) (Math.sin(turn) + .35 * Math.sin(2 * turn + 1)));
                }
                path.lineTo(width + length, -height * .1f);
                path.close();
                cloth[layer + side * 4] = path;
            }
            folds[layer] = new LinearGradient(0, 0, length, height * .06f,
                new int[] {0x00FFFFFF, 0x66FFFFFF, 0x00FFFFFF, 0x0A000000, 0x00FFFFFF, 0x40FFFFFF, 0x00FFFFFF},
                new float[] {0, .16f, .32f, .5f, .66f, .82f, 1}, Shader.TileMode.REPEAT);
        }
        roll = new LinearGradient(0, 0, 0, height * .22f, new int[] {0x00FFFFFF, 0x73FFFFFF, 0x00FFFFFF}, null, Shader.TileMode.CLAMP);
    }

    private void paint(Canvas canvas, float time) {
        canvas.drawColor(Color.WHITE);
        float in = 1 - easeOut(time / 1.1f);
        canvas.save();
        canvas.translate(0, -in * height * .32f);
        paintCloth(canvas, time, 0, SAFFRON);
        canvas.restore();
        canvas.save();
        canvas.translate(0, in * height * .32f);
        canvas.scale(1, -1, 0, height / 2);
        paintCloth(canvas, time, 1, GREEN);
        canvas.restore();

        // A fold that runs through the cloth from top to bottom.
        float down = time % ROUND / 3f;
        if (down < 1) {
            canvas.save();
            canvas.translate(0, height * (1.22f * down - .22f));
            plain(0xFFFFFFFF).setShader(roll);
            canvas.drawRect(0, 0, width, height * .22f, paint);
            canvas.restore();
        }

        float density = getResources().getDisplayMetrics().density;
        float size = Math.min(width * .66f, 300 * density) / LOGO;
        float pop = .55f + .45f * easeOutBack(time / .7f);
        canvas.save();
        canvas.translate(width / 2, height * .47f + (float) Math.sin(time * 1.7) * 3 * density);
        canvas.scale(size, size);
        canvas.save();
        canvas.scale(pop, pop);
        canvas.translate(-LOGO / 2, -273);
        paintMark(canvas, time);
        canvas.restore();
        float word = easeOut((time - .45f) / .6f);
        paint.setShader(null);
        paint.setAlpha((int) (255 * word));
        canvas.drawBitmap(name, null, new RectF(-215, 173 + 24 * (1 - word), 215, 265 + 24 * (1 - word)), paint);
        canvas.restore();

        float line = easeOut((time - .8f) / .6f);
        float below = height * .47f + 265 * size + 30 * density;
        float dash = 18 * density;
        int[] colours = {0xFFF58A2A, 0xFFD5DAE3, 0xFF2F9C3C};
        for (int part = 0; part < 3; part++) {
            plain(colours[part]).setAlpha((int) (255 * line));
            float left = width / 2 + (part - 1.5f) * (dash + 3 * density) + 1.5f * density;
            canvas.drawRoundRect(left, below, left + dash, below + 3 * density, 2 * density, 2 * density, paint);
        }
        words.setTextSize(13 * getResources().getDisplayMetrics().scaledDensity);
        words.setAlpha((int) (255 * line));
        canvas.drawText(made, width / 2, below + 26 * density, words);
    }

    private void paintCloth(Canvas canvas, float time, int side, int[] colours) {
        for (int layer = 0; layer < 4; layer++) {
            float length = width * LENGTH[layer];
            canvas.save();
            canvas.translate(-length * (time / SECONDS[layer] % 1), height * .011f * (float) Math.sin(time * 1.1 + layer + side * 1.6));
            Path path = cloth[layer + side * 4];
            plain(colours[layer]).setAlpha(130 + 40 * layer);
            canvas.drawPath(path, paint);
            plain(0xFFFFFFFF).setShader(folds[layer]);
            canvas.drawPath(path, paint);
            canvas.restore();
        }
    }

    private void paintMark(Canvas canvas, float time) {
        float round = time % ROUND;
        paint.setShader(null);
        paint.setAlpha(255);
        canvas.drawBitmap(mark, 0, 0, paint);

        // The lens turns.
        canvas.save();
        canvas.clipPath(blades);
        canvas.rotate(360 * easeInOut((round - .6f) / 3f), 152, 138);
        canvas.drawBitmap(mark, 0, 0, paint);
        canvas.restore();

        // Light runs over the logo, and only over the logo.
        float shine = (round - 3f) / 1.7f;
        if (shine > 0 && shine < 1) {
            int layer = canvas.saveLayer(0, 0, LOGO, 435, null);
            canvas.save();
            canvas.rotate(24, 0, 240);
            float x = -160 + 900 * easeInOut(shine);
            plain(0xFFFFFFFF).setShader(new LinearGradient(x - 60, 0, x + 60, 0, new int[] {0x00FFFFFF, 0xB3FFFFFF, 0x00FFFFFF}, null, Shader.TileMode.CLAMP));
            canvas.drawRect(x - 60, -400, x + 60, 800, paint);
            canvas.restore();
            canvas.drawBitmap(mark, 0, 0, cut);
            canvas.restoreToCount(layer);
        }

        // Play: rings go out from the button.
        for (int ring = 0; ring < 3; ring++) {
            float age = (time / 2.6f + ring / 3f) % 1;
            plain(0xFF2FAE48).setStyle(Paint.Style.STROKE);
            paint.setStrokeWidth(4);
            paint.setAlpha((int) (140 * Math.min(1, age * 4) * (1 - age)));
            canvas.drawCircle(276, 219, 66 * (.45f + .55f * age), paint);
        }

        // Camera: a flash.
        float flash = (round - .9f) / .7f;
        if (flash > 0 && flash < 1) {
            float radius = 14 + 34 * flash;
            plain(0xFFFFFFFF).setShader(new RadialGradient(361, 132, radius, new int[] {0xFFFFFFFF, 0xE6CFE6FF, 0x00CFE6FF}, new float[] {0, .35f, 1}, Shader.TileMode.CLAMP));
            paint.setAlpha((int) (255 * Math.sin(Math.PI * flash)));
            canvas.drawCircle(361, 132, radius, paint);
        }

        // Security and privacy: both shields light up, one after the other.
        paintShield(canvas, 387, 316, 23, (round - 1.7f) / 1.3f);
        paintShield(canvas, 98, 94, 12, (round - 2.2f) / 1.3f);

        for (int spark = 0; spark < SPARKS.length; spark++) {
            float age = (time / 2.8f + spark * .19f) % 1;
            plain((int) SPARKS[spark][4]).setAlpha((int) (255 * Math.min(1, age * 5) * (1 - age)));
            float x = SPARKS[spark][0] + SPARKS[spark][2] * age;
            float y = SPARKS[spark][1] + SPARKS[spark][3] * age;
            canvas.drawRect(x, y, x + 6, y + 6, paint);
        }
    }

    private void paintShield(Canvas canvas, float x, float y, float size, float age) {
        if (age <= 0 || age >= 1) return;
        canvas.save();
        canvas.translate(x, y);
        canvas.scale(size, size);
        plain(0xFFFFFFFF).setAlpha((int) (170 * Math.sin(Math.PI * age)));
        canvas.drawPath(shield, paint);
        float grow = 1 + 1.1f * easeOut(age);
        canvas.scale(grow, grow);
        plain(0xFFFFFFFF).setStyle(Paint.Style.STROKE);
        paint.setStrokeWidth(3 / size / grow);
        paint.setAlpha((int) (255 * (1 - age)));
        canvas.drawPath(shield, paint);
        canvas.restore();
    }

    private Paint plain(int colour) {
        paint.setShader(null);
        paint.setStyle(Paint.Style.FILL);
        paint.setColor(colour);
        return paint;
    }

    private static float easeOut(float part) {
        float left = 1 - Math.max(0, Math.min(1, part));
        return 1 - left * left * left;
    }

    private static float easeOutBack(float part) {
        float left = Math.max(0, Math.min(1, part)) - 1;
        return 1 + 2.4f * left * left * left + 1.4f * left * left;
    }

    private static float easeInOut(float part) {
        float at = Math.max(0, Math.min(1, part));
        return at * at * (3 - 2 * at);
    }
}
