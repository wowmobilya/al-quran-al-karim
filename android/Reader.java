package com.wowmobilya.tariqaldeen;

import android.Manifest.permission;
import android.app.Activity;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowInsets;
import android.webkit.*;
import android.widget.FrameLayout;
import android.widget.Toast;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;

/** The only application document is the signed, packaged reader. */
public final class Reader extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String READER = ORIGIN + "/assets/quran.html";
    private static final String PUBLIC = "https://wowmobilya.github.io/al-quran-al-karim/quran.html";
    private static final int MEDIA = 1, LOCATION = 2, PICK = 3, LIVE_ALERT = 4, UPDATE_ALERT = 5;
    private static final String LIVE_CHANNEL = "live_lesson";
    private final int noticeId = System.identityHashCode(this);
    private boolean liveEnabled, waitingLiveGrant, liveRationale, posted;
    private WebView web;
    private boolean resumed;
    private Opening opening;

    private void revealReader() {
        if (opening == null) return;
        ((FrameLayout)opening.getParent()).removeView(opening);
        opening = null;
    }
    private int pending;
    private PermissionRequest media;
    private GeolocationPermissions.Callback location;
    private String locationOrigin;
    private ValueCallback<Uri[]> picker;

    // Draw the real launcher icon before WebView can paint. The masks and
    // pattern come from the packaged HTML, including the same hinge points.
    private static final class Opening extends android.view.View {
        private final android.graphics.Paint logo = new android.graphics.Paint(3);
        private final android.graphics.Paint pattern = new android.graphics.Paint(1);
        private final android.graphics.Paint title = new android.graphics.Paint(1);
        private final float density;
        private final boolean animate;
        private final android.view.animation.PathInterpolator ease =
                new android.view.animation.PathInterpolator(.45f, 0, .35f, 1);
        private long first;

        Opening(Context context, boolean night, boolean reduced) {
            super(context);
            setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
            setBackgroundColor(night ? 0xff0f211f : 0xfffafcfb);
            density = getResources().getDisplayMetrics().density;
            animate = !reduced && android.animation.ValueAnimator.areAnimatorsEnabled();
            android.graphics.BitmapFactory.Options options = new android.graphics.BitmapFactory.Options();
            options.inScaled = false;
            android.graphics.Bitmap bitmap = android.graphics.BitmapFactory.decodeResource(
                    getResources(), context.getApplicationInfo().icon, options);
            android.graphics.BitmapShader ink = new android.graphics.BitmapShader(bitmap,
                    android.graphics.Shader.TileMode.CLAMP, android.graphics.Shader.TileMode.CLAMP);
            android.graphics.Matrix size = new android.graphics.Matrix();
            size.setScale(512f / bitmap.getWidth(), 512f / bitmap.getHeight());
            ink.setLocalMatrix(size);
            logo.setShader(ink);
            pattern.setColor(night ? 0xff192e2a : 0xffedf3ef);
            pattern.setStyle(android.graphics.Paint.Style.STROKE);
            pattern.setStrokeWidth(5.2f);
            title.setColor(night ? 0xffdbfff4 : 0xff045955);
            title.setTextAlign(android.graphics.Paint.Align.CENTER);
            title.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        }

        private float phase(float t) {
            return ease.getInterpolation(Math.max(0, Math.min(1, t)));
        }
        void begin() {
            first = android.os.SystemClock.uptimeMillis();
            invalidate();
        }
        @Override protected void onDraw(android.graphics.Canvas c) {
            final float w = getWidth(), h = getHeight();
            if (w <= 0 || h <= 0) return;
            final long now = android.os.SystemClock.uptimeMillis();
            if (first == 0 && Build.VERSION.SDK_INT < 31) first = now;
            final float t = animate && first != 0 ? (now - first) / 1100f : 1;
            final float tile = Math.max(110*density, Math.min(w*.317664f, 184*density));
            final float s = tile/387.55f;
            c.save();
            c.translate(w/2-5038.15f*s,h/2-tile/2);
            c.scale(s,s);
            int count = (int)Math.ceil(h/tile/2);
            for (int row=-count; row<=count; row++) {
                c.save();
                c.translate(0,row*387.55f);
                c.clipRect(0,0,10076.3f,387.55f);
                c.drawPath(OpeningArt.STRIP,pattern);
                c.restore();
            }
            c.restore();
            float side = Math.min(Math.min(w*.46f,h*.33f),192*density);
            float y = (h-side)/2 - Math.min(46*density,h*.063f);
            title.setTextSize(Math.min(36*density,h*.066f));
            c.drawText("طريق الدين",w/2,y+side+Math.min(48*density,h*.077f),title);
            c.save();
            c.translate((w-side)/2,y);
            c.scale(side/512,side/512);
            logo.setAlpha(255);
            if (t<.89f) {
                float move = phase((t-.08f)/.34f) - phase((t-.49f)/.39f);
                for(int i=0;i<OpeningArt.PARTS.length;i++){
                    float[] v = OpeningArt.MOTION[i];
                    c.save();
                    c.translate(v[0]*move,v[1]*move);
                    c.rotate(v[2]*move,256,i==6?133:256);
                    c.drawPath(OpeningArt.PARTS[i],logo);
                    c.restore();
                }
                logo.setAlpha(Math.round(255*(1-phase((t-.07f)/.17f)+phase((t-.71f)/.18f))));
                postInvalidateOnAnimation();
            }
            c.drawRoundRect(0,0,512,512,133,133,logo);
            c.restore();
        }
    }

    private static String invite(Intent intent) {
        String url = intent.getDataString();
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && url != null && url.startsWith(PUBLIC)) {
            String fragment = url.substring(PUBLIC.length());
            if (fragment.matches("#(?:room=[0-9a-f]{32}|host|live|rooms)")) return fragment;
        }
        return "";
    }

    private static boolean local(Uri uri) {
        return "https".equals(uri.getScheme()) && "appassets.androidplatform.net".equals(uri.getEncodedAuthority());
    }

    private static boolean document(Uri uri) {
        return local(uri) && "/assets/quran.html".equals(uri.getEncodedPath()) && uri.getQuery() == null;
    }

    private static boolean remote(Uri uri) {
        if (!"https".equals(uri.getScheme()) || uri.getUserInfo() != null || uri.getHost() == null ||
                (uri.getPort() != -1 && uri.getPort() != 443)) return false;
        String host = uri.getHost().toLowerCase(Locale.ROOT);
        switch (host) {
            case "wowmobilya.github.io":
                return "/al-quran-al-karim/version.json".equals(uri.getEncodedPath());
            case "mp3quran.net": case "mp3quran.org": case "media.way2quran.com":
            case "quran.ksu.edu.sa": case "quranenc.com": case "cdn.quran.ws":
            case "raw.githubusercontent.com": case "0.peerjs.com":
                return true;
            default:
                return host.endsWith(".mp3quran.net") || host.endsWith(".mp3quran.org");
        }
    }

    private boolean trusted() {
        return web != null && web.getUrl() != null && document(Uri.parse(web.getUrl()));
    }

    private static WebResourceResponse blocked() {
        return new WebResourceResponse("text/plain", "UTF-8", 403, "Forbidden",
                Collections.emptyMap(), new ByteArrayInputStream(new byte[0]));
    }

    private static WebResourceResponse asset(Context context, WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!local(uri)) {
            if (request.isForMainFrame() || !remote(uri)) return blocked();
            return null; // Remote audio and data are constrained by the packaged CSP.
        }
        String path = uri.getEncodedPath();
        if (!"GET".equals(request.getMethod()) || path == null || !path.startsWith("/assets/") ||
                (request.isForMainFrame() && !document(uri))) return blocked();
        String file = path.substring("/assets/".length());
        String mime;
        switch (file) {
            case "index.html": case "quran.html": mime = "text/html"; break;
            case "app.webmanifest": mime = "application/manifest+json"; break;
            case "interiors.webp": case "mosques.webp": mime = "image/webp"; break;
            case "icon-192.png": case "icon-512.png": mime = "image/png"; break;
            case "sw.js": case "asr/portrait.js": case "asr/recognize.js": case "asr/ort.wasm.bundle.min.mjs":
                mime = "text/javascript"; break;
            case "asr/ort-wasm-simd-threaded.wasm": mime = "application/wasm"; break;
            case "asr/person.onnx": case "asr/cam.onnx": case "asr/split.onnx": case "asr/model.int8.onnx": mime = "application/octet-stream"; break;
            default: return blocked();
        }
        try {
            return new WebResourceResponse(mime, mime.startsWith("text/") ? "UTF-8" : null,
                    200, "OK", Collections.singletonMap("Cache-Control", "no-store"), context.getAssets().open(file));
        } catch (IOException missing) {
            return blocked();
        }
    }

    @SuppressWarnings("deprecation")
    private void useEdgeToEdgeBeforeAndroid15() {
        if (Build.VERSION.SDK_INT >= 30 && Build.VERSION.SDK_INT < 35)
            getWindow().setDecorFitsSystemWindows(false);
    }

    private static final String OPEN_UPDATE = "com.wowmobilya.tariqaldeen.OPEN_UPDATE";
    private boolean pendingUpdate, pageReady;
    private long lastBack;

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        if (OPEN_UPDATE.equals(intent.getAction())) {
            pendingUpdate = true;
            openUpdatesIfReady();
        }
    }

    private void openUpdatesIfReady() {
        // A notification can only show the sheet. No extras, file or URL are accepted.
        if (pendingUpdate && pageReady && resumed && trusted()) {
            pendingUpdate = false;
            web.evaluateJavascript("window.dispatchEvent(new Event('tariq-open-updates'))", null);
        }
    }

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        UpdateCheck.ensure(this);
        pendingUpdate = state == null && OPEN_UPDATE.equals(getIntent().getAction());
        Context app = getApplicationContext();
        FrameLayout root = new FrameLayout(this);
        // Match the last app palette while WebView paints the bundled opening.
        boolean night = getPreferences(MODE_PRIVATE).getBoolean("night", false);
        int launchColor = night ? 0xff0f211f : 0xfffafcfb;
        root.setBackgroundColor(0xff114b46);
        if (Build.VERSION.SDK_INT >= 30) {
            useEdgeToEdgeBeforeAndroid15();
            root.setOnApplyWindowInsetsListener((view, window) -> {
                Insets inset = window.getInsets(WindowInsets.Type.systemBars() |
                        WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                view.setPadding(inset.left, inset.top, inset.right, inset.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        web = new WebView(this);
        try {
            ConnectivityManager service = getSystemService(ConnectivityManager.class);
            if (service != null) {
                service.registerDefaultNetworkCallback(networkCallback);
                connectivity = service;
            }
        } catch (RuntimeException unavailable) {
            // WebView can still recover on its own online and resume events.
        }
        web.setBackgroundColor(launchColor);
        root.addView(web);
        opening = new Opening(this, night, getPreferences(MODE_PRIVATE).getBoolean("reduced", false));
        root.addView(opening);
        if (Build.VERSION.SDK_INT >= 31) {
            // Do not spend the opening animation behind the Android splash.
            getSplashScreen().setOnExitAnimationListener(screen -> {
                screen.remove();
                if (opening != null) opening.begin();
            });
        }
        setContentView(root);
        Runnable reveal = this::revealReader;
        // A failed load must never strand the reader behind a decorative view.
        opening.postDelayed(reveal, 6500);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setGeolocationEnabled(true);
        settings.setSupportMultipleWindows(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, false);
        ServiceWorkerController workers = ServiceWorkerController.getInstance();
        workers.getServiceWorkerWebSettings().setAllowFileAccess(false);
        workers.getServiceWorkerWebSettings().setAllowContentAccess(false);
        workers.setServiceWorkerClient(new ServiceWorkerClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebResourceRequest request) {
                return asset(app, request);
            }
        });
        web.setWebViewClient(new WebViewClient() {
            @Override public void onPageStarted(WebView view, String url, android.graphics.Bitmap favicon) {
                pageReady = false;
                // An opt-in belongs only to the current document and lesson.
                cancelLiveAlert(true);
            }
            @Override public void onPageFinished(WebView view, String url) {
                if (!document(Uri.parse(url))) return;
                pageReady = true;
                openUpdatesIfReady();
                if (opening == null) return;
                opening.removeCallbacks(reveal);
                reveal.run();
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return asset(app, request);
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (document(url)) return false;
                if (request.isForMainFrame() && request.hasGesture() && "https".equals(url.getScheme()) &&
                        url.getHost() != null && url.getUserInfo() == null && !local(url)) {
                    try {
                        startActivity(new Intent(Intent.ACTION_VIEW, url).addCategory(Intent.CATEGORY_BROWSABLE));
                    } catch (ActivityNotFoundException | SecurityException unavailable) {
                        Toast.makeText(Reader.this, "تعذّر فتح الرابط في المتصفّح.", Toast.LENGTH_SHORT).show();
                    }
                }
                return true;
            }
        });
        web.setWebChromeClient(new BrowserPermissions());
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
        web.loadUrl(READER + invite(getIntent()));
    }

    private boolean allowed(String name) {
        return checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean liveDocument() {
        return trusted() && (READER + "#live").equals(web.getUrl());
    }

    private void cancelLiveAlert(boolean disable) {
        if (disable) liveEnabled = waitingLiveGrant = liveRationale = false;
        if (posted) {
            getSystemService(NotificationManager.class).cancel(noticeId);
            posted = false;
        }
    }

    private boolean liveAlertsAvailable() {
        if (Build.VERSION.SDK_INT >= 33 && !allowed(permission.POST_NOTIFICATIONS)) return false;
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (!manager.areNotificationsEnabled()) return false;
        NotificationChannel channel = manager.getNotificationChannel(LIVE_CHANNEL);
        if (channel == null) {
            channel = new NotificationChannel(LIVE_CHANNEL, "بداية بث الحلقة", NotificationManager.IMPORTANCE_DEFAULT);
            channel.setDescription("تنبيه عند بدء بث وارد في الحلقة المفتوحة فقط");
            channel.setLockscreenVisibility(Notification.VISIBILITY_PRIVATE);
            manager.createNotificationChannel(channel);
        }
        return channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    private String enableLiveAlert(boolean confirmed) {
        if (!resumed || pending != 0 || picker != null) return "busy";
        if (Build.VERSION.SDK_INT >= 33 && !allowed(permission.POST_NOTIFICATIONS)) {
            if (shouldShowRequestPermissionRationale(permission.POST_NOTIFICATIONS) && !(confirmed && liveRationale)) {
                liveRationale = true;
                return "rationale";
            }
            liveRationale = false;
            waitingLiveGrant = true;
            pending = LIVE_ALERT;
            try {
                requestPermissions(new String[] { permission.POST_NOTIFICATIONS }, LIVE_ALERT);
                return "pending";
            } catch (SecurityException | IllegalStateException unavailable) {
                waitingLiveGrant = false;
                pending = 0;
                return "denied";
            }
        }
        liveEnabled = liveAlertsAvailable();
        return liveEnabled ? "ok" : "denied";
    }

    private String postLiveAlert() {
        if (!liveEnabled || !liveAlertsAvailable()) return "denied";
        if (posted) return "ok";
        // A tap brings the reader forward. Never store the invitation, a name
        // or a room identifier in a notification or an Android intent.
        Intent reader = new Intent(this, Reader.class)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT |
                        Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent open = PendingIntent.getActivity(this, noticeId, reader, PendingIntent.FLAG_IMMUTABLE);
        Notification notice = new Notification.Builder(this, LIVE_CHANNEL)
                .setSmallIcon(android.R.drawable.ic_dialog_info)
                .setContentTitle("بدأ البث")
                .setContentText("ارجع إلى حلقة التلاوة للاستماع")
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setContentIntent(open).setAutoCancel(true).setOnlyAlertOnce(true)
                .setTimeoutAfter(60000L).build();
        getSystemService(NotificationManager.class).notify(noticeId, notice);
        posted = true;
        return "ok";
    }

    private String askUpdateAlerts() {
        if (!resumed || pending != 0 || picker != null) return "busy";
        if (Build.VERSION.SDK_INT >= 33 && !allowed(permission.POST_NOTIFICATIONS)) {
            pending = UPDATE_ALERT;
            try {
                requestPermissions(new String[] { permission.POST_NOTIFICATIONS }, UPDATE_ALERT);
                return "pending";
            } catch (SecurityException | IllegalStateException unavailable) {
                pending = 0;
                return "denied";
            }
        }
        return Updates.canNotify(this) ? "ok" : "denied";
    }

    private final class BrowserPermissions extends WebChromeClient {
        @Override public boolean onJsPrompt(WebView view, String url, String message,
                String defaultValue, JsPromptResult result) {
            if (message == null || !(message.startsWith("tariq-live-") ||
                    message.startsWith("tariq-update-") || message.startsWith("tariq-app-"))) return false;
            String answer = "denied";
            // Match both the current top document and WebView's reported
            // source (some WebViews supply only its origin). No Java object
            // or caller-provided notification content is exposed to JS.
            if (view == web && trusted() && url != null &&
                    (url.equals(web.getUrl()) || url.equals(READER) || url.equals(ORIGIN) || url.equals(ORIGIN + "/"))) {
                try {
                    if ("tariq-app-background-updates".equals(message) && resumed) {
                        boolean enabled;
                        if ("on".equals(defaultValue) || "off".equals(defaultValue)) {
                            enabled = UpdateCheck.setEnabled(Reader.this, "on".equals(defaultValue));
                        } else enabled = UpdateCheck.enabled(Reader.this);
                        answer = (enabled ? "on" : "off") + (Updates.canNotify(Reader.this) ? "+alerts" : "");
                    } else if ("tariq-app-update-alert".equals(message)) {
                        answer = askUpdateAlerts();
                    } else if (message.startsWith("tariq-update-")) {
                        String command = message.substring("tariq-update-".length());
                        if (resumed && defaultValue != null && defaultValue.length() <= 512 &&
                                ("status".equals(command) || "download".equals(command) ||
                                "cancel".equals(command) || "install".equals(command)))
                            answer = Updates.command(Reader.this, command, defaultValue);
                    } else if ("tariq-app-background".equals(message) || "tariq-app-exit".equals(message)) {
                        if (resumed && pending == 0 && pageReady) {
                            answer = "ok";
                            web.post(() -> {
                                if (!resumed || isFinishing() || !trusted()) return;
                                if ("tariq-app-background".equals(message)) moveTaskToBack(true);
                                else if (isTaskRoot()) finishAndRemoveTask();
                                else finish();
                            });
                        }
                    } else if ("tariq-live-disable".equals(message) || "tariq-live-cancel".equals(message)) {
                        cancelLiveAlert("tariq-live-disable".equals(message));
                        answer = "ok";
                    } else if (liveDocument()) {
                        switch (message) {
                            case "tariq-live-invite":
                                // Only a validated ID and optional temporary code cross this bridge.
                                if (resumed && pageReady && pending == 0 && defaultValue != null &&
                                        defaultValue.matches("[0-9a-f]{32}(?:[|][A-Z][0-9]{7})?")) {
                                    String room = defaultValue.substring(0,32);
                                    String shortCode = defaultValue.length() > 32
                                            ? "رمز الدخول المؤقت\n" + defaultValue.substring(33) + "\n" : "";
                                    Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                                            .putExtra(Intent.EXTRA_TEXT, "دعوة إلى حلقة تلاوة · طريق الدين\n" +
                                                    shortCode + PUBLIC + "#room=" + room);
                                    try {
                                        startActivity(Intent.createChooser(send, "مشاركة الدعوة عبر"));
                                        answer = "ok";
                                    } catch (ActivityNotFoundException unavailable) {
                                        answer = "unavailable";
                                    }
                                }
                                break;
                            case "tariq-live-enable": answer = enableLiveAlert(false); break;
                            case "tariq-live-continue": answer = enableLiveAlert(true); break;
                            case "tariq-live-notify": answer = postLiveAlert(); break;
                            default: break;
                        }
                    }
                } catch (SecurityException unavailable) {
                    answer = "denied";
                }
            }
            result.confirm(answer);
            return true;
        }

        @Override public void onPermissionRequest(PermissionRequest request) {
            if (!resumed || pending != 0 || !trusted() || !local(request.getOrigin())) {
                request.deny();
                return;
            }
            List<String> missing = new ArrayList<>();
            for (String resource : request.getResources()) {
                String name;
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource)) name = permission.RECORD_AUDIO;
                else if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource)) name = permission.CAMERA;
                else { request.deny(); return; }
                if (!allowed(name)) missing.add(name);
            }
            media = request;
            pending = MEDIA;
            if (missing.isEmpty()) finishRequest(true);
            else requestPermissions(missing.toArray(new String[0]), MEDIA);
        }
        @Override public void onPermissionRequestCanceled(PermissionRequest request) {
            if (media == request) media = null;
        }
        @Override public void onGeolocationPermissionsShowPrompt(String origin, GeolocationPermissions.Callback callback) {
            if (!resumed || pending != 0 || !trusted() || !local(Uri.parse(origin))) {
                callback.invoke(origin, false, false);
                return;
            }
            location = callback;
            locationOrigin = origin;
            pending = LOCATION;
            if (allowed(permission.ACCESS_COARSE_LOCATION)) finishRequest(true);
            else requestPermissions(new String[] { permission.ACCESS_COARSE_LOCATION }, LOCATION);
        }
        @Override public void onGeolocationPermissionsHidePrompt() { location = null; }

        @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
            if (!resumed || !trusted() || picker != null || params.getMode() != FileChooserParams.MODE_OPEN) {
                callback.onReceiveValue(null);
                return true;
            }
            String accept = String.join(",", params.getAcceptTypes()).toLowerCase(Locale.ROOT);
            Intent open = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
            if (accept.contains("audio")) open.setType("audio/*");
            else if (accept.contains("image")) open.setType("image/*");
            else if (accept.contains("json")) open.setType("application/json");
            else open.setType("*/*").putExtra(Intent.EXTRA_MIME_TYPES, new String[]{
                    "font/*", "application/x-font-ttf", "application/x-font-opentype", "application/font-woff",
                    "application/octet-stream", "application/json", "audio/*"});
            picker = callback;
            try { startActivityForResult(open, PICK); }
            catch (ActivityNotFoundException | SecurityException missing) {
                picker = null;
                callback.onReceiveValue(null);
            }
            return true;
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent data) {
        super.onActivityResult(request, result, data);
        if (request != PICK || picker == null) return;
        ValueCallback<Uri[]> callback = picker;
        picker = null;
        Uri file = result == RESULT_OK && data != null ? data.getData() : null;
        boolean valid = trusted() && file != null && "content".equals(file.getScheme()) &&
                file.getAuthority() != null && checkUriPermission(file, android.os.Process.myPid(),
                android.os.Process.myUid(), Intent.FLAG_GRANT_READ_URI_PERMISSION) == PackageManager.PERMISSION_GRANTED;
        callback.onReceiveValue(valid ? new Uri[]{file} : null);
    }

    @Override public void onRequestPermissionsResult(int code, String[] names, int[] grants) {
        super.onRequestPermissionsResult(code, names, grants);
        if (pending == 0 || pending != code) return;
        if (grants.length == 0) { finishRequest(false); return; }
        for (int result : grants) {
            if (result != PackageManager.PERMISSION_GRANTED) { finishRequest(false); return; }
        }
        // Android can deliver this callback before onResume.
        if (resumed) finishRequest(true);
        else permissionReady = true;
    }

    private boolean permissionReady;
    private void finishRequest(boolean grant) {
        grant = grant && resumed && trusted();
        int code = pending;
        pending = 0;
        permissionReady = false;
        if (code == UPDATE_ALERT) {
            if (trusted()) {
                boolean enabled = grant && Updates.canNotify(this);
                web.evaluateJavascript("window.dispatchEvent(new CustomEvent('tariq-update-permission',{detail:" +
                        enabled + "}))", null);
            }
            return;
        }
        if (code == LIVE_ALERT) {
            if (waitingLiveGrant && liveDocument()) {
                liveEnabled = grant && liveAlertsAvailable();
                String answer = liveEnabled ? "ok" : "denied";
                web.evaluateJavascript("window.dispatchEvent(new CustomEvent('tariq-live-permission',{detail:'" +
                        answer + "'}))", null);
            }
            waitingLiveGrant = false;
            return;
        }
        PermissionRequest request = media;
        GeolocationPermissions.Callback geo = location;
        media = null;
        location = null;
        if (request != null) {
            List<String> resources = new ArrayList<>();
            for (String resource : request.getResources()) {
                if (PermissionRequest.RESOURCE_AUDIO_CAPTURE.equals(resource) && allowed(permission.RECORD_AUDIO))
                    resources.add(PermissionRequest.RESOURCE_AUDIO_CAPTURE);
                if (PermissionRequest.RESOURCE_VIDEO_CAPTURE.equals(resource) && allowed(permission.CAMERA))
                    resources.add(PermissionRequest.RESOURCE_VIDEO_CAPTURE);
            }
            if (grant && !resources.isEmpty() && resources.size() == request.getResources().length)
                request.grant(resources.toArray(new String[0]));
            else request.deny();
        }
        if (geo != null) geo.invoke(locationOrigin, grant && allowed(permission.ACCESS_COARSE_LOCATION), false);
    }

    private void handleBack() {
        long now = android.os.SystemClock.elapsedRealtime();
        if (!resumed || pending != 0 || isFinishing() || now - lastBack < 180) return;
        lastBack = now;
        if (!pageReady || !trusted()) {
            if (isTaskRoot()) moveTaskToBack(true);
            else finish();
            return;
        }
        // The reader knows which history entries represent transient UI.
        web.evaluateJavascript("window.dispatchEvent(new Event('tariq-back',{cancelable:true}))", value -> {
            if (!resumed || !trusted() || isFinishing() || "false".equals(value)) return;
            if (web.canGoBack()) web.goBack();
            else if (isTaskRoot()) moveTaskToBack(true);
            else finish();
        });
    }

    @SuppressWarnings("deprecation") // Devices before API 33.
    @Override public void onBackPressed() { handleBack(); }
    private boolean waitingForSystemPrompt;
    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        if (!waitingForSystemPrompt) web.onResume();
        waitingForSystemPrompt = false;
        if (permissionReady) finishRequest(true);
        if (pageReady && trusted()) {
            web.evaluateJavascript("window.dispatchEvent(new Event('tariq-resume'))", null);
            openUpdatesIfReady();
        }
    }
    @Override protected void onPause() {
        resumed = false;
        if (trusted() && pending == 0)
            web.evaluateJavascript("window.dispatchEvent(new Event('noor-native-pause'))", null);
        if (trusted()) {
            web.evaluateJavascript("document.body?.dataset.theme ? Number(!document.body.classList.contains('theme-light')) + 2*Number(document.body.classList.contains('reduce-motion')) : null",
                    value -> {
                        if (value != null && value.matches("[0-3]")) {
                            int mode = Integer.parseInt(value);
                            getPreferences(MODE_PRIVATE).edit().putBoolean("night", (mode & 1) != 0)
                                    .putBoolean("reduced", (mode & 2) != 0).apply();
                        }
                    });
        }
        // Keep the document visible while a system permission sheet covers
        // it. Grant only after resume and still cancel on stop.
        waitingForSystemPrompt = (pending == MEDIA && media != null || pending == LIVE_ALERT || pending == UPDATE_ALERT) && trusted();
        if (!waitingForSystemPrompt) web.onPause();
        super.onPause();
    }
    @Override protected void onStop() {
        if (waitingForSystemPrompt) {
            waitingForSystemPrompt = false;
            web.onPause();
        }
        if (trusted() && pending != 0) {
            web.evaluateJavascript("window.dispatchEvent(new Event('noor-native-pause'))", null);
            finishRequest(false);
        }
        super.onStop();
    }
    private ConnectivityManager connectivity;
    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback() {
        @Override public void onAvailable(Network network) {
            runOnUiThread(() -> {
                if (web != null && pageReady && !isFinishing() && trusted())
                    web.evaluateJavascript("window.dispatchEvent(new Event('tariq-network'))", null);
            });
        }
    };
    @Override protected void onDestroy() {
        if (connectivity != null) {
            try { connectivity.unregisterNetworkCallback(networkCallback); }
            catch (IllegalArgumentException ignored) { }
            connectivity = null;
        }
        cancelLiveAlert(true);
        finishRequest(false);
        if (picker != null) picker.onReceiveValue(null);
        revealReader();
        ((FrameLayout)web.getParent()).removeView(web);
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
