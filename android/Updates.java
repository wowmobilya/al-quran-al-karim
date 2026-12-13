package com.wowmobilya.tariqaldeen;

import android.Manifest;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;
import org.json.JSONException;
import org.json.JSONObject;

/** Only a verified private copy can be handed to the system installer. */
public final class Updates extends BroadcastReceiver {
    private static final String URL = "https://wowmobilya.github.io/al-quran-al-karim/downloads/Tariq-Al-Deen.apk?v=";
    private static final String DELTA_URL = "https://wowmobilya.github.io/al-quran-al-karim/downloads/Tariq-Al-Deen.delta?v=";
    private static final String CHANNEL = "reader_updates";
    private static final int NOTICE = 41052;
    private static final String FAILURE = "تعذّر تنزيل التحديث أو التحقق منه. أعد المحاولة.";
    private static final String FULL_REQUIRED = "تعذّر استخدام التحديث المختصر. تأكّد من حجم الحزمة الكاملة قبل بدء التنزيل.";
    private static final ExecutorService WORK = Executors.newSingleThreadExecutor();
    // Guarded by Updates.class. At most one refresh and one cancel are pending.
    // Disk, package manager and download service calls run on WORK.
    private static int generation;
    private static int visibleBuild;
    private static long installingUntil;
    private static boolean busy, cancelling, terminal;
    private static boolean receiving;
    private static String snapshot = "{\"state\":\"restoring\"}";
    private static Job verified;

    private static final class Job {
        final String version, sha, filename;
        final int build;
        final long bytes;
        final boolean wifi, alerts, automatic;
        long id;
        private int deltaBytes;
        private String deltaSha;
        boolean compact() { return deltaBytes > 0; }
        long transfer() { return compact() ? deltaBytes : bytes; }
        String url() { return (compact() ? DELTA_URL : URL) + version; }
        void fullSize() { deltaBytes = 0; deltaSha = null; }
        Job fullCopy() throws JSONException {
            return new Job(new JSONObject().put("version", version).put("build", build)
                    .put("bytes", bytes).put("sha256", sha).put("wifiOnly", wifi)
                    .put("alerts", alerts), false, automatic);
        }
        Job(JSONObject value, boolean restored) throws JSONException {
            this(value, restored, false);
        }
        Job(JSONObject value, boolean restored, boolean auto) throws JSONException {
            version = value.getString("version");
            sha = value.getString("sha256").toLowerCase(Locale.ROOT);
            if (!(value.get("build") instanceof Integer) || !(value.get("bytes") instanceof Integer)
                    || !(value.get("wifiOnly") instanceof Boolean)) throw new JSONException("type");
            build = value.getInt("build");
            bytes = value.getLong("bytes");
            wifi = value.getBoolean("wifiOnly");
            alerts = value.optBoolean("alerts", false);
            automatic = auto || (restored && value.optBoolean("automatic", false));
            filename = restored ? value.getString("filename") : "tariq-" + UUID.randomUUID() + ".bin";
            id = restored ? value.getLong("id") : 0;
            if (!version.matches("(?:0|[1-9][0-9]{0,5})(?:\\.(?:0|[1-9][0-9]{0,5})){2}")
                    || !sha.matches("[a-f0-9]{64}") || build < 1 || bytes < 1 || bytes > 256L * 1024 * 1024
                    || !filename.matches("tariq-[0-9a-f-]{36}\\.bin") || id < 0) throw new JSONException("metadata");
            JSONObject slice = value.optJSONObject("delta");
            if (slice != null && slice.opt("format") instanceof Integer && slice.optInt("format") == UpdateSlice.FORMAT
                    && slice.opt("bytes") instanceof Integer && slice.optInt("bytes") > 16
                    && slice.optInt("bytes") <= UpdateSlice.MAX_BYTES && slice.optInt("bytes") < bytes
                    && slice.optString("sha256").matches("[0-9a-f]{64}")) {
                deltaBytes = slice.getInt("bytes");
                deltaSha = slice.getString("sha256");
            } else if (restored && value.has("delta")) throw new JSONException("delta");
        }
        void persist(Context c) throws JSONException, IOException {
            persist(c, null);
        }
        void persist(Context c, String previous) throws JSONException, IOException {
            JSONObject job = new JSONObject().put("version", version).put("build", build)
                    .put("sha256", sha).put("bytes", bytes).put("wifiOnly", wifi)
                    .put("alerts", alerts).put("automatic", automatic).put("filename", filename).put("id", id);
            if (compact()) job.put("delta", new JSONObject().put("format", UpdateSlice.FORMAT)
                    .put("bytes", deltaBytes).put("sha256", deltaSha));
            SharedPreferences.Editor edit = prefs(c).edit().putString("job", job.toString());
            if (previous != null) edit.putString("previous", previous);
            if (!edit.commit()) throw new IOException();
        }
    }

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("reader_update", Context.MODE_PRIVATE);
    }

    private static String result(String state, Job job, long received, String message) {
        try {
            JSONObject value = new JSONObject().put("state", state);
            if (job != null) value.put("version", job.version).put("build", job.build)
                    .put("total", job.transfer()).put("received", Math.max(0L, Math.min(job.transfer(), received)))
                    .put("compact", job.compact()).put("packageBytes", job.bytes)
                    .put("wifiOnly", job.wifi);
            if (message != null) value.put("message", message);
            return value.toString();
        } catch (JSONException impossible) { return "{\"state\":\"failed\"}"; }
    }

    static synchronized String command(Reader activity, String command, String payload) {
        Context app = activity.getApplicationContext();
        if ("install".equals(command)) {
            if (verified == null || !terminal) return snapshot;
            String state;
            try { state = UpdatePackage.install(activity, UpdatePackage.file(app)); }
            catch (RuntimeException e) { state = "failed"; }
            if ("installing".equals(state) || "permission".equals(state))
                installingUntil = SystemClock.elapsedRealtime() + 10 * 60_000L;
            return result(state, verified, verified.bytes, "failed".equals(state) ? "تعذّر فتح مثبّت التطبيقات." : null);
        }
        if ("cancel".equals(command)) {
            if (cancelling) return snapshot;
            if (visibleBuild > 0) prefs(app).edit().putInt("skipped", visibleBuild).apply();
            UpdatePackage.revoke();
            installingUntil = 0;
            cancelling = true;
            verified = null;
            snapshot = result("cancelled", null, 0, null);
            schedule(app, null, true);
        } else if ("download".equals(command)) {
            if (busy || SystemClock.elapsedRealtime() < installingUntil) return snapshot;
            Job request;
            try {
                if (payload == null || payload.length() > 1024) throw new JSONException("size");
                request = new Job(new JSONObject(payload), false);
            } catch (JSONException e) {
                return result("failed", null, 0, "بيانات التحديث غير صالحة.");
            }
            snapshot = result("queued", request, 0, null);
            visibleBuild = request.build;
            schedule(app, request, false);
        } else if ("status".equals(command) && !busy && !terminal) {
            schedule(app, null, false);
        }
        return snapshot;
    }

    // Serialize background offers with manual controls, verification and the
    // download-complete receiver. No URL or transfer policy comes from the feed.
    static void automatic(Context c, JSONObject manifest, BooleanSupplier allowed, Runnable done) throws JSONException {
        Job request = new Job(manifest.put("wifiOnly", true).put("alerts", true), false, true);
        WORK.execute(() -> {
            try {
                if (request.build <= installed(c) || !allowed.getAsBoolean()) return;
                int ticket;
                synchronized (Updates.class) {
                    if (busy || receiving || SystemClock.elapsedRealtime() < installingUntil
                            || !UpdateCheck.enabled(c) || prefs(c).getInt("skipped", 0) == request.build
                            || (verified != null && verified.build >= request.build)) return;
                    busy = true;
                    terminal = false;
                    visibleBuild = request.build;
                    snapshot = result("queued", request, 0, null);
                    ticket = ++generation;
                }
                run(c, request, false, 0, ticket);
            } catch (PackageManager.NameNotFoundException | RuntimeException ignored) {
                // Network loss or unavailable metadata must not trigger a download.
            } finally { done.run(); }
        });
    }

    static void stopAutomatic(Context c) {
        WORK.execute(() -> {
            try {
                String saved = prefs(c).getString("job", null);
                if (saved == null || (UpdatePackage.file(c).isFile() && !prefs(c).contains("previous"))) return;
                Job job = new Job(new JSONObject(saved), true);
                if (!job.automatic || UpdateCheck.enabled(c)) return;
                int ticket;
                synchronized (Updates.class) { ticket = busy ? -1 : generation; }
                if (restorePrevious(c, job, ticket)) return;
                clear(c, job);
                synchronized (Updates.class) {
                    if (!busy) publish(generation, "cancelled", null, 0, null);
                }
            } catch (JSONException ignored) { /* Normal status checks handle malformed metadata. */ }
        });
    }

    @Override public void onReceive(Context context, Intent intent) {
        if (!DownloadManager.ACTION_DOWNLOAD_COMPLETE.equals(intent.getAction())) return;
        long id = intent.getLongExtra(DownloadManager.EXTRA_DOWNLOAD_ID, -1);
        if (id <= 0) return;
        synchronized (Updates.class) {
            if (terminal || cancelling || receiving) return;
            receiving = true;
            PendingResult pending = goAsync();
            // An active poll may have observed RUNNING just before this broadcast.
            // Recheck its specific row on the same serial executor.
            int ticket = generation;
            Handler handler = new Handler(Looper.getMainLooper());
            AtomicBoolean finished = new AtomicBoolean();
            Runnable finish = () -> { if (finished.compareAndSet(false, true)) pending.finish(); };
            handler.postDelayed(finish, 8000);
            WORK.execute(() -> {
                try {
                    synchronized (Updates.class) {
                        if (ticket != generation || terminal) return;
                        busy = true;
                    }
                    run(context.getApplicationContext(), null, false, id, ticket);
                } finally {
                    synchronized (Updates.class) { receiving = false; }
                    handler.removeCallbacks(finish);
                    finish.run();
                }
            });
        }
    }

    private static void schedule(Context app, Job request, boolean cancel) {
        int ticket = ++generation;
        busy = true;
        terminal = false;
        WORK.execute(() -> run(app, request, cancel, 0, ticket));
    }

    private static synchronized boolean current(int ticket) { return ticket == generation; }
    private static synchronized void publish(int ticket, String state, Job job, long received, String msg) {
        if (!current(ticket)) return;
        snapshot = result(state, job, received, msg);
        visibleBuild = job == null ? 0 : job.build;
        terminal = !"queued".equals(state) && !"downloading".equals(state) && !"verifying".equals(state);
        verified = "ready".equals(state) ? job : null;
    }

    @SuppressWarnings("deprecation")
    private static long installed(Context c) throws PackageManager.NameNotFoundException {
        PackageInfo info = c.getPackageManager().getPackageInfo(c.getPackageName(), 0);
        return Build.VERSION.SDK_INT >= 28 ? info.getLongVersionCode() : info.versionCode;
    }

    // The random app-specific destination also closes the small process-death
    // window between DownloadManager.enqueue and saving its numeric ID.
    private static boolean matches(Context c, Cursor row, Job job) {
        long id = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
        if (job.id != 0 && job.id != id) return false;
        String url = row.getString(row.getColumnIndexOrThrow(DownloadManager.COLUMN_URI));
        String path = row.getString(row.getColumnIndexOrThrow(DownloadManager.COLUMN_LOCAL_URI));
        File dir = c.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
        if (!job.url().equals(url)) return false;
        // DownloadProvider may not have allocated a local file while waiting
        // for Wi-Fi. An exact persisted row ID and original URL still bind it.
        if (path == null) return job.id > 0;
        return dir != null && Uri.fromFile(new File(dir, job.filename)).toString().equals(path);
    }

    private static Cursor query(Context c, Job job) {
        DownloadManager.Query query = new DownloadManager.Query();
        if (job.id > 0) query.setFilterById(job.id);
        return c.getSystemService(DownloadManager.class).query(query);
    }

    private static void removeDownload(Context c, Job job) {
        if (job == null) return;
        try (Cursor row = query(c, job)) {
            while (row != null && row.moveToNext()) {
                if (!matches(c, row, job)) continue;
                long id = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
                c.getSystemService(DownloadManager.class).remove(id);
                break;
            }
        } catch (RuntimeException ignored) { /* Never fall back to deleting a public path. */ }
    }

    private static void clear(Context c, Job job) {
        UpdatePackage.revoke();
        removeDownload(c, job);
        UpdatePackage.file(c).delete();
        prefs(c).edit().remove("job").remove("previous").commit();
        try { c.getSystemService(NotificationManager.class).cancel(NOTICE); }
        catch (RuntimeException ignored) { /* Notification service is optional. */ }
    }

    // During replacement the old private APK stays untouched. On failure or
    // cancellation, authenticate it again before offering it to the user.
    private static boolean restorePrevious(Context c, Job pending, int ticket) {
        String saved = prefs(c).getString("previous", null);
        if (saved == null) return false;
        try {
            Job old = new Job(new JSONObject(saved), true);
            UpdatePackage.verify(c, UpdatePackage.file(c), old.build, old.version, old.bytes, old.sha);
            removeDownload(c, pending);
            prefs(c).edit().putString("job", saved).remove("previous").commit();
            publish(ticket, "ready", old, old.bytes, "لا يزال التحديث السابق متاحًا للتثبيت.");
            return true;
        } catch (Exception invalid) { return false; }
    }

    private static void enqueue(Context c, Job job, String previous) throws Exception {
        job.persist(c, previous);
        DownloadManager.Request request = new DownloadManager.Request(Uri.parse(job.url()))
                .setTitle("تحديث طريق الدين " + job.version)
                .setDescription("سيُفحص الملف قبل إتاحة التثبيت.")
                .setMimeType("application/octet-stream")
                .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE)
                .setAllowedOverRoaming(false).setAllowedOverMetered(!job.wifi)
                .setDestinationInExternalFilesDir(c, Environment.DIRECTORY_DOWNLOADS, job.filename);
        if (job.wifi) request.setAllowedNetworkTypes(DownloadManager.Request.NETWORK_WIFI);
        job.id = c.getSystemService(DownloadManager.class).enqueue(request);
        if (job.id <= 0) throw new IOException();
        job.persist(c);
    }

    private static File installedApk(Context c) {
        return new File(c.getApplicationInfo().sourceDir);
    }

    private static void run(Context c, Job request, boolean cancel, long requiredId, int ticket) {
        Job job = null;
        boolean allowFull = false;
        File target = UpdatePackage.file(c);
        File temp = new File(target.getParentFile(), "private-update-check.apk");
        try {
            if (!current(ticket)) return;
            String saved = prefs(c).getString("job", null);
            String previous = prefs(c).getString("previous", null);
            if (saved != null) job = new Job(new JSONObject(saved), true);
            if (requiredId > 0 && (job == null || (job.id > 0 && job.id != requiredId))) return;
            temp.delete();
            if (cancel) {
                if (job != null) prefs(c).edit().putInt("skipped", job.build).apply();
                if (restorePrevious(c, job, ticket)) return;
                clear(c, job);
                publish(ticket, "cancelled", null, 0, null);
                return;
            }
            long installed = installed(c);
            if (job != null && job.build <= installed) { clear(c, job); job = null; previous = null; }
            if (request != null && job != null && request.build > job.build && target.isFile() && previous == null) {
                previous = saved;
                job = null;
            }
            if (request != null && job == null) {
                if (request.build <= installed) {
                    publish(ticket, "failed", null, 0, "هذا الإصدار مثبّت بالفعل أو أقدم من إصدارك.");
                    return;
                }
                UpdatePackage.revoke();
                if (previous == null) target.delete();
                job = request;
                if (job.compact() && (job.sha.equals(prefs(c).getString("skipDelta", ""))
                        || !UpdateSlice.compatible(installedApk(c), job.bytes, job.transfer()))) {
                    job.fullSize();
                    if (!job.wifi) {
                        publish(ticket, "failed", job, 0, FULL_REQUIRED);
                        return;
                    }
                }
                if (!current(ticket)) return;
                enqueue(c, job, previous);
                publish(ticket, "queued", job, 0, null);
                return;
            }
            if (job == null) {
                target.delete();
                publish(ticket, "idle", null, 0, null);
                return;
            }
            if (target.isFile() && previous == null) {
                publish(ticket, "verifying", job, job.bytes, null);
                UpdatePackage.verify(c, target, job.build, job.version, job.bytes, job.sha);
                if (!current(ticket)) return;
                removeDownload(c, job);
                publish(ticket, "ready", job, job.bytes, null);
                return;
            }
            try (Cursor row = query(c, job)) {
                if (row == null) throw new IOException();
                while (row.moveToNext() && !matches(c, row, job)) { /* find the exact destination */ }
                if (row.isAfterLast() || row.getCount() == 0) throw new IOException();
                if (job.id == 0) {
                    job.id = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_ID));
                    job.persist(c);
                }
                if (requiredId > 0 && job.id != requiredId) return;
                int status = row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
                long total = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_TOTAL_SIZE_BYTES));
                long received = row.getLong(row.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
                if (status == DownloadManager.STATUS_FAILED) {
                    int reason = row.getInt(row.getColumnIndexOrThrow(DownloadManager.COLUMN_REASON));
                    allowFull = reason == 404 || reason == 410 || reason == 416;
                    throw new IOException();
                }
                if (received > job.transfer() || total > job.transfer()) throw new IOException();
                if (status != DownloadManager.STATUS_SUCCESSFUL) {
                    boolean running = status == DownloadManager.STATUS_RUNNING;
                    String waiting = job.wifi ? "بانتظار شبكة واي فاي متاحة." : "بانتظار اتصال متاح.";
                    publish(ticket, running ? "downloading" : "queued", job, received, running ? null : waiting);
                    return;
                }
            }
            publish(ticket, "verifying", job, job.bytes, null);
            DownloadManager manager = c.getSystemService(DownloadManager.class);
            try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(manager.openDownloadedFile(job.id));
                 FileOutputStream out = new FileOutputStream(temp)) {
                if (job.compact()) {
                    UpdateSlice.join(installedApk(c), job.bytes, job.deltaBytes, job.deltaSha, in, out,
                            () -> current(ticket));
                } else {
                    byte[] buffer = new byte[131072];
                    long count = 0;
                    int n;
                    while ((n = in.read(buffer)) != -1) {
                        if (!current(ticket)) return;
                        count += n;
                        if (count > job.bytes) throw new IOException();
                        out.write(buffer, 0, n);
                    }
                    if (count != job.bytes) throw new IOException();
                }
                out.getFD().sync();
            }
            UpdatePackage.verify(c, temp, job.build, job.version, job.bytes, job.sha);
            allowFull = false;
            if (!current(ticket)) return;
            Files.move(temp.toPath(), target.toPath(), StandardCopyOption.ATOMIC_MOVE, StandardCopyOption.REPLACE_EXISTING);
            prefs(c).edit().remove("previous").commit();
            removeDownload(c, job);
            if (!current(ticket)) return;
            publish(ticket, "ready", job, job.bytes, null);
            notifyReady(c, job);
        } catch (Exception e) {
            if (current(ticket)) {
                // A missing slice or changed source must never produce an install.
                // Only unmetered Wi-Fi can automatically fall back to a full transfer.
                allowFull |= e instanceof UpdateSlice.InvalidSlice || e instanceof UpdatePackage.HashMismatch;
                if (allowFull && job != null && job.compact()) {
                    prefs(c).edit().putString("skipDelta", job.sha).apply();
                    if (job.wifi && (!job.automatic || UpdateCheck.enabled(c))) {
                        try {
                            temp.delete();
                            removeDownload(c, job);
                            if (!current(ticket)) return;
                            job = job.fullCopy();
                            enqueue(c, job, null);
                            publish(ticket, "queued", job, 0, "جارٍ تنزيل الحزمة الكاملة عبر واي فاي.");
                            return;
                        } catch (Exception failed) { /* Preserve the last verified file if possible. */ }
                    }
                }
                if (restorePrevious(c, job, ticket)) return;
                clear(c, job);
                if (allowFull && job != null && job.compact()) {
                    job.fullSize();
                    publish(ticket, "failed", job, 0, FULL_REQUIRED);
                } else publish(ticket, "failed", job, 0, FAILURE);
            }
        } finally {
            temp.delete();
            synchronized (Updates.class) {
                if (current(ticket)) { busy = false; cancelling = false; }
            }
        }
    }

    static boolean canNotify(Context c) {
        try {
            if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED) return false;
            NotificationManager notifications = c.getSystemService(NotificationManager.class);
            NotificationChannel channel = notifications.getNotificationChannel(CHANNEL);
            return notifications.areNotificationsEnabled() &&
                    (channel == null || channel.getImportance() != NotificationManager.IMPORTANCE_NONE);
        } catch (RuntimeException unavailable) { return false; }
    }

    private static void notifyReady(Context c, Job job) {
        if (!job.alerts || (job.automatic && !UpdateCheck.enabled(c)) || !canNotify(c)) return;
        try {
            NotificationManager notifications = c.getSystemService(NotificationManager.class);
            notifications.createNotificationChannel(new NotificationChannel(CHANNEL, "تحديثات التطبيق", NotificationManager.IMPORTANCE_DEFAULT));
            Intent reader = new Intent(c, Reader.class).setAction("com.wowmobilya.tariqaldeen.OPEN_UPDATE")
                    .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            PendingIntent open = PendingIntent.getActivity(c, NOTICE, reader, PendingIntent.FLAG_IMMUTABLE);
            notifications.notify(NOTICE, new Notification.Builder(c, CHANNEL)
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setContentTitle("تحديث طريق الدين " + job.version + " جاهز")
                    .setContentText("فُحص الملف. افتح التطبيق لمتابعة التثبيت.")
                    .setAutoCancel(true).setContentIntent(open).build());
        } catch (RuntimeException ignored) { /* Status remains ready without notifications. */ }
    }
}
