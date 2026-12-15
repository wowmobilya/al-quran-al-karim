    private static final int ACCESS_SETUP = 7;
    private long lastAccessGesture;

    private String setupPermission(String kind) {
        if (!trusted() || kind == null) return "unavailable";
        if ("check".equals(kind)) {
            List<String> grants = new ArrayList<>();
            if (allowed(permission.RECORD_AUDIO)) grants.add("audio");
            if (allowed(permission.CAMERA)) grants.add("video");
            if (RoomAudio.notifications(this)) grants.add("alerts");
            return String.join(",", grants);
        }
        if (!pageReady || !resumed || !interacted || liveDocument() || pending != 0 || picker != null ||
                lastAccessGesture == 0 || android.os.SystemClock.elapsedRealtime() - lastAccessGesture > 3000)
            return "unavailable";
        String name;
        switch (kind) {
            case "audio": name = permission.RECORD_AUDIO; break;
            case "video":
                if (!getPackageManager().hasSystemFeature(PackageManager.FEATURE_CAMERA_ANY)) return "unavailable";
                name = permission.CAMERA;
                break;
            case "alerts":
                if (RoomAudio.notifications(this)) return "granted";
                if (Build.VERSION.SDK_INT < 33 || allowed(permission.POST_NOTIFICATIONS)) return "denied";
                name = permission.POST_NOTIFICATIONS;
                break;
            default: return "unavailable";
        }
        if (allowed(name)) return "granted";
        lastAccessGesture = 0;
        pending = ACCESS_SETUP;
        try {
            requestPermissions(new String[]{name}, ACCESS_SETUP);
            return "pending";
        } catch (RuntimeException failure) {
            pending = 0;
            return "unavailable";
        }
    }

    private String roomAudio(String mode) {
        if ("off".equals(mode)) {
            RoomAudio.release(this);
            return "off";
        }
        if (!interacted || !resumed || pending != 0 || !pageReady || !liveDocument()
                || !("mic".equals(mode) || "listen".equals(mode))
                || ("mic".equals(mode) && !allowed(permission.RECORD_AUDIO))) return "denied";
        return RoomAudio.request(this, mode);
    }

    void audioEvent(String result) {
        if (pageReady && trusted() && !isFinishing() && !isDestroyed()) {
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('tilawa-audio-status',{detail:'"
                    + result + "'}))", null);
        }
    }
