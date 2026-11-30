package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.props.AppProperties;
import com.yuzhua.security.UserContext;
import com.yuzhua.support.PbtSupport;
import com.yuzhua.support.PbtSupport.Trial;
import org.jspecify.annotations.NullMarked;
import org.junit.jupiter.api.io.TempDir;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.springframework.mock.web.MockMultipartFile;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Locale;
import java.util.SplittableRandom;
import java.util.regex.Pattern;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;

@NullMarked
class FileStoragePropertyTest {

    private static final String URL_PREFIX = "/api/uploads";
    private static final String SAFE_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789._-";
    private static final String EXT_ALPHABET = "abcdefghijklmnopqrstuvwxyz0123456789";
    private static final int MIN_NAME_LEN = 1;
    private static final int MAX_NAME_LEN = 12;
    private static final int MIN_BAD_EXT_LEN = 1;
    private static final int MAX_BAD_EXT_LEN = 6;
    private static final int MAX_PAYLOAD_TAIL = 64;
    private static final int HEADER_BYTES = 12;
    private static final int BYTE_MASK = 0xff;
    private static final int JPEG_B0 = 0xff;
    private static final int JPEG_B1 = 0xd8;
    private static final int PNG_B0 = 0x89;
    private static final int PNG_B6 = 0x1a;
    private static final int JPEG_MIN_LEN = 3;
    private static final int PNG_MIN_LEN = 8;
    private static final int GIF_MIN_LEN = 6;
    private static final int WEBP_TAG_OFFSET = 8;
    private static final int BAD_HEADER_MODES = 3;
    private static final long MAX_UPLOAD_BYTES = 1024L * 1024L;

    private static final Pattern STORED_URL_PATTERN = Pattern.compile(
            "^/api/uploads/\\d{4}/\\d{2}/\\d{2}/[0-9a-f]{32}\\.(jpg|jpeg|png|gif|webp)$");

    private static final List<String> ALLOWED_EXTS = List.of("jpg", "jpeg", "png", "gif", "webp");

    private static final List<String> PATH_PREFIXES = List.of(
            "",
            "../",
            "../../",
            "..\\..\\",
            "/etc/passwd/",
            "C:\\Windows\\System32\\",
            "a/b/../c/",
            "./nested/dir/");

    private static final List<String> DISALLOWED_EXTS = List.of(
            "svg", "html", "htm", "jsp", "php", "exe", "sh", "txt", "pdf", "js", "png\0", "jpg ");

    static Stream<Trial> trials() {
        return PbtSupport.trials();
    }

    @ParameterizedTest
    @MethodSource("trials")
    void validMagicAndPathFragmentsStoreStrictlyInsideBaseDir(Trial trial, @TempDir Path tempDir) throws IOException {
        try {
            SplittableRandom rng = trial.random();
            Path trialRoot = tempDir.resolve("t-" + trial.index());
            Path baseDir = trialRoot.resolve("uploads").toAbsolutePath().normalize();
            FileStorageService service = createService(baseDir);

            String ext = PbtSupport.pick(rng, ALLOWED_EXTS);
            String filename = randomPrefix(rng)
                    + PbtSupport.randomChars(rng, SAFE_ALPHABET, MIN_NAME_LEN, MAX_NAME_LEN)
                    + "." + randomizeCase(rng, ext);
            byte[] content = validImageBytes(rng, ext);
            MockMultipartFile file = new MockMultipartFile("file", filename, "application/octet-stream", content);

            String url = service.store(file);

            assertThat(url).as(trial.label()).matches(STORED_URL_PATTERN);
            assertThat(url).as(trial.label()).endsWith("." + ext);
            String relativePart = url.substring(URL_PREFIX.length() + 1);
            Path storedPath = baseDir.resolve(relativePart).toAbsolutePath().normalize();
            assertThat(storedPath.startsWith(baseDir)).as(trial.label()).isTrue();
            assertThat(Files.isRegularFile(storedPath)).as(trial.label()).isTrue();
            assertThat(Files.readAllBytes(storedPath)).as(trial.label()).isEqualTo(content);
            assertThat(countRegularFiles(trialRoot)).as(trial.label()).isEqualTo(1L);
        } finally {
            UserContext.clear();
        }
    }

    @ParameterizedTest
    @MethodSource("trials")
    void nonWhitelistExtensionsAndMissingExtensionsRejectWithZeroWrites(Trial trial, @TempDir Path tempDir)
            throws IOException {
        try {
            SplittableRandom rng = trial.random();
            Path trialRoot = tempDir.resolve("t-" + trial.index());
            Path baseDir = trialRoot.resolve("uploads").toAbsolutePath().normalize();
            FileStorageService service = createService(baseDir);

            String filename = buildDisallowedFilename(rng);
            byte[] validPng = validImageBytes(rng, "png");
            MockMultipartFile file = new MockMultipartFile("file", filename, "image/png", validPng);

            BizException err = PbtSupport.expectBiz(trial.label(), () -> service.store(file));

            assertThat(err.getMessage()).as(trial.label()).isNotBlank();
            assertThat(countRegularFiles(trialRoot)).as(trial.label()).isZero();
        } finally {
            UserContext.clear();
        }
    }

    @ParameterizedTest
    @MethodSource("trials")
    void malformedMagicHeadersRejectWithZeroWrites(Trial trial, @TempDir Path tempDir) throws IOException {
        try {
            SplittableRandom rng = trial.random();
            Path trialRoot = tempDir.resolve("t-" + trial.index());
            Path baseDir = trialRoot.resolve("uploads").toAbsolutePath().normalize();
            FileStorageService service = createService(baseDir);

            String ext = PbtSupport.pick(rng, ALLOWED_EXTS);
            String filename = randomPrefix(rng)
                    + PbtSupport.randomChars(rng, EXT_ALPHABET, MIN_NAME_LEN, MAX_NAME_LEN)
                    + "." + randomizeCase(rng, ext);
            byte[] badBytes = malformedBytesFor(rng, ext);
            MockMultipartFile file = new MockMultipartFile("file", filename, "application/octet-stream", badBytes);

            BizException err = PbtSupport.expectBiz(trial.label(), () -> service.store(file));

            assertThat(err.getMessage()).as(trial.label()).contains("图片内容与文件格式不符");
            assertThat(countRegularFiles(trialRoot)).as(trial.label()).isZero();
        } finally {
            UserContext.clear();
        }
    }

    private static FileStorageService createService(Path baseDir) {
        AppProperties props = new AppProperties();
        props.getUpload().setDir(baseDir.toString());
        props.getUpload().setUrlPrefix(URL_PREFIX);
        props.getUpload().setMaxSizeBytes(MAX_UPLOAD_BYTES);
        return new FileStorageService(props);
    }

    private static String randomPrefix(SplittableRandom rng) {
        return PbtSupport.pick(rng, PATH_PREFIXES);
    }

    private static String randomizeCase(SplittableRandom rng, String ext) {
        StringBuilder sb = new StringBuilder(ext.length());
        for (int i = 0; i < ext.length(); i++) {
            String ch = String.valueOf(ext.charAt(i));
            sb.append(rng.nextBoolean() ? ch.toUpperCase(Locale.ROOT) : ch.toLowerCase(Locale.ROOT));
        }
        return sb.toString();
    }

    private static String buildDisallowedFilename(SplittableRandom rng) {
        String prefix = randomPrefix(rng);
        String stem = PbtSupport.randomChars(rng, EXT_ALPHABET, MIN_NAME_LEN, MAX_NAME_LEN);
        int kind = rng.nextInt(BAD_HEADER_MODES);
        if (kind == 0) {
            return prefix + stem;
        }
        if (kind == 1) {
            return prefix + stem + ".";
        }
        String ext = rng.nextBoolean()
                ? PbtSupport.pick(rng, DISALLOWED_EXTS)
                : randomNonWhitelistExt(rng);
        return prefix + stem + "." + ext;
    }

    private static String randomNonWhitelistExt(SplittableRandom rng) {
        String candidate = PbtSupport.randomChars(rng, EXT_ALPHABET, MIN_BAD_EXT_LEN, MAX_BAD_EXT_LEN);
        while (ALLOWED_EXTS.contains(candidate.toLowerCase(Locale.ROOT))) {
            candidate = candidate + "x";
        }
        return candidate;
    }

    private static byte[] validImageBytes(SplittableRandom rng, String ext) {
        byte[] header = switch (ext) {
            case "jpg", "jpeg" -> new byte[]{(byte) JPEG_B0, (byte) JPEG_B1, (byte) JPEG_B0};
            case "png" -> new byte[]{(byte) PNG_B0, 'P', 'N', 'G', '\r', '\n', (byte) PNG_B6, '\n'};
            case "gif" -> (rng.nextBoolean() ? "GIF87a" : "GIF89a").getBytes(StandardCharsets.ISO_8859_1);
            case "webp" -> new byte[]{'R', 'I', 'F', 'F', 1, 2, 0, 0, 'W', 'E', 'B', 'P'};
            default -> throw new IllegalArgumentException(ext);
        };
        int tailLen = PbtSupport.intRange(rng, 0, MAX_PAYLOAD_TAIL);
        byte[] out = new byte[header.length + tailLen];
        System.arraycopy(header, 0, out, 0, header.length);
        for (int i = header.length; i < out.length; i++) {
            out[i] = (byte) rng.nextInt(BYTE_MASK + 1);
        }
        return out;
    }

    private static byte[] malformedBytesFor(SplittableRandom rng, String ext) {
        int mode = rng.nextInt(BAD_HEADER_MODES);
        if (mode == 0) {
            String otherExt = PbtSupport.pick(rng, ALLOWED_EXTS);
            while (sameFamily(ext, otherExt)) {
                otherExt = PbtSupport.pick(rng, ALLOWED_EXTS);
            }
            return validImageBytes(rng, otherExt);
        }
        if (mode == 1) {
            byte[] valid = validImageBytes(rng, ext);
            int minRequired = minHeaderLength(ext);
            int truncLen = PbtSupport.intRange(rng, 1, minRequired - 1);
            byte[] truncated = new byte[truncLen];
            System.arraycopy(valid, 0, truncated, 0, truncLen);
            return truncated;
        }
        byte[] random = new byte[PbtSupport.intRange(rng, 1, HEADER_BYTES + MAX_PAYLOAD_TAIL)];
        rng.nextBytes(random);
        if (matchesMagic(ext, random)) {
            random[0] = (byte) (random[0] ^ 1);
        }
        return random;
    }

    private static boolean sameFamily(String a, String b) {
        boolean aJpeg = "jpg".equals(a) || "jpeg".equals(a);
        boolean bJpeg = "jpg".equals(b) || "jpeg".equals(b);
        return a.equals(b) || (aJpeg && bJpeg);
    }

    private static int minHeaderLength(String ext) {
        return switch (ext) {
            case "jpg", "jpeg" -> JPEG_MIN_LEN;
            case "png" -> PNG_MIN_LEN;
            case "gif" -> GIF_MIN_LEN;
            case "webp" -> HEADER_BYTES;
            default -> throw new IllegalArgumentException(ext);
        };
    }

    private static boolean matchesMagic(String ext, byte[] header) {
        int len = Math.min(header.length, HEADER_BYTES);
        String text = new String(header, 0, len, StandardCharsets.ISO_8859_1);
        return switch (ext) {
            case "jpg", "jpeg" -> len >= JPEG_MIN_LEN
                    && (header[0] & BYTE_MASK) == JPEG_B0
                    && (header[1] & BYTE_MASK) == JPEG_B1
                    && (header[2] & BYTE_MASK) == JPEG_B0;
            case "png" -> text.startsWith("\u0089PNG\r\n\u001a\n");
            case "gif" -> text.startsWith("GIF87a") || text.startsWith("GIF89a");
            case "webp" -> len == HEADER_BYTES
                    && text.startsWith("RIFF") && text.substring(WEBP_TAG_OFFSET).equals("WEBP");
            default -> false;
        };
    }

    private static long countRegularFiles(Path dir) throws IOException {
        if (!Files.exists(dir)) {
            return 0L;
        }
        try (Stream<Path> walk = Files.walk(dir)) {
            return walk.filter(Files::isRegularFile).count();
        }
    }
}
