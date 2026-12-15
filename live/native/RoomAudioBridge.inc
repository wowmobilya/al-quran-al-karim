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

    // API 26+ delivers the default network and its capabilities in order.
    // Keep a handover visible even when the old route never reports lost.
    private final android.os.Handler routeHandler = new android.os.Handler(android.os.Looper.getMainLooper());
    private Network defaultRoute;
    private boolean validatedRoute;
    private boolean lossPending;
    private boolean reportedLost;
    private final Runnable routeLost = () -> {
        lossPending = false;
        if (validatedRoute || reportedLost) return;
        reportedLost = true;
        networkEvent("lost");
    };

    private void awaitRoute() {
        validatedRoute = false;
        if (lossPending || reportedLost) return;
        lossPending = true;
        routeHandler.postDelayed(routeLost, 900);
    }

    private void networkEvent(String state) {
        if (connectivity != null && pageReady && !isFinishing() && !isDestroyed() && trusted())
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('tariq-network',{detail:'"
                    + state + "'}))", null);
    }

    private final ConnectivityManager.NetworkCallback networkCallback = new RoomRoute();
    private final class RoomRoute extends ConnectivityManager.NetworkCallback {
        @Override public void onAvailable(Network network) {
            if (connectivity == null || network.equals(defaultRoute)) return;
            defaultRoute = network;
            awaitRoute();
        }
        @Override public void onCapabilitiesChanged(Network network, android.net.NetworkCapabilities caps) {
            if (connectivity == null || !network.equals(defaultRoute)) return;
            if (!caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_INTERNET)
                    || !caps.hasCapability(android.net.NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
                awaitRoute();
            } else if (!validatedRoute) {
                routeHandler.removeCallbacks(routeLost);
                lossPending = reportedLost = false;
                validatedRoute = true;
                networkEvent("available");
            }
        }
        @Override public void onLost(Network network) {
            if (connectivity == null || !network.equals(defaultRoute)) return;
            defaultRoute = null;
            awaitRoute();
        }
    }

    boolean canStartAudio(String mode) {
        return interacted && resumed && pending == 0 && pageReady && liveDocument()
                && ("listen".equals(mode) || ("mic".equals(mode) && allowed(permission.RECORD_AUDIO)));
    }

    boolean ownsAudioPage() {
        return pageReady && !isFinishing() && !isDestroyed() && liveDocument();
    }

    private int priorPriority;
    private boolean priorWaiver, priorityPinned;
    void pinAudioRenderer(boolean pin) {
        if (web == null || pin == priorityPinned) return;
        if (pin) {
            priorPriority = web.getRendererRequestedPriority();
            priorWaiver = web.getRendererPriorityWaivedWhenNotVisible();
            web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        } else web.setRendererPriorityPolicy(priorPriority, priorWaiver);
        priorityPinned = pin;
    }

    private String roomAudio(String mode) {
        if ("off".equals(mode)) {
            RoomAudio.release(this);
            return "off";
        }
        if ("listen".equals(mode) && RoomAudio.ready(this) && ownsAudioPage())
            return RoomAudio.listenOnly(this);
        if (!canStartAudio(mode)) return "denied";
        return RoomAudio.request(this, mode);
    }

    void audioEvent(String result) {
        if (pageReady && trusted() && !isFinishing() && !isDestroyed()) {
            web.evaluateJavascript("window.dispatchEvent(new CustomEvent('tilawa-audio-status',{detail:'"
                    + result + "'}))", null);
        }
    }
