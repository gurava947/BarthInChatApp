package com.gurava947.inchat;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.ImageDecoder;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;

import org.json.JSONObject;

import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.ByteBuffer;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;

import javax.crypto.Cipher;
import javax.crypto.spec.IvParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * Shows a view-once photo, opened by INChat's page through inchat://once. The page cannot keep the phone from taking a
 * screenshot; this screen can (FLAG_SECURE), also for screen recordings and the list of recent apps.
 *
 * It brings no address, only a file's id and a pass that opens that file for one minute, and asks INChat's own server for it.
 * In an encrypted chat the file is sealed and its key comes from the page on this phone; the server never has it.
 * The photo lives in memory only and is gone when the screen is left.
 */
public class OnceActivity extends Activity {
    private static final String HOME = "https://barth-in-chat-app.vercel.app/api/media/";
    private static final int MOST_BYTES = 40 * 1024 * 1024;
    private static final int MOST_PIXELS = 2048;
    /** What a hosted server can answer at once; a sealed file is asked for in pieces, as the page does (src/services/sealed.ts). */
    private static final int PIECE = 4 * 1024 * 1024;

    private ImageView photo;
    private ProgressBar waiting;
    private LinearLayout problem;
    private TextView problemText;
    private Button again;
    private int turn;

    /** The pass has run out, or the file is gone: asking again does not help. */
    private static class Gone extends IOException { }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        // Before anything is drawn.
        getWindow().setFlags(WindowManager.LayoutParams.FLAG_SECURE, WindowManager.LayoutParams.FLAG_SECURE);
        // Nothing is kept for a second look, so a screen that the phone brings back has nothing to show.
        if (state != null) { finish(); return; }
        draw();
        load();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        clear();
        draw();
        load();
    }

    @Override
    protected void onStop() {
        super.onStop();
        if (!isChangingConfigurations()) finish();
    }

    @Override
    protected void onDestroy() {
        clear();
        super.onDestroy();
    }

    private void clear() {
        turn += 1;
        if (photo != null) photo.setImageDrawable(null);
    }

    private int dp(int size) { return Math.round(size * getResources().getDisplayMetrics().density); }

    private TextView words(String text, int size, int color) {
        TextView view = new TextView(this);
        view.setText(text);
        view.setTextSize(size);
        view.setTextColor(color);
        return view;
    }

    private void draw() {
        LinearLayout page = new LinearLayout(this);
        page.setOrientation(LinearLayout.VERTICAL);
        page.setBackgroundColor(Color.BLACK);
        page.setOnApplyWindowInsetsListener((view, insets) -> {
            view.setPadding(insets.getSystemWindowInsetLeft(), insets.getSystemWindowInsetTop(), insets.getSystemWindowInsetRight(), insets.getSystemWindowInsetBottom());
            return insets;
        });

        LinearLayout top = new LinearLayout(this);
        top.setGravity(Gravity.CENTER_VERTICAL);
        top.setPadding(dp(18), dp(6), dp(6), dp(6));
        top.addView(words(getString(R.string.once_title), 16, Color.WHITE), new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1));
        Button close = new Button(this, null, android.R.attr.borderlessButtonStyle);
        close.setText(R.string.once_close);
        close.setTextColor(Color.WHITE);
        close.setMinHeight(dp(48));
        close.setOnClickListener((view) -> finish());
        top.addView(close);
        page.addView(top);

        FrameLayout middle = new FrameLayout(this);
        photo = new ImageView(this);
        photo.setScaleType(ImageView.ScaleType.FIT_CENTER);
        photo.setContentDescription(getString(R.string.once_title));
        middle.addView(photo, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        waiting = new ProgressBar(this);
        middle.addView(waiting, new FrameLayout.LayoutParams(dp(44), dp(44), Gravity.CENTER));
        problem = new LinearLayout(this);
        problem.setOrientation(LinearLayout.VERTICAL);
        problem.setGravity(Gravity.CENTER);
        problemText = words("", 16, Color.WHITE);
        problemText.setGravity(Gravity.CENTER);
        problem.addView(problemText);
        again = new Button(this);
        again.setText(R.string.once_again);
        again.setMinHeight(dp(48));
        again.setOnClickListener((view) -> load());
        problem.addView(again, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        middle.addView(problem, new FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.CENTER));
        page.addView(middle, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1));

        String caption = getIntent().getStringExtra("caption");
        if (caption != null && !caption.isEmpty()) {
            TextView under = words(caption.length() > 1000 ? caption.substring(0, 1000) : caption, 16, Color.WHITE);
            under.setGravity(Gravity.CENTER);
            under.setMaxLines(6);
            under.setPadding(dp(18), dp(12), dp(18), 0);
            page.addView(under);
        }
        TextView note = words(getString(R.string.once_note), 13, Color.rgb(168, 173, 180));
        note.setGravity(Gravity.CENTER);
        note.setPadding(dp(18), dp(12), dp(18), dp(16));
        page.addView(note);
        setContentView(page);
    }

    private void load() {
        int mine = ++turn;
        problem.setVisibility(View.GONE);
        waiting.setVisibility(View.VISIBLE);
        Intent asked = getIntent();
        String media = asked.getStringExtra("media");
        String user = asked.getStringExtra("user");
        String pass = asked.getStringExtra("pass");
        String key = asked.getStringExtra("key");
        new Thread(() -> {
            Bitmap picture = null;
            boolean gone = false;
            try {
                if (media == null || user == null || pass == null) throw new Gone();
                Uri address = Uri.parse(HOME).buildUpon().appendPath(media).appendQueryParameter("userId", user).appendQueryParameter("once", pass).build();
                byte[] bytes = key == null
                    ? fetch(address.buildUpon().appendQueryParameter("w", "1080").build().toString(), false)
                    : open(fetch(address.toString(), true), key);
                picture = decode(bytes);
            } catch (Gone late) {
                gone = true;
            } catch (Exception | OutOfMemoryError failed) {
                // Said on the screen below.
            }
            Bitmap ready = picture;
            boolean over = gone;
            runOnUiThread(() -> {
                if (mine != turn || isFinishing() || isDestroyed()) return;
                waiting.setVisibility(View.GONE);
                if (ready != null) { photo.setImageBitmap(ready); return; }
                problemText.setText(over ? R.string.once_gone : R.string.once_failed);
                again.setVisibility(over ? View.GONE : View.VISIBLE);
                problem.setVisibility(View.VISIBLE);
            });
        }).start();
    }

    private static byte[] fetch(String address, boolean inPieces) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        long total = Long.MAX_VALUE;
        while (all.size() < total) {
            HttpURLConnection line = (HttpURLConnection) new URL(address).openConnection();
            try {
                line.setConnectTimeout(15_000);
                line.setReadTimeout(20_000);
                line.setUseCaches(false);
                if (inPieces) line.setRequestProperty("Range", "bytes=" + all.size() + "-" + (all.size() + PIECE - 1));
                int status = line.getResponseCode();
                if (status == 401 || status == 403 || status == 404 || status == 410) throw new Gone();
                if (status != 200 && status != 206) throw new IOException("Answered " + status);
                int before = all.size();
                try (InputStream in = line.getInputStream()) {
                    byte[] part = new byte[64 * 1024];
                    for (int count = in.read(part); count >= 0; count = in.read(part)) {
                        all.write(part, 0, count);
                        if (all.size() > MOST_BYTES) throw new IOException("Too big");
                    }
                }
                String range = line.getHeaderField("Content-Range");
                total = status == 206 && range != null && range.indexOf('/') > 0 ? Long.parseLong(range.substring(range.indexOf('/') + 1).trim()) : all.size();
                if (all.size() == before) break;
            } catch (NumberFormatException odd) {
                throw new IOException(odd);
            } finally {
                line.disconnect();
            }
        }
        return all.toByteArray();
    }

    /** The way the encryption library seals a file: AES-256 in counter mode, with the SHA-256 of the sealed bytes beside the key. */
    private static byte[] open(byte[] sealed, String info) throws GeneralSecurityException, org.json.JSONException {
        JSONObject box = new JSONObject(info);
        byte[] print = Base64.decode(box.getJSONObject("hashes").getString("sha256"), Base64.DEFAULT);
        if (!MessageDigest.isEqual(print, MessageDigest.getInstance("SHA-256").digest(sealed))) throw new GeneralSecurityException("Changed on the way");
        byte[] key = Base64.decode(box.getJSONObject("key").getString("k"), Base64.URL_SAFE);
        Cipher cipher = Cipher.getInstance("AES/CTR/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new IvParameterSpec(Base64.decode(box.getString("iv"), Base64.DEFAULT)));
        return cipher.doFinal(sealed);
    }

    private static Bitmap decode(byte[] bytes) throws IOException {
        if (Build.VERSION.SDK_INT >= 28) {
            return ImageDecoder.decodeBitmap(ImageDecoder.createSource(ByteBuffer.wrap(bytes)), (decoder, info, source) -> {
                int longest = Math.max(info.getSize().getWidth(), info.getSize().getHeight());
                if (longest > MOST_PIXELS) decoder.setTargetSampleSize((longest + MOST_PIXELS - 1) / MOST_PIXELS);
            });
        }
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        int longest = Math.max(options.outWidth, options.outHeight);
        options.inJustDecodeBounds = false;
        for (options.inSampleSize = 1; longest / options.inSampleSize > MOST_PIXELS; ) options.inSampleSize *= 2;
        Bitmap flat = BitmapFactory.decodeByteArray(bytes, 0, bytes.length, options);
        if (flat == null) throw new IOException("Not a picture");
        // Older phones do not turn a photo the way the camera was held.
        int held = new ExifInterface(new ByteArrayInputStream(bytes)).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        int degrees = held == ExifInterface.ORIENTATION_ROTATE_90 ? 90 : held == ExifInterface.ORIENTATION_ROTATE_180 ? 180 : held == ExifInterface.ORIENTATION_ROTATE_270 ? 270 : 0;
        if (degrees == 0) return flat;
        Matrix matrix = new Matrix();
        matrix.postRotate(degrees);
        return Bitmap.createBitmap(flat, 0, 0, flat.getWidth(), flat.getHeight(), matrix, true);
    }
}
