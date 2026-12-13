package com.wowmobilya.tariqaldeen;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.IOException;
import java.io.OutputStream;
import java.nio.file.Files;
import java.security.DigestOutputStream;
import java.security.MessageDigest;
import java.util.Arrays;

/** Run with a prior signed APK, the current APK and its compact companion. */
public final class CheckUpdateSlice {
    private static String digest(byte[] input) throws Exception {
        StringBuilder s = new StringBuilder();
        for (byte b : MessageDigest.getInstance("SHA-256").digest(input)) s.append(String.format("%02x", b));
        return s.toString();
    }

    private static byte[] join(File apk, long size, byte[] part, String hash, boolean active) throws Exception {
        MessageDigest result = MessageDigest.getInstance("SHA-256");
        try (DigestOutputStream out = new DigestOutputStream(OutputStream.nullOutputStream(), result)) {
            UpdateSlice.join(apk, size, part.length, hash, new ByteArrayInputStream(part), out, () -> active);
        }
        return result.digest();
    }

    private static void reject(File source, long size, byte[] patch, String sha, boolean active) throws Exception {
        try { join(source, size, patch, sha, active); }
        catch (IOException expected) { return; }
        throw new AssertionError("Unexpected patch accepted");
    }

    public static void main(String[] args) throws Exception {
        File source = new File(args[0]), target = new File(args[1]);
        byte[] patch = Files.readAllBytes(new File(args[2]).toPath());
        String sha = digest(patch);
        long bytes = target.length();
        if (!UpdateSlice.compatible(source, bytes, patch.length)) throw new AssertionError("Layout mismatch");
        byte[] expected = MessageDigest.getInstance("SHA-256").digest(Files.readAllBytes(target.toPath()));
        if (!MessageDigest.isEqual(expected, join(source, bytes, patch, sha, true)))
            throw new AssertionError("Reconstructed APK differs from release");
        reject(source, bytes, patch, sha, false);
        reject(source, bytes, Arrays.copyOf(patch, patch.length - 1), sha, true);
        patch[patch.length - 1] ^= 1;
        reject(source, bytes, patch, sha, true);
        patch[0] = (byte) 0xff;
        reject(source, bytes, patch, digest(patch), true);
        System.out.println("Reconstruction, cancellation, truncation, corrupt bytes and invalid lengths passed");
    }
}
