"""Build the bundled Android reader without Gradle, downloads, or source changes."""
import argparse
from hashlib import sha256
import os
from pathlib import Path
import json
import shutil
import subprocess
from tempfile import TemporaryDirectory
from zipfile import ZipFile, ZIP_DEFLATED

SOURCE = Path(__file__).resolve().parent
RELEASE_CERT = '4041265c6515ccd9ee58f239bc387c99dba7954a40ee720bfeb476f3a139e8f9'
IN_REPO = (SOURCE.parent / 'quran.html').exists()
WORK = SOURCE.parent.parent if IN_REPO else SOURCE.parent
WEB = SOURCE.parent if IN_REPO else WORK / 'al-quran-al-karim'
WEB_FILES = ['quran.html', 'index.html', 'icon-192.png', 'icon-512.png', 'app.webmanifest', 'sw.js',
             'asr/LICENSE', 'asr/ORT-LICENSE.txt', 'asr/ThirdPartyNotices.txt', 'asr/tokens.txt',
             'asr/recognize.js', 'asr/ort.wasm.bundle.min.mjs', 'asr/ort-wasm-simd-threaded.wasm',
             'asr/model.int8.onnx', 'asr/cam.onnx', 'asr/split.onnx', 'asr/VOICE-LICENSE.txt']


def run(*cmd):
    subprocess.run([str(c) for c in cmd], check=True)


def private_folder(path):
    path = path.resolve()
    if any((p / '.git').exists() or p in (SOURCE, WEB) for p in [path, *path.parents]):
        raise ValueError('Keep build output and signing material outside source control.')
    path.mkdir(parents=True, exist_ok=True, mode=0o700)
    return path


def release_signer(jdk, folder):
    key = folder / 'tariq.p12'
    password = folder / 'tariq.pass'
    if not key.is_file() or not password.is_file():
        raise SystemExit('Missing release key. Supply --private-dir outside Git or build with --unsigned.')
    for path in (key, password):
        private_folder(path.resolve().parent)
    cert = subprocess.check_output([jdk / 'keytool.exe', '-exportcert', '-keystore', key,
                                    '-alias', 'tariq', '-storepass:file', password])
    if sha256(cert).hexdigest() != RELEASE_CERT:
        raise SystemExit('Wrong release certificate. Nothing was signed.')
    return key, password


def build(args):
    bt = args.sdk / 'build-tools' / '35.0.0'
    jar = args.sdk / 'platforms' / 'android-35' / 'android.jar'
    jdk = args.jdk / 'bin'
    java = jdk / 'java.exe'
    signer = bt / 'lib' / 'apksigner.jar'
    if not args.unsigned:
        key, password = release_signer(jdk, args.private_dir)
    private_folder(WORK)
    with TemporaryDirectory(prefix='apk-build-', dir=WORK) as folder:
        tmp = Path(folder)
        compiled, classes = tmp / 'icons.zip', tmp / 'classes'
        raw, aligned, signed = tmp / 'raw.apk', tmp / 'aligned.apk', tmp / 'signed.apk'
        icons = tmp / 'res' / 'drawable-xxxhdpi'
        icons.mkdir(parents=True)
        classes.mkdir()
        shutil.copyfile(WEB / 'icon-512.png', icons / 'icon.png')
        run(bt / 'aapt2.exe', 'compile', '--dir', icons.parent, '-o', compiled)
        run(bt / 'aapt2.exe', 'link', '-I', jar, '--manifest', SOURCE / 'AndroidManifest.xml',
            '-o', raw, compiled)
        run(jdk / 'javac.exe', '-Xlint:all', '-Werror', '-encoding', 'UTF-8', '-source', '8', '-target', '8',
            '-bootclasspath', str(bt / 'core-lambda-stubs.jar') + os.pathsep + str(jar),
            '-d', classes, SOURCE / 'Reader.java')
        run(java, '-cp', bt / 'lib' / 'd8.jar', 'com.android.tools.r8.D8',
            '--lib', jar, '--min-api', '26', '--output', tmp, *classes.rglob('*.class'))
        with ZipFile(raw, 'a', compression=ZIP_DEFLATED, compresslevel=6) as apk:
            apk.write(tmp / 'classes.dex', 'classes.dex')
            for name in WEB_FILES:
                apk.write(WEB / name, 'assets/' + name)
        run(bt / 'zipalign.exe', '-f', '4', raw, aligned)
        artifact = aligned if args.unsigned else signed
        if not args.unsigned:
            run(java, '-jar', signer, 'sign', '--ks', key, '--ks-key-alias', 'tariq', '--ks-pass',
                'file:' + str(password), '--v4-signing-enabled', 'false', '--out', signed, aligned)
            run(java, '-jar', signer, 'verify', '--verbose', '--print-certs', signed)
        run(bt / 'zipalign.exe', '-c', '4', artifact)
        run(bt / 'aapt.exe', 'dump', 'badging', artifact)
        with ZipFile(artifact) as apk:
            for name in WEB_FILES:
                if sha256(apk.read('assets/' + name)).digest() != sha256((WEB / name).read_bytes()).digest():
                    raise ValueError('Asset changed during build: ' + name)
        private_folder(args.output.parent)
        shutil.copyfile(artifact, args.output)
        print('Verified', len(WEB_FILES), 'bundled files.', 'Unsigned' if args.unsigned else 'Release', args.output)
        print('SHA-256:', sha256(args.output.read_bytes()).hexdigest())


if __name__ == '__main__':
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument('--jdk', type=Path)
    cli.add_argument('--sdk', type=Path)
    cli.add_argument('--private-dir', type=Path, default=WORK / 'apk-private')
    cli.add_argument('--unsigned', action='store_true')
    cli.add_argument('--output', type=Path)
    args = cli.parse_args()
    config = args.private_dir / 'toolchain.json'
    paths = json.loads(config.read_text(encoding='utf-8')) if config.is_file() else {}
    for tool, variable in [('jdk', 'JAVA_HOME'), ('sdk', 'ANDROID_HOME')]:
        folder = getattr(args, tool) or paths.get(tool) or os.getenv(variable)
        if not folder:
            cli.error(f'Specify --{tool} or {variable}.')
        setattr(args, tool, Path(folder))
    if not args.output:
        name = 'Tariq-Al-Deen-unsigned.apk' if args.unsigned else 'Tariq-Al-Deen.apk'
        args.output = WORK.parent / 'outputs' / name
    if args.output.suffix.lower() != '.apk' or args.output.is_symlink():
        cli.error('Output must be a regular .apk path outside Git.')
    build(args)
