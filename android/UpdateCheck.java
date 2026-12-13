package com.wowmobilya.tariqaldeen;

import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

/** The scheduler checks metadata only. DownloadManager owns the APK transfer. */
public final class UpdateCheck extends JobService {
    private static final int FIRST = 41053, PERIODIC = 41054, LIMIT = 64 * 1024;
    private static final String MANIFEST = "https://wowmobilya.github.io/al-quran-al-karim/version.json";
    private static final ExecutorService CHECKS = Executors.newSingleThreadExecutor();
    private volatile JobParameters running;

    static boolean enabled(Context context) {
        return Updates.prefs(context).getBoolean("automatic", true);
    }

    static boolean setEnabled(Context context, boolean value) {
        Updates.prefs(context).edit().putBoolean("automatic", value).apply();
        if (!value) Updates.stopAutomatic(context.getApplicationContext());
        ensure(context);
        return value;
    }

    private static JobInfo.Builder job(Context app, int id) {
        JobInfo.Builder builder = new JobInfo.Builder(id, new ComponentName(app, UpdateCheck.class))
                .setPersisted(true);
        if (Build.VERSION.SDK_INT >= 28) {
            builder.setRequiredNetwork(new NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
                    .addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING).build());
        } else builder.setRequiredNetworkType(JobInfo.NETWORK_TYPE_UNMETERED);
        return builder;
    }

    static void ensure(Context context) {
        Context app = context.getApplicationContext();
        CHECKS.execute(() -> {
            try {
                JobScheduler scheduler = app.getSystemService(JobScheduler.class);
                if (!enabled(app)) {
                    scheduler.cancel(FIRST);
                    scheduler.cancel(PERIODIC);
                } else if (scheduler.getPendingJob(PERIODIC) == null) {
                    if (scheduler.schedule(job(app, PERIODIC).setPeriodic(6 * 3600000L, 3600000L).build())
                            == JobScheduler.RESULT_SUCCESS && scheduler.getPendingJob(FIRST) == null) {
                        scheduler.schedule(job(app, FIRST).setMinimumLatency(1L).build());
                    }
                }
            } catch (RuntimeException ignored) { /* Manual checks remain available. */ }
        });
    }

    @SuppressWarnings("deprecation") // Android 8 has no NOT_ROAMING capability.
    private Network wifi(JobParameters params) {
        ConnectivityManager cm = getSystemService(ConnectivityManager.class);
        Network active = cm.getActiveNetwork();
        if (active == null || (Build.VERSION.SDK_INT >= 28 && !active.equals(params.getNetwork()))) return null;
        NetworkCapabilities caps = cm.getNetworkCapabilities(active);
        if (caps == null || !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                || caps.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
                || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
                || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)) return null;
        if (Build.VERSION.SDK_INT >= 28) {
            if (!caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_ROAMING)) return null;
        } else {
            android.net.NetworkInfo info = cm.getNetworkInfo(active);
            if (info == null || info.isRoaming()) return null;
        }
        return active;
    }

    private JSONObject fetch(JobParameters params, Network network) throws Exception {
        String url = MANIFEST + "?check=" + System.currentTimeMillis();
        HttpsURLConnection http = (HttpsURLConnection) network.openConnection(new URL(url));
        long deadline = SystemClock.elapsedRealtime() + 20000L;
        try {
            http.setConnectTimeout(6000);
            http.setReadTimeout(6000);
            http.setInstanceFollowRedirects(false);
            http.setUseCaches(false);
            http.setRequestProperty("Cache-Control", "no-cache");
            http.setRequestProperty("Accept", "application/json");
            if (http.getResponseCode() != 200 || http.getContentLengthLong() > LIMIT) throw new IOException();
            try (InputStream in = http.getInputStream()) {
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                byte[] bytes = new byte[4096];
                int n;
                while ((n = in.read(bytes)) != -1) {
                    if (data.size() + n > LIMIT || running != params || SystemClock.elapsedRealtime() > deadline)
                        throw new IOException();
                    data.write(bytes, 0, n);
                }
                return new JSONObject(new String(data.toByteArray(), StandardCharsets.UTF_8));
            }
        } finally { http.disconnect(); }
    }

    @Override public boolean onStartJob(JobParameters params) {
        if (running != null) return false;
        running = params;
        Handler main = new Handler(Looper.getMainLooper());
        Runnable finish = () -> main.post(() -> {
            if (running != params) return;
            running = null;
            jobFinished(params, false);
        });
        CHECKS.execute(() -> {
            try {
                if (running == params && enabled(this)) {
                    // JobScheduler can dispatch as soon as Wi-Fi connects,
                    // before validation or the change of default network.
                    // Give that transition a short, cancellable grace period
                    // on the worker. Never fetch on the previous network.
                    long deadline = SystemClock.elapsedRealtime() + 12000L;
                    while (running == params && enabled(this) && wifi(params) == null
                            && SystemClock.elapsedRealtime() < deadline) {
                        Thread.sleep(400L);
                    }
                    if (running != params || !enabled(this)) { finish.run(); return; }
                    Network network = wifi(params);
                    if (network != null) {
                        JSONObject manifest = fetch(params, network);
                        Updates.automatic(getApplicationContext(), manifest,
                                () -> running == params && enabled(this) && network.equals(wifi(params)), finish);
                        return;
                    }
                }
            } catch (Exception ignored) { /* A later scheduled check will retry. */ }
            finish.run();
        });
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (running != null && running.getJobId() == params.getJobId()) running = null;
        return false;
    }
}
