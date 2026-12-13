package com.wowmobilya.tariqaldeen;

import android.content.ClipData;
import android.content.ContentProvider;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.Build;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.OpenableColumns;
import android.provider.Settings;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileNotFoundException;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.UUID;

/** Only the verified APK may leave private storage, only for an explicit install. */
public final class UpdatePackage extends ContentProvider {
    private static final String CERT = "4041265c6515ccd9ee58f239bc387c99dba7954a40ee720bfeb476f3a139e8f9";
    private static final String TYPE = "application/vnd.android.package-archive";
    private static final String NAME = "Tariq-Al-Deen.apk";
    private static Uri shared;
    private static long expires;
    static final class HashMismatch extends SecurityException {
        private static final long serialVersionUID = 1L;
    }

    static File file(Context c) {
        return new File(c.getFilesDir(), "verified-update.apk");
    }

    private static String hex(byte[] hash) {
        StringBuilder result = new StringBuilder(hash.length * 2);
        for (byte b : hash) {
            result.append(Character.forDigit((b >>> 4) & 15, 16));
            result.append(Character.forDigit(b & 15, 16));
        }
        return result.toString();
    }

    @SuppressWarnings("deprecation") // API 26 and 27 do not expose SigningInfo.
    private static boolean signedByRelease(PackageInfo info) throws Exception {
        if (info == null) return false;
        Signature[] signers = Build.VERSION.SDK_INT >= 28 ?
                (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()) : info.signatures;
        return signers != null && signers.length == 1 &&
                CERT.equals(hex(MessageDigest.getInstance("SHA-256").digest(signers[0].toByteArray())));
    }

    @SuppressWarnings("deprecation")
    private static long code(PackageInfo info) {
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    @SuppressWarnings("deprecation")
    static void verify(Context c, File apk, int build, String version, long bytes, String sha256) throws Exception {
        if (bytes <= 0 || bytes > 256L * 1024 * 1024 || !apk.isFile() || apk.length() != bytes)
            throw new SecurityException("APK length");
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (FileInputStream input = new FileInputStream(apk)) {
            byte[] buffer = new byte[65536];
            int n;
            while ((n = input.read(buffer)) != -1) digest.update(buffer, 0, n);
        }
        if (!hex(digest.digest()).equalsIgnoreCase(sha256)) throw new HashMismatch();
        int flags = Build.VERSION.SDK_INT >= 28 ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageManager pm = c.getPackageManager();
        PackageInfo local = pm.getPackageInfo(c.getPackageName(), flags);
        PackageInfo next = pm.getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        if (next == null || !c.getPackageName().equals(next.packageName) ||
                code(next) != build || code(local) >= build || !version.equals(next.versionName) ||
                !signedByRelease(local) || !signedByRelease(next))
            throw new SecurityException("APK identity");
    }

    static synchronized void revoke() {
        shared = null;
        expires = 0;
    }

    static synchronized String install(Reader activity, File verifiedFile) {
        revoke();
        if (!file(activity).equals(verifiedFile) || !verifiedFile.isFile()) return "failed";
        try {
            if (!activity.getPackageManager().canRequestPackageInstalls()) {
                activity.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.fromParts("package", activity.getPackageName(), null)));
                return "permission";
            }
            shared = new Uri.Builder().scheme("content").authority(activity.getPackageName() + ".update")
                    .appendPath(UUID.randomUUID().toString()).appendPath(NAME).build();
            expires = SystemClock.elapsedRealtime() + 10 * 60_000L;
            Intent intent = new Intent(Intent.ACTION_VIEW).setDataAndType(shared, TYPE)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            intent.setClipData(ClipData.newRawUri(NAME, shared));
            activity.startActivity(intent);
            return "installing";
        } catch (RuntimeException unavailable) {
            revoke();
            return "failed";
        }
    }

    private static synchronized boolean valid(Uri uri) {
        return shared != null && shared.equals(uri) && SystemClock.elapsedRealtime() < expires;
    }

    @Override public boolean onCreate() { return true; }
    @Override public String getType(Uri uri) { return valid(uri) ? TYPE : null; }
    @Override public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        synchronized (UpdatePackage.class) {
            if (!"r".equals(mode) || !valid(uri)) throw new FileNotFoundException();
            return ParcelFileDescriptor.open(file(getContext()), ParcelFileDescriptor.MODE_READ_ONLY);
        }
    }
    @Override public Cursor query(Uri uri, String[] projection, String selection, String[] args, String sort) {
        if (!valid(uri)) throw new SecurityException();
        String[] cols = projection == null ? new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE} : projection;
        ArrayList<String> names = new ArrayList<>();
        ArrayList<Object> values = new ArrayList<>();
        for (String key : cols) {
            if (OpenableColumns.DISPLAY_NAME.equals(key)) values.add(NAME);
            else if (OpenableColumns.SIZE.equals(key)) values.add(file(getContext()).length());
            else continue;
            names.add(key);
        }
        MatrixCursor cursor = new MatrixCursor(names.toArray(new String[0]), 1);
        cursor.addRow(values);
        return cursor;
    }
    @Override public Uri insert(Uri uri, ContentValues values) { throw new UnsupportedOperationException(); }
    @Override public int update(Uri uri, ContentValues v, String s, String[] a) { throw new UnsupportedOperationException(); }
    @Override public int delete(Uri uri, String s, String[] a) { throw new UnsupportedOperationException(); }
}
