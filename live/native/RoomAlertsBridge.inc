    private static final int ROOM_ALERT = 6;
    private String waitingRoomTokens;
    private boolean pendingRequests;

    private boolean roomAlertDocument() {
        return liveDocument() || (trusted() && (READER + "#channels").equals(web.getUrl()));
    }

    private String roomAlerts(String payload) {
        if (!trusted() || !resumed || !pageReady || pending != 0 || picker != null ||
                payload == null || payload.length() > 4096) return "failed";
        try {
            org.json.JSONObject request = new org.json.JSONObject(payload);
            if (!(request.opt("enabled") instanceof Boolean) ||
                    (request.has("sync") && !(request.opt("sync") instanceof Boolean))) return "failed";
            boolean sync = request.optBoolean("sync");
            if (sync && !RoomAlerts.configured(this)) return "disabled";
            if (!sync && (!interacted || !roomAlertDocument())) return "failed";
            if (!request.getBoolean("enabled")) return RoomAlerts.disable(this);
            String tokens = RoomAlerts.tokens(request.getJSONArray("tokens"));
            if ("[]".equals(tokens)) return sync ? RoomAlerts.disable(this) : "failed";
            if (Build.VERSION.SDK_INT >= 33 && !allowed(permission.POST_NOTIFICATIONS)) {
                if (sync) return RoomAlerts.disable(this);
                waitingRoomTokens = tokens;
                pending = ROOM_ALERT;
                try {
                    requestPermissions(new String[] { permission.POST_NOTIFICATIONS }, ROOM_ALERT);
                    return "pending";
                } catch (RuntimeException unavailable) {
                    waitingRoomTokens = null;
                    pending = 0;
                    return "failed";
                }
            }
            return RoomAlerts.enable(this, tokens);
        } catch (org.json.JSONException | RuntimeException invalid) {
            return "failed";
        }
    }

    private void finishRoomAlerts(boolean grant) {
        String tokens = waitingRoomTokens;
        waitingRoomTokens = null;
        if (!pageReady || !roomAlertDocument() || tokens == null) return;
        String answer = grant ? RoomAlerts.enable(this, tokens) : RoomAlerts.disable(this);
        web.evaluateJavascript("window.dispatchEvent(new CustomEvent('tilawa-room-alerts-status',{detail:'"
                + answer + "'}))", null);
    }

    private void openRequestsIfReady() {
        if (pendingRequests && pageReady && resumed && trusted()) {
            pendingRequests = false;
            web.evaluateJavascript("window.dispatchEvent(new Event('tilawa-open-requests'))", null);
        }
    }
