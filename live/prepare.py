"""Verify the signed distribution contents and prepare the Pages allowlist."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import zipfile

ROOT = Path(__file__).resolve().parent
APK = ROOT / 'downloads/Tariq-Al-Deen.apk'  # Compatible with the native updater.
PUBLIC = ROOT.parent / 'public'
SCENES = tuple('room-' + str(n) + '.webp' for n in [*range(1,9), 'previews'])
FILES = ('index.html', 'app.webmanifest', 'quran.html', 'sw.js', 'icon-512.png', 'icon-192.png', *SCENES)


def main():
    cli = argparse.ArgumentParser()
    cli.add_argument('--package', type=Path, help='new signed APK to stage for this version')
    cli.add_argument('--publish', action='store_true', help='copy the allowlisted assets to public/live')
    args = cli.parse_args()
    release = json.loads((ROOT / 'src/release.json').read_text(encoding='utf-8'))
    # Branch-based Pages also serves live/ directly. Keep the runtime URLs
    # identical on both deployment paths. Git stores identical blobs once.
    assets = [
        'asr/' + n for n in ('cam.onnx', 'model.int8.onnx', 'split.onnx', 'person.onnx',
        'recognize.js', 'portrait.js', 'ort.wasm.bundle.min.mjs', 'ort-wasm-simd-threaded.wasm',
        'LICENSE', 'ORT-LICENSE.txt', 'VOICE-LICENSE.txt', 'PERSON-LICENSE.txt',
        'ThirdPartyNotices.txt', 'tokens.txt')
    ]
    for name in assets:
        assert (ROOT / name).read_bytes() == (ROOT.parent / name).read_bytes(), f'Stale web asset {name}'
    package = args.package or APK
    with zipfile.ZipFile(package) as app:
        assert app.testzip() is None
        for file in FILES:
            name = 'assets/' + file
            if file != 'quran.html' and name not in app.namelist():
                continue
            assert app.read(name) == (ROOT / file).read_bytes(), f'Stale APK asset {file}'
        assert not {'assets/mosques.webp','assets/interiors.webp'}.intersection(app.namelist())
        for file in SCENES:
            assert app.read('assets/' + file) == (ROOT / file).read_bytes()
        for file in ('asr/recognize.js', 'asr/model.int8.onnx', 'asr/split.onnx', 'asr/cam.onnx'):
            assert app.read('assets/' + file) == (ROOT.parent / file).read_bytes(), f'Stale APK asset {file}'
    release.update(bytes=package.stat().st_size, sha256=hashlib.sha256(package.read_bytes()).hexdigest())
    import sys
    sys.path.insert(0, str(ROOT.parent / 'android'))
    from update_slice import make_slice
    delta = make_slice(package)
    release['delta'] = dict(format=1, bytes=len(delta), sha256=hashlib.sha256(delta).hexdigest())
    meta = ROOT / 'version.json'
    if args.package:
        shutil.copyfile(package, APK)
        APK.with_suffix('.delta').write_bytes(delta)
        meta.write_bytes((json.dumps(release, indent=2, ensure_ascii=False)+'\n').encode('utf-8'))
    assert APK.with_suffix('.delta').read_bytes() == delta
    assert release == json.loads(meta.read_text(encoding='utf-8'))
    if args.publish:
        target = PUBLIC / 'live'
        (target / 'downloads').mkdir(parents=True, exist_ok=False)
        for file in (*FILES, 'version.json', 'downloads/index.html', 'downloads/Tariq-Al-Deen.apk', 'downloads/Tariq-Al-Deen.delta'):
            shutil.copyfile(ROOT / file, target / file)
        shutil.copytree(PUBLIC / 'asr', target / 'asr')
    print('Tilawa Live', release['version'], release['bytes'], release['sha256'])


if __name__ == '__main__':
    main()
