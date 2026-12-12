package com.wowmobilya.tariqaldeen;

import android.Manifest.permission;
import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Insets;
import android.net.Uri;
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
    private static final int MEDIA = 1, LOCATION = 2, PICK = 3;
    private WebView web;
    private boolean resumed;
    private int pending;
    private PermissionRequest media;
    private GeolocationPermissions.Callback location;
    private String locationOrigin;
    private ValueCallback<Uri[]> picker;

    private static String invite(Intent intent) {
        String url = intent.getDataString();
        if (Intent.ACTION_VIEW.equals(intent.getAction()) && url != null && url.startsWith(PUBLIC)) {
            String fragment = url.substring(PUBLIC.length());
            if (fragment.matches("#room=[0-9a-f]{32}")) return fragment;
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
            case "icon-192.png": case "icon-512.png": mime = "image/png"; break;
            case "sw.js": case "asr/recognize.js": case "asr/ort.wasm.bundle.min.mjs":
                mime = "text/javascript"; break;
            case "asr/ort-wasm-simd-threaded.wasm": mime = "application/wasm"; break;
            case "asr/cam.onnx": case "asr/split.onnx": case "asr/model.int8.onnx": mime = "application/octet-stream"; break;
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

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        Context app = getApplicationContext();
        FrameLayout root = new FrameLayout(this);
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
        root.addView(web);
        setContentView(root);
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
                    android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, () -> {
                        if (web.canGoBack()) web.goBack();
                        else if (isTaskRoot()) moveTaskToBack(true);
                        else finish();
                    });
        }
        web.loadUrl(READER + invite(getIntent()));
    }

    private boolean allowed(String name) {
        return checkSelfPermission(name) == PackageManager.PERMISSION_GRANTED;
    }

    private final class BrowserPermissions extends WebChromeClient {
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
        pending = 0;
        permissionReady = false;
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

    @SuppressWarnings("deprecation") // Devices before API 33.
    @Override public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }
    @Override protected void onResume() {
        super.onResume();
        resumed = true;
        web.onResume();
        if (permissionReady) finishRequest(true);
    }
    @Override protected void onPause() {
        resumed = false;
        if (trusted() && pending == 0)
            web.evaluateJavascript("window.dispatchEvent(new Event('noor-native-pause'))", null);
        web.onPause();
        super.onPause();
    }
    @Override protected void onStop() {
        if (trusted() && pending != 0) {
            web.evaluateJavascript("window.dispatchEvent(new Event('noor-native-pause'))", null);
            finishRequest(false);
        }
        super.onStop();
    }
    @Override protected void onDestroy() {
        finishRequest(false);
        if (picker != null) picker.onReceiveValue(null);
        ((FrameLayout)web.getParent()).removeView(web);
        web.destroy();
        web = null;
        super.onDestroy();
    }
}
