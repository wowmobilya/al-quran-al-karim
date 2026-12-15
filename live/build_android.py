"""Build the independent Tilawa Live APK using the reader's verified toolchain.

Run node live/build.cjs, then python live/build_android.py from the repo.
Keep apk-private/ outside Git, next to the checkout. Pass --unsigned to build
without release credentials.
"""
import argparse
import importlib.util
import json
import os
from pathlib import Path
import re
import shutil
from tempfile import TemporaryDirectory

LIVE = Path(__file__).resolve().parent
ROOT = LIVE.parent
WORK = ROOT.parent
RELEASE = json.loads((LIVE / 'src' / 'release.json').read_text(encoding='utf-8'))
VERSION, BUILD = RELEASE['version'], RELEASE['build']
if not re.fullmatch(r'[0-9]+\.[0-9]+\.[0-9]+', VERSION) or type(BUILD) is not int or BUILD < 1:
    raise ValueError('Invalid live release version or build')
PACKAGE = 'com.wowmobilya.tilawalive'
PUBLIC = 'https://wowmobilya.github.io/al-quran-al-karim/live/'
ENDPOINTS = {
    'Reader.java': ('quran.html',),
    'UpdateCheck.java': ('version.json',),
    'Updates.java': ('downloads/Tariq-Al-Deen.apk?v=', 'downloads/Tariq-Al-Deen.delta?v='),
}
SOURCES = ('AndroidManifest.xml', 'Reader.java', 'Updates.java', 'UpdateCheck.java',
           'UpdateSlice.java', 'UpdatePackage.java')


def once(text, before, after):
    if text.count(before) != 1:
        raise ValueError('Review changed Android source at: ' + before)
    return text.replace(before, after)


def brand(text):
    return (text.replace('com.wowmobilya.tariqaldeen', PACKAGE)
            .replace('/al-quran-al-karim/', '/al-quran-al-karim/live/')
            .replace('طريق الدين', 'تلاوة لايف'))


def manifest(text):
    text = once(text, 'android:icon="@drawable/icon"', 'android:icon="@mipmap/tilawa"')
    text = once(text, '    <uses-permission android:name="android.permission.INTERNET"/>',
                '''    <uses-permission android:name="android.permission.INTERNET"/>
    <uses-permission android:name="android.permission.WAKE_LOCK"/>
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE"/>
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MEDIA_PLAYBACK"/>
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE"/>''')
    text = once(text, '        <service android:name=".UpdateCheck"',
                '        <service android:name=".RoomAudio" android:exported="false" android:stopWithTask="true"\n'
                '            android:foregroundServiceType="mediaPlayback|microphone" />\n'
                '        <service android:name=".RoomAlerts" android:permission="android.permission.BIND_JOB_SERVICE"\n'
                '            android:exported="true" />\n'
                '        <service android:name=".UpdateCheck"')
    old = re.search(r'android:versionCode="[0-9]+" android:versionName="[^"]+"', text)
    if not old:
        raise ValueError('Missing Android version')
    text = once(text, old[0], f'android:versionCode="{BUILD}" android:versionName="{VERSION}"')
    text = ''.join(line for line in text.splitlines(True)
                   if 'ACCESS_COARSE_LOCATION' not in line and 'android.hardware.location' not in line)
    if ('LOCATION' in text or f'android:authorities="{PACKAGE}.update"' not in text
            or 'android:path="/al-quran-al-karim/live/quran.html"' not in text):
        raise ValueError('Check live permissions, update authority and invitation URL')
    return text


def room_alerts(text):
    text = once(text, '        settings.setJavaScriptEnabled(true);', '''        settings.setJavaScriptEnabled(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);
        settings.setDisplayZoomControls(false);''')
    bridge = (LIVE / 'native' / 'RoomAlertsBridge.inc').read_text(encoding='utf-8')
    bridge += (LIVE / 'native' / 'RoomAudioBridge.inc').read_text(encoding='utf-8')
    text = once(text, '    private long lastBack;', '    private long lastBack;\n' + bridge)
    text = once(text, '        super.onNewIntent(intent);', '''        super.onNewIntent(intent);
        if (RoomAlerts.OPEN.equals(intent.getAction())) {
            pendingRequests = true;
            openRequestsIfReady();
        }''')
    text = once(text, '        pendingUpdate = state == null',
                '        pendingRequests = state == null && RoomAlerts.OPEN.equals(getIntent().getAction());\n'
                '        pendingUpdate = state == null')
    text = once(text, '    private void openUpdatesIfReady() {',
                '    private void openUpdatesIfReady() {\n        openRequestsIfReady();')
    text = once(text, '                pageReady = false;',
                '                pageReady = false;\n                waitingRoomTokens = null;\n'
                '                RoomAudio.release(Reader.this);')
    text = once(text, '        web.destroy();', '        RoomAudio.release(this);\n        web.destroy();')
    text = once(text, '        resumed = true;', '        resumed = true;\n        RoomAudio.background(this, false);')
    text = once(text, '        resumed = false;', '        resumed = false;\n        RoomAudio.background(this, true);')
    text = once(text, '        if (!waitingForSystemPrompt) web.onPause();',
                '        if (!waitingForSystemPrompt && !RoomAudio.ready(this)) web.onPause();')
    text = once(text, '            web.onPause();', '            if (!RoomAudio.ready(this)) web.onPause();')
    # Deliver the live callback on the main thread with the activity lifecycle.
    text = once(text, 'service.registerDefaultNetworkCallback(networkCallback);',
                'service.registerDefaultNetworkCallback(networkCallback, routeHandler);')
    start = text.index('    private final ConnectivityManager.NetworkCallback networkCallback = new ConnectivityManager.NetworkCallback()')
    end = text.index('    @Override protected void onDestroy()', start)
    text = text[:start] + text[end:]
    text = once(text, '        if (connectivity != null) {',
                '        routeHandler.removeCallbacks(routeLost);\n        if (connectivity != null) {')
    text = once(text, 'message.startsWith("tariq-app-"))) return false;',
                'message.startsWith("tariq-app-") ||\n                    "tilawa-room-audio".equals(message) ||\n'
                '                    "tilawa-access-setup".equals(message) || "tilawa-room-alerts".equals(message))) return false;')
    text = once(text, '                    if ("tariq-app-background-updates".equals(message)',
                '''                    if ("tilawa-access-setup".equals(message)) {
                        answer = setupPermission(defaultValue);
                    } else if ("tilawa-room-audio".equals(message)) {
                        answer = roomAudio(defaultValue);
                    } else if ("tilawa-room-alerts".equals(message)) {
                        answer = roomAlerts(defaultValue);
                    } else if ("tariq-app-background-updates".equals(message)''')
    text = once(text, '        if (code == UPDATE_ALERT) {',
                '''        if (code == ACCESS_SETUP) {
            if (pageReady && trusted()) web.evaluateJavascript(
                    "window.dispatchEvent(new Event('tilawa-access-changed'))", null);
            return;
        }
'''
                '        if (code == ROOM_ALERT) { finishRoomAlerts(grant); return; }\n'
                '        if (code == UPDATE_ALERT) {')
    return once(text, 'pending == UPDATE_ALERT) && trusted();',
                'pending == UPDATE_ALERT || pending == ROOM_ALERT || pending == ACCESS_SETUP) && trusted();')


def reader(text):
    text = once(text, 'case "wowmobilya.github.io":',
                'case "sldthbnigivpsqixccah.supabase.co":\n'
                '                return "/functions/v1/tilawa-directory".equals(uri.getEncodedPath())\n'
                '                    || "/functions/v1/tilawa-rooms".equals(uri.getEncodedPath())\n'
                '                    || "/functions/v1/tilawa-meter".equals(uri.getEncodedPath());\n'
                '            case "wowmobilya.github.io":')
    scenes = ['room-' + str(n) + '.webp' for n in [*range(1,9), 'previews']]
    text = once(text, 'case "interiors.webp": case "mosques.webp":', ' '.join('case "' + f + '":' for f in scenes))
    text = (text.replace('0xfffafcfb', '0xfff4faf8').replace('0xff0f211f', '0xff101114')
            .replace('0xff192e2a', '0xff1b1d21'))
    text = once(text, 'root.setBackgroundColor(0xff114b46);',
                'root.setBackgroundColor(night ? 0xff101114 : 0xff09746e);')
    # The standalone app has no prayer-time location feature.
    text = once(text, 'setGeolocationEnabled(true)', 'setGeolocationEnabled(false)')
    start = text.index('        @Override public void onGeolocationPermissionsShowPrompt(')
    end = text.index('        @Override public boolean onShowFileChooser(', start)
    text = text[:start] + text[end:]
    text = once(text, ' LOCATION = 2,', '')
    text = ''.join(line for line in text.splitlines(True) if not any(
        part in line for part in ('GeolocationPermissions.Callback', 'String locationOrigin;',
                                  'location = null;', 'geo.invoke(')))
    if 'ACCESS_COARSE_LOCATION' in text or 'GeolocationPermissions' in text:
        raise ValueError('Check location permission callbacks')

    # Do not let a launch URL or page bootstrap trigger a runtime permission
    # sheet. The bundled document still binds each request to its own control.
    text = once(text, '    private boolean resumed;', '''    private boolean resumed, interacted;
    @Override public void onUserInteraction() {
        super.onUserInteraction();
        if (resumed && pageReady) {
            interacted = true;
            lastAccessGesture = android.os.SystemClock.elapsedRealtime();
        }
    }''')
    text = once(text, '        web.setWebViewClient(new WebViewClient() {', '''        web.setWebViewClient(new WebViewClient() {
            private long pageToken;''')
    text = once(text, '                pageReady = false;', '''                pageToken++;
                pageReady = false;
                interacted = false;''')
    for line in ('            waitingLiveGrant = true;', '            pending = UPDATE_ALERT;'):
        text = once(text, line, '            if (!interacted) return "denied";\n' + line)
    # Only the active live room may capture media. Check again after returning
    # from the system permission dialog, in case the room closed meanwhile.
    text = once(text, '!trusted() || !local(request.getOrigin())',
                '!interacted || !liveDocument() || !local(request.getOrigin())')
    text = once(text, 'grant && !resources.isEmpty()', 'grant && liveDocument() && !resources.isEmpty()')
    text = once(text, '                pageReady = true;', '''                if (view != web || isFinishing() || isDestroyed()) return;
                pageReady = true;
                view.evaluateJavascript("window.dispatchEvent(new Event('tilawa-ready'))", null);''')
    # onPageFinished can precede WebView's first painted frame. Android 8+
    # supports the visual fence. Keep the original 6.5s load watchdog active
    # until the overlay actually comes off, even if the renderer stalls.
    text = once(text, '''                opening.removeCallbacks(reveal);
                reveal.run();''', '''                final long token = pageToken;
                Runnable show = () -> {
                    if (opening == null || view != web || token != pageToken || !pageReady ||
                            isFinishing() || isDestroyed()) return;
                    opening.removeCallbacks(reveal);
                    boolean animateOpening = opening.animate;
                    reveal.run();
                    view.evaluateJavascript(animateOpening
                        ? "window.dispatchEvent(new Event('tilawa-visible'))"
                        : "window.dispatchEvent(new Event('tilawa-still'))", null);
                };
                opening.postDelayed(show, 350);
                try {
                    view.postVisualStateCallback(token, new WebView.VisualStateCallback() {
                        @Override public void onComplete(long requestId) {
                            if (view == web && opening != null && requestId == pageToken) {
                                opening.removeCallbacks(show);
                                show.run();
                            }
                        }
                    });
                } catch (RuntimeException unavailable) {
                    // The short fallback above also covers a failing WebView provider.
                }''')

    # The WebView owns the full opening and starts after its visual fence.
    # Keep the quiet patterned background underneath on a cold launch.
    # Reduced motion uses the static icon in both layers.
    text = once(text, 'context.getApplicationInfo().icon, options',
                'getResources().getIdentifier("icon", "drawable", context.getPackageName()), options')
    start = text.index('            float side = Math.min(Math.min(w*.46f,h*.33f),192*density);')
    text = text[:start] + "            if (animate) return;\n" + text[start:]
    start = text.index('            logo.setAlpha(255);')
    end = text.index('            c.drawRoundRect(0,0,512,512,133,133,logo);', start)
    text = text[:start] + text[end:]
    return room_alerts(once(text, 'c.drawRoundRect(0,0,512,512,133,133,logo);', 'c.drawRect(0,0,512,512,logo);'))


def build(args):
    spec = importlib.util.spec_from_file_location('reader_builder', ROOT / 'android' / 'build.py')
    core = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(core)
    # The shared builder stages the PNG immediately before aapt2 compile.
    # Overlay the live-only adaptive launcher in that isolated directory.
    run = core.run

    def with_launcher(*cmd):
        if cmd[1:3] == ('compile', '--dir') and Path(cmd[0]).name == 'aapt2.exe':
            shutil.copytree(LIVE / 'android' / 'res', cmd[3], dirs_exist_ok=True)
        if Path(cmd[0]).name == 'javac.exe':
            cmd = (*cmd, LIVE / 'native' / 'RoomAlerts.java', LIVE / 'native' / 'RoomAudio.java')
        run(*cmd)

    core.run = with_launcher
    core.private_folder(args.output.parent)
    core.private_folder(args.private_dir)
    config = args.private_dir / 'toolchain.json'
    paths = json.loads(config.read_text(encoding='utf-8')) if config.is_file() else {}
    for tool, variable in [('jdk', 'JAVA_HOME'), ('sdk', 'ANDROID_HOME')]:
        value = getattr(args, tool) or paths.get(tool) or os.getenv(variable)
        if not value:
            raise SystemExit(f'Specify --{tool} or {variable}.')
        setattr(args, tool, Path(value))

    with TemporaryDirectory(prefix='tilawa-', dir=WORK) as folder:
        temp = Path(folder)
        # Derive the original Ottoman strip from the original document, without
        # bundling the full reader in this app or changing any shared file.
        art = temp / 'OpeningArt.java'
        core.launch_geometry(art)
        art.write_text(brand(art.read_text(encoding='ascii')), encoding='ascii')
        core.launch_geometry = lambda dest: shutil.copyfile(art, dest)
        for name in SOURCES:
            text = brand((core.SOURCE / name).read_text(encoding='utf-8'))
            if name == 'AndroidManifest.xml':
                text = manifest(text)
            elif name == 'Reader.java':
                text = reader(text)
            for endpoint in ENDPOINTS.get(name, ()):
                if f'"{PUBLIC}{endpoint}"' not in text:
                    raise ValueError(f'Review live URL in {name}: {endpoint}')
            (temp / name).write_text(text, encoding='utf-8')
        core.WEB_FILES = [n for n in core.WEB_FILES if n not in ('mosques.webp', 'interiors.webp')]
        core.WEB_FILES += ['room-' + str(n) + '.webp' for n in [*range(1,9), 'previews']]
        for name in core.WEB_FILES:
            origin = LIVE
            (temp / name).parent.mkdir(exist_ok=True, parents=True)
            shutil.copyfile(origin / name, temp / name)
        core.WEB = core.SOURCE = temp
        core.build(args)


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--jdk', type=Path)
    cli.add_argument('--sdk', type=Path)
    cli.add_argument('--private-dir', type=Path, default=WORK / 'apk-private')
    cli.add_argument('--unsigned', action='store_true')
    cli.add_argument('--output', type=Path)
    args = cli.parse_args()
    suffix = '-unsigned' if args.unsigned else ''
    args.output = args.output or WORK.parent / 'outputs' / f'Tilawa-Live-{VERSION}{suffix}.apk'
    if args.output.suffix.lower() != '.apk' or args.output.is_symlink():
        cli.error('Output must be a regular .apk path outside Git.')
    build(args)
