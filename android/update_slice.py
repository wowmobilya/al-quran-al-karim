"""Build the v1 companion of a signed APK. Never rewrite or re-sign APK contents."""
import argparse
from hashlib import sha256
import json
from pathlib import Path
from struct import pack, unpack_from
from zipfile import ZipFile

ASSETS = ("ort-wasm-simd-threaded.wasm", "model.int8.onnx", "cam.onnx", "split.onnx")


def make_slice(apk: Path) -> bytes:
    raw = apk.read_bytes()
    body = bytearray()
    start = 0
    with ZipFile(apk) as archive:
        for name in ASSETS:
            entry = archive.getinfo("assets/asr/" + name)
            pos = entry.header_offset
            n, extra = unpack_from("<HH", raw, pos + 26)
            offset = pos + 30 + n + extra
            end = offset + entry.compress_size
            if (not start < offset < end <= len(raw) or entry.compress_type != 8 or
                    entry.flag_bits & 9 or raw[pos:pos+4] != b'PK\x03\x04' or
                    unpack_from("<I", raw, pos + 18)[0] != entry.compress_size):
                raise ValueError("Unsupported ZIP layout")
            body.extend(pack(">I", offset - start))
            body.extend(raw[start:offset])
            start = end
    body.extend(raw[start:])
    if len(body) > 24 * 1024 * 1024 or len(body) >= len(raw):
        raise ValueError("Omit delta for this build")
    return bytes(body)


def publish(root: Path) -> None:
    apk = root / "downloads/Tariq-Al-Deen.apk"
    release = root / "version.json"
    data = json.loads(release.read_bytes())
    if sha256(apk.read_bytes()).hexdigest() != data["sha256"] or apk.stat().st_size != data["bytes"]:
        raise ValueError("Wrong APK for this version")
    body = make_slice(apk)
    apk.with_suffix(".delta").write_bytes(body)
    data["delta"] = {"format": 1, "bytes": len(body), "sha256": sha256(body).hexdigest()}
    release.write_bytes((json.dumps(data, ensure_ascii=False, indent=2) + "\n").encode())
    print(f"Fast update {len(body):,} bytes / {data['bytes']:,} full")


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("--root", type=Path, default=Path(__file__).resolve().parent.parent)
    publish(cli.parse_args().root)
