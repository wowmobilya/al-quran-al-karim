package com.wowmobilya.tariqaldeen;

import java.io.BufferedInputStream;
import java.io.DataInputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.nio.charset.StandardCharsets;
import java.security.DigestInputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.function.BooleanSupplier;

/**
 * Reuse the four large, unchanged deflated speech assets of our installed APK.
 * Only offsets read from that private, installed file are ever used as sources.
 * No decompression, executable patch commands, paths or URLs from a download.
 * A successful join still requires UpdatePackage.verify on the whole APK.
 */
final class UpdateSlice {
    private UpdateSlice() {}
    static final class InvalidSlice extends IOException {
        private static final long serialVersionUID = 1L;
    }
    static final int FORMAT = 1;
    static final int MAX_BYTES = 24 * 1024 * 1024;
    private static final String[] ASSETS = {
        "assets/asr/ort-wasm-simd-threaded.wasm", "assets/asr/model.int8.onnx",
        "assets/asr/cam.onnx", "assets/asr/split.onnx"
    };
    private static final int HEADER = 4 * ASSETS.length;
    private static final class Region {
        final long start, length;
        Region(long start, long length) { this.start = start; this.length = length; }
    }

    // Our builder writes contiguous local ZIP records with known 32-bit sizes.
    // Other layouts (splits, ZIP64, descriptors, repackaging) use the full APK.
    private static Region[] locate(RandomAccessFile source, long expected) throws IOException {
        Region[] result = new Region[ASSETS.length];
        long pos = 0, size = source.length();
        int found = 0;
        for (int entry = 0; entry < 96 && found < result.length; entry++) {
            source.seek(pos);
            if (source.readInt() != 0x504b0304) throw new IOException();
            source.seek(pos + 6);
            int flags = Short.reverseBytes(source.readShort()) & 0xffff;
            int method = Short.reverseBytes(source.readShort()) & 0xffff;
            source.seek(pos + 18);
            long length = Integer.reverseBytes(source.readInt()) & 0xffffffffL;
            source.seek(pos + 26);
            int n = Short.reverseBytes(source.readShort()) & 0xffff;
            int extra = Short.reverseBytes(source.readShort()) & 0xffff;
            long start = pos + 30 + n + extra;
            if ((flags & 9) != 0 || n < 1 || n > 512 || start + length > size) throw new IOException();
            byte[] name = new byte[n];
            source.readFully(name);
            if (ASSETS[found].equals(new String(name, StandardCharsets.US_ASCII))) {
                if (method != 8 || length <= 0 || length > expected) throw new IOException();
                result[found++] = new Region(start, length);
                expected -= length;
            }
            pos = start + length;
        }
        if (found != result.length || expected != 0) throw new IOException();
        return result;
    }

    static boolean compatible(File source, long bytes, long transfer) {
        try (RandomAccessFile in = new RandomAccessFile(source, "r")) {
            locate(in, bytes - transfer + HEADER);
            return true;
        } catch (IOException | RuntimeException e) { return false; }
    }

    // The delta is four big-endian literal lengths, each followed by that
    // many bytes, followed by the remaining signed APK trailer. Each literal
    // precedes one of the installed regions in ASSETS order.
    static void join(File source, long bytes, int transfer, String sha,
                     InputStream patch, OutputStream out, BooleanSupplier active)
            throws IOException, NoSuchAlgorithmException {
        if (transfer < HEADER || transfer > MAX_BYTES || transfer >= bytes || sha.length() != 64)
            throw new IOException();
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        DataInputStream in = new DataInputStream(new DigestInputStream(new BufferedInputStream(patch), digest));
        byte[] buffer = new byte[128 * 1024];
        try (RandomAccessFile original = new RandomAccessFile(source, "r")) {
            Region[] regions = locate(original, bytes - transfer + HEADER);
            int remaining = transfer - HEADER;
            for (int i = 0; i <= regions.length; i++) {
                int count = i == regions.length ? remaining : in.readInt();
                if (count < 0 || count > remaining) throw new InvalidSlice();
                remaining -= count;
                while (count > 0) {
                    if (!active.getAsBoolean()) throw new IOException();
                    int n = Math.min(count, buffer.length);
                    in.readFully(buffer, 0, n);
                    out.write(buffer, 0, n);
                    count -= n;
                }
                if (i == regions.length) break;
                Region region = regions[i];
                original.seek(region.start);
                for (long left = region.length; left > 0;) {
                    if (!active.getAsBoolean()) throw new IOException();
                    int n = (int) Math.min(left, buffer.length);
                    original.readFully(buffer, 0, n);
                    out.write(buffer, 0, n);
                    left -= n;
                }
            }
        }
        if (in.read() != -1) throw new InvalidSlice();
        byte[] actual = digest.digest();
        for (int i = 0; i < actual.length; i++) {
            int value = actual[i] & 255;
            if (Character.digit(sha.charAt(i * 2), 16) != value >>> 4 ||
                    Character.digit(sha.charAt(i * 2 + 1), 16) != (value & 15)) throw new InvalidSlice();
        }
    }
}
