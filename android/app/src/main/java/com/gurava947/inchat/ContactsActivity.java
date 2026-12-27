package com.gurava947.inchat;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.ContactsContract.CommonDataKinds.Email;
import android.provider.ContactsContract.CommonDataKinds.Phone;
import android.provider.Settings;
import android.util.Base64;

import java.nio.charset.StandardCharsets;
import java.util.LinkedHashSet;
import java.util.Set;

/**
 * Opened by INChat through inchat://contacts, after the person agreed there. A web page cannot read the address book, so this
 * reads the numbers and email addresses (no names) and hands them to INChat's own page, behind the # of its address: that part
 * is never sent to a server by the browser. Any other page that opens this link gets nothing back, and INChat's page only
 * takes contacts that it asked for (src/utils/contacts.ts).
 */
public class ContactsActivity extends Activity {
    private static final String HOME = "https://barth-in-chat-app.vercel.app/?open=contacts#contacts=";
    private static final int MOST = 5000;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (checkSelfPermission(Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED) read();
        else if (state == null) requestPermissions(new String[] {Manifest.permission.READ_CONTACTS}, 1);
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(request, permissions, results);
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            read();
            return;
        }
        goBack("no");
        // Refused for good: the phone does not ask again, only its settings can change it.
        if (results.length > 0 && !shouldShowRequestPermissionRationale(Manifest.permission.READ_CONTACTS)
                && getPreferences(MODE_PRIVATE).getBoolean("refused", false)) {
            startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
        }
        getPreferences(MODE_PRIVATE).edit().putBoolean("refused", true).apply();
    }

    private void read() {
        new Thread(() -> {
            Set<String> found = new LinkedHashSet<>();
            collect(Phone.CONTENT_URI, Phone.NUMBER, true, found);
            collect(Email.CONTENT_URI, Email.ADDRESS, false, found);
            byte[] words = String.join("\n", found).getBytes(StandardCharsets.UTF_8);
            String packed = Base64.encodeToString(words, Base64.URL_SAFE | Base64.NO_WRAP | Base64.NO_PADDING);
            runOnUiThread(() -> goBack(packed));
        }).start();
    }

    private void collect(Uri table, String column, boolean number, Set<String> found) {
        try (Cursor rows = getContentResolver().query(table, new String[] {column}, null, null, null)) {
            while (rows != null && rows.moveToNext() && found.size() < MOST) {
                String value = rows.getString(0);
                if (value == null) continue;
                value = number ? value.replaceAll("[^0-9]", "") : value.trim();
                if (value.length() >= 6 && value.length() <= 254) found.add(value);
            }
        } catch (RuntimeException unreadable) {
            // A phone without an address book: nothing is found.
        }
    }

    private void goBack(String contacts) {
        if (isFinishing() || isDestroyed()) return;
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(HOME + contacts), this, StartActivity.class));
        finish();
    }
}
