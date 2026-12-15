package com.wowmobilya.tilawalive;

import android.Manifest.permission;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import java.lang.ref.WeakReference;

/** The WebView owns WebRTC. This service neither opens devices nor restarts a call. */
public final class RoomAudio extends Service {
    private static final String CHANNEL = "tilawa_room_audio";
    private static final int NOTICE = 18741;
    // Accessed only on the main thread. Never put identity or room info in an Intent.
    private static WeakReference<Reader> owner = new WeakReference<>(null);
    private static int generation;
    private static String wanted;
    private static int active;
    private int running;

    static boolean notifications(Context context) {
        return (Build.VERSION.SDK_INT < 33 || context.checkSelfPermission(permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED)
                && context.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    static boolean ready(Reader reader) {
        return owner.get() == reader && active == generation && active != 0;
    }

    static void release(Reader reader) {
        if (owner.get() != reader) return;
        owner.clear();
        active = 0;
        wanted = null;
        reader.stopService(new Intent(reader, RoomAudio.class));
    }

    static String request(Reader reader, String mode) {
        try {
            if (!notifications(reader)) return "denied";
            NotificationManager manager = reader.getSystemService(NotificationManager.class);
            manager.createNotificationChannel(new NotificationChannel(CHANNEL, "صوت الحلقة",
                    NotificationManager.IMPORTANCE_LOW));
            if (manager.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE)
                return "denied";
            Reader previous = owner.get();
            if (previous != null && previous != reader) return "denied";
            if (previous == reader && mode.equals(wanted)) return ready(reader) ? mode : "pending";
            owner = new WeakReference<>(reader);
            wanted = mode;
            Intent command = new Intent(reader, RoomAudio.class).putExtra("generation", ++generation);
            if (reader.startForegroundService(command) != null) return "pending";
        } catch (RuntimeException unavailable) {
            // Permission and foreground eligibility can change before the start.
        }
        release(reader);
        return "denied";
    }

    private Notification notice(boolean mic) {
        Intent open = new Intent(this, Reader.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK |
                Intent.FLAG_ACTIVITY_REORDER_TO_FRONT | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        Intent stop = new Intent(this, RoomAudio.class).setAction("leave").putExtra("generation", generation);
        Notification.Builder notice = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle("تلاوة لايف")
                .setContentText(mic ? "الميكروفون مفتوح في الحلقة" : "الاستماع إلى الحلقة")
                .setContentIntent(PendingIntent.getActivity(this, NOTICE, open, PendingIntent.FLAG_IMMUTABLE))
                .setOnlyAlertOnce(true).setOngoing(true).setVisibility(Notification.VISIBILITY_PRIVATE)
                .setCategory(Notification.CATEGORY_SERVICE)
                .addAction(new Notification.Action.Builder(null, "مغادرة الحلقة",
                        PendingIntent.getService(this, generation, stop, PendingIntent.FLAG_IMMUTABLE)).build());
        if (Build.VERSION.SDK_INT >= 31)
            notice.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
        return notice.build();
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        Reader reader = owner.get();
        if (reader == null || reader.isDestroyed() || reader.isFinishing() || wanted == null) {
            stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (intent == null || intent.getIntExtra("generation", -1) != generation)
            return START_NOT_STICKY;
        boolean leave = "leave".equals(intent.getAction());
        if (!leave) {
            try {
                boolean mic = "mic".equals(wanted);
                Notification notification = notice(mic);
                if (Build.VERSION.SDK_INT >= 29) {
                    int types = ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK;
                    if (mic && Build.VERSION.SDK_INT >= 30)
                        types |= ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE;
                    startForeground(NOTICE, notification, types);
                } else startForeground(NOTICE, notification);
                running = active = generation;
                reader.audioEvent(wanted);
                return START_NOT_STICKY;
            } catch (RuntimeException notAllowed) {
                // The user may already have left the activity. Never retry in background.
            }
        }
        release(reader);
        reader.audioEvent(leave ? "leave" : "denied");
        stopSelf(startId);
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        if (active != 0 && active == running && active == generation) {
            Reader reader = owner.get();
            owner.clear();
            wanted = null;
            active = 0;
            if (reader != null) reader.audioEvent("lost");
        }
        super.onDestroy();
    }

    @Override public IBinder onBind(Intent intent) { return null; }
}
