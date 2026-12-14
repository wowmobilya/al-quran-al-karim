package com.wowmobilya.tilawalive;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Opt-in, best-effort polling. The job and notification never contain room data. */
public final class RoomAlerts extends JobService {
    static final String OPEN = "com.wowmobilya.tilawalive.OPEN_REQUESTS";
    private static final String CHANNEL = "room-requests";
    private static final String ENDPOINT =
        "https://sldthbnigivpsqixccah.supabase.co/functions/v1/tilawa-rooms";
    private static final int JOB = 41271;
    private static final long PERIOD = 15 * 60 * 1000L;
    // Mutated on the main thread. Invalidate in-flight responses on subscription changes.
    private static volatile long revision;
    private volatile JobParameters running;
    private final Handler main = new Handler(Looper.getMainLooper());

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences(CHANNEL, Context.MODE_PRIVATE);
    }

    static boolean configured(Context c) {
        return prefs(c).contains("tokens");
    }

    static String tokens(JSONArray raw) throws JSONException {
        if (raw.length() > 30) throw new JSONException("Invalid count");
        JSONArray clean = new JSONArray();
        for (int i = 0; i < raw.length(); i++) {
            Object token = raw.get(i);
            if (!(token instanceof String) || !((String) token).matches("[0-9a-f]{64}"))
                throw new JSONException("Invalid token");
            clean.put(token);
        }
        return clean.toString();
    }

    private static boolean permitted(Context c) {
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        NotificationChannel channel = manager.getNotificationChannel(CHANNEL);
        return manager.areNotificationsEnabled() && channel != null &&
                channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static String disable(Context c) {
        revision++;
        prefs(c).edit().clear().apply();
        try {
            c.getSystemService(JobScheduler.class).cancel(JOB);
            c.getSystemService(NotificationManager.class).cancel(JOB);
            return "disabled";
        } catch (RuntimeException unavailable) {
            return "failed";
        }
    }

    static String enable(Context c, String value) {
        if (value == null || "[]".equals(value)) return "failed";
        try {
            NotificationManager manager = c.getSystemService(NotificationManager.class);
            NotificationChannel channel = new NotificationChannel(CHANNEL,
                    "طلبات الانضمام إلى الحلقات", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(channel);
            if (!permitted(c)) return disable(c);
            JobScheduler jobs = c.getSystemService(JobScheduler.class);
            if (jobs.getPendingJob(JOB) == null) {
                JobInfo check = new JobInfo.Builder(JOB, new ComponentName(c, RoomAlerts.class))
                        .setPersisted(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                        .setPeriodic(PERIOD).build();
                if (jobs.schedule(check) != JobScheduler.RESULT_SUCCESS) return "failed";
            }
            if (!value.equals(prefs(c).getString("tokens", null))) {
                revision++;
                prefs(c).edit().putString("tokens", value).apply();
            }
            return "enabled";
        } catch (RuntimeException unavailable) {
            return "failed";
        }
    }

    private static long poll(String value) throws IOException, JSONException {
        byte[] body = ("{\"action\":\"poll\",\"tokens\":" + tokens(new JSONArray(value)) + "}")
                .getBytes(StandardCharsets.UTF_8);
        HttpsURLConnection connection = (HttpsURLConnection) new URL(ENDPOINT).openConnection();
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setConnectTimeout(7500);
            connection.setReadTimeout(7500);
            connection.setUseCaches(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(body.length);
            try (OutputStream out = connection.getOutputStream()) { out.write(body); }
            if (connection.getResponseCode() != 200) return -1;
            try (InputStream in = connection.getInputStream()) {
                ByteArrayOutputStream data = new ByteArrayOutputStream();
                byte[] buffer = new byte[512];
                for (int n; (n = in.read(buffer)) != -1;) {
                    if (data.size() + n > 2048) return -1;
                    data.write(buffer, 0, n);
                }
                JSONObject answer = new JSONObject(data.toString("UTF-8"));
                Object stamp = answer.opt("stamp");
                if (!"ok".equals(answer.opt("status")) || !(stamp instanceof Number)) return -1;
                long ms = ((Number) stamp).longValue();
                return ms >= 0 && ms <= 9999999999999L ? ms : -1;
            }
        } finally {
            connection.disconnect();
        }
    }

    private void deliver(long stamp) {
        if (stamp < 0 || !permitted(this)) return;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (stamp == 0) { manager.cancel(JOB); return; }
        if (stamp <= prefs(this).getLong("last", 0)) return;
        Intent intent = new Intent(this, Reader.class).setAction(OPEN)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
                        Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(this, JOB, intent, PendingIntent.FLAG_IMMUTABLE);
        manager.notify(JOB, new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("طلب انضمام جديد")
                .setContentText("افتح تلاوة لايف لمراجعة طلبات الانضمام.")
                .setContentIntent(open).setAutoCancel(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE).build());
        prefs(this).edit().putLong("last", stamp).apply();
    }

    @Override public boolean onStartJob(JobParameters params) {
        if (running != null) return false;
        final String value = prefs(this).getString("tokens", null);
        if (value == null || !permitted(this)) {
            disable(this);
            return false;
        }
        final long ticket = revision;
        running = params;
        new Thread(() -> {
            long result = -1;
            try {
                if (running == params && ticket == revision) result = poll(value);
            } catch (IOException | JSONException | RuntimeException unavailable) {
                // Let Android choose the next periodic run. Never log capabilities or responses.
            }
            final long stamp = result;
            main.post(() -> {
                if (running != params) return;
                running = null;
                try {
                    if (ticket == revision && configured(this)) deliver(stamp);
                } catch (RuntimeException unavailable) {
                    // Notification permission may have changed during the network request.
                } finally {
                    jobFinished(params, false);
                }
            });
        }, "TilawaRoomPoll").start();
        return true;
    }

    @Override public boolean onStopJob(JobParameters params) {
        if (running == params) running = null;
        return false;
    }
}
