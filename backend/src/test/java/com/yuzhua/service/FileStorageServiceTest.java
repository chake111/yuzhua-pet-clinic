package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.props.AppProperties;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.web.multipart.MultipartFile;

import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

class FileStorageServiceTest {

    private static final byte[] JPEG_MIN_BYTES = new byte[]{(byte) 0xff, (byte) 0xd8, (byte) 0xff};
    private static final byte[] JPEG_BYTES = new byte[]{(byte) 0xff, (byte) 0xd8, (byte) 0xff, (byte) 0xe0, 0x00};
    private static final byte[] PNG_BYTES = "\u0089PNG\r\n\u001a\npayload".getBytes(StandardCharsets.ISO_8859_1);
    private static final byte[] GIF87_BYTES = "GIF87a_data".getBytes(StandardCharsets.ISO_8859_1);
    private static final byte[] GIF89_BYTES = "GIF89a_data".getBytes(StandardCharsets.ISO_8859_1);
    private static final byte[] WEBP_BYTES = "RIFF\u0010\u0000\u0000\u0000WEBPextra".getBytes(StandardCharsets.ISO_8859_1);

    @TempDir
    private Path tempDir;

    private AppProperties props;
    private FileStorageService service;

    @BeforeEach
    void setUp() {
        props = new AppProperties();
        props.getUpload().setDir(tempDir.toString());
        props.getUpload().setUrlPrefix("/api/uploads");
        props.getUpload().setMaxSizeBytes(1024L);
        service = new FileStorageService(props);
    }

    @Test
    void createsUploadBaseBeforeCheckingTheRequiredSpace() {
        Path base = tempDir.resolve("uploads");
        props.getUpload().setDir(base.toString());
        props.getUpload().setMinFreeBytes(100);
        MockMultipartFile file = new MockMultipartFile("file", "a.png", "image/png", PNG_BYTES);
        FileStorageService limited = new FileStorageService(props, target -> {
            assertThat(target).isEqualTo(base).isDirectory();
            return 99 + PNG_BYTES.length;
        });
        assertThat(catchThrowable(() -> limited.store(file))).isInstanceOfSatisfying(BizException.class,
                exception -> assertThat(exception.getCode()).isEqualTo(503));
        assertThat(new FileStorageService(props, target -> 100 + PNG_BYTES.length).store(file)).endsWith(".png");
    }

    @Test
    void validatesSingleAndMultipleUrlsUnderTheConfiguredPrefix() {
        props.getUpload().setUrlPrefix("/api/images");
        String valid = "/api/images/seed/one.jpg";
        service.validateUploadUrls(valid + ",/api/images/seed/two.png");
        service.validateSingleUploadUrl(valid);
        for (String invalid : List.of(valid + "," + valid, "/api/uploads/a.png", "/api/images/../a.png",
                "/api/images/%2e/a.png", valid + "?x=1", valid + "#anchor", valid + " ", "https://example.com/a.png")) {
            assertThat(catchThrowable(() -> service.validateSingleUploadUrl(invalid))).isInstanceOf(BizException.class);
        }
        for (String invalid : List.of(valid + ",https://example.com/a.png", valid + ", " + valid,
                valid + ",," + valid, valid + ",")) {
            assertThat(catchThrowable(() -> service.validateUploadUrls(invalid))).isInstanceOf(BizException.class);
        }
    }

    @Test
    void storesAllSupportedImageMagicHeadersAndExactSizeLimit() throws IOException {
        record Sample(String filename, byte[] bytes, String expectedExt) {
        }
        List<Sample> samples = List.of(
                new Sample("a.jpg", JPEG_MIN_BYTES, "jpg"),
                new Sample("b.jpeg", JPEG_BYTES, "jpeg"),
                new Sample("c.png", PNG_BYTES, "png"),
                new Sample("d.gif", GIF87_BYTES, "gif"),
                new Sample("e.gif", GIF89_BYTES, "gif"),
                new Sample("f.webp", WEBP_BYTES, "webp")
        );

        Path base = tempDir.toAbsolutePath().normalize();
        for (Sample sample : samples) {
            MockMultipartFile file = new MockMultipartFile("file", sample.filename(), "application/octet-stream", sample.bytes());
            String url = service.store(file);
            assertThat(url).matches("^/api/uploads/\\d{4}/\\d{2}/\\d{2}/[0-9a-f]{32}\\." + sample.expectedExt() + "$");
            Path stored = base.resolve(url.substring("/api/uploads/".length())).normalize();
            assertThat(stored.startsWith(base)).isTrue();
            assertThat(Files.readAllBytes(stored)).isEqualTo(sample.bytes());
        }

        props.getUpload().setMaxSizeBytes(PNG_BYTES.length);
        String boundaryUrl = service.store(new MockMultipartFile("file", "exact.png", "image/png", PNG_BYTES));
        assertThat(boundaryUrl).endsWith(".png");
    }

    @Test
    void stripsPathPrefixesAndNormalizesExtensionSafelyWithinBaseDir() throws IOException {
        Path base = tempDir.toAbsolutePath().normalize();
        for (String name : List.of("/a.png", ".png", "../../a.png", "C:\\evil\\a.png", "a..b.PNG")) {
            MockMultipartFile file = new MockMultipartFile("file", name, "image/png", PNG_BYTES);
            String url = service.store(file);
            assertThat(url).matches("^/api/uploads/\\d{4}/\\d{2}/\\d{2}/[0-9a-f]{32}\\.png$");
            Path stored = base.resolve(url.substring("/api/uploads/".length())).normalize();
            assertThat(stored.startsWith(base)).isTrue();
            assertThat(Files.exists(stored)).isTrue();
        }
    }

    @Test
    void rejectsEmptyOversizeAndInvalidFilenameOrExtensionWithExactReasons() {
        assertThat(catchThrowable(() -> service.store(null)))
                .isInstanceOf(BizException.class)
                .hasMessage("请选择要上传的文件");
        MultipartFile empty = new MockMultipartFile("file", "empty.png", "image/png", new byte[0]);
        assertThat(catchThrowable(() -> service.store(empty)))
                .isInstanceOf(BizException.class)
                .hasMessage("请选择要上传的文件");

        props.getUpload().setMaxSizeBytes(2 * 1024L * 1024L);
        byte[] oversizeBytes = new byte[2 * 1024 * 1024 + 1];
        System.arraycopy(PNG_BYTES, 0, oversizeBytes, 0, PNG_BYTES.length);
        MultipartFile oversize = new MockMultipartFile("file", "big.png", "image/png", oversizeBytes);
        assertThat(catchThrowable(() -> service.store(oversize)))
                .isInstanceOf(BizException.class)
                .hasMessage("文件不能超过 2MB");

        props.getUpload().setMaxSizeBytes(1024L);
        MultipartFile nullNameFile = mock(MultipartFile.class);
        when(nullNameFile.isEmpty()).thenReturn(false);
        when(nullNameFile.getSize()).thenReturn((long) PNG_BYTES.length);
        when(nullNameFile.getOriginalFilename()).thenReturn(null);
        assertThat(catchThrowable(() -> service.store(nullNameFile)))
                .isInstanceOf(BizException.class)
                .hasMessage("无法识别文件类型");

        for (String missingExt : new String[]{"noext", "trailing.", "dir.png/noext"}) {
            MultipartFile badFile = new MockMultipartFile("file", missingExt, "image/png", PNG_BYTES);
            assertThat(catchThrowable(() -> service.store(badFile)))
                    .isInstanceOf(BizException.class)
                    .hasMessage("文件缺少扩展名");
        }

        for (String badExt : new String[]{"evil.svg", "evil.html", "evil.png\0"}) {
            MultipartFile badFile = new MockMultipartFile("file", badExt, "image/png", PNG_BYTES);
            assertThat(catchThrowable(() -> service.store(badFile)))
                    .isInstanceOf(BizException.class)
                    .hasMessageContaining("仅支持");
        }
    }

    @Test
    void rejectsFakeMagicHeadersAndTruncatedWebp() {
        record BadPayload(String name, byte[] bytes) {
        }
        List<BadPayload> invalidPayloads = List.of(
                new BadPayload("fake.png", "plain-text-not-png".getBytes(StandardCharsets.UTF_8)),
                new BadPayload("short.jpg", new byte[]{(byte) 0xff, (byte) 0xd8}),
                new BadPayload("bad.jpeg", new byte[]{(byte) 0xff, (byte) 0xd8, 0x00}),
                new BadPayload("bad.gif", "GIF88a_invalid".getBytes(StandardCharsets.ISO_8859_1)),
                new BadPayload("trunc.webp", "RIFF1234WEB".getBytes(StandardCharsets.ISO_8859_1)),
                new BadPayload("notwebp.webp", "RIFF1234ABCD".getBytes(StandardCharsets.ISO_8859_1))
        );

        for (BadPayload payload : invalidPayloads) {
            MultipartFile file = new MockMultipartFile("file", payload.name(), "image/png", payload.bytes());
            assertThat(catchThrowable(() -> service.store(file)))
                    .isInstanceOf(BizException.class)
                    .hasMessage("图片内容与文件格式不符，请重新选择图片");
        }
    }

    @Test
    void mapsWriteIoExceptionTo500AndStreamReadIoExceptionToBizException() throws IOException {
        MultipartFile writeFail = mock(MultipartFile.class);
        when(writeFail.isEmpty()).thenReturn(false);
        when(writeFail.getSize()).thenReturn((long) PNG_BYTES.length);
        when(writeFail.getOriginalFilename()).thenReturn("ok.png");
        when(writeFail.getInputStream()).thenReturn(new ByteArrayInputStream(PNG_BYTES));
        doThrow(new IOException("disk full")).when(writeFail).transferTo(any(Path.class));

        Throwable writeErr = catchThrowable(() -> service.store(writeFail));
        assertThat(writeErr).isInstanceOf(BizException.class);
        assertThat(((BizException) writeErr).getCode()).isEqualTo(500);

        MultipartFile readFail = mock(MultipartFile.class);
        when(readFail.isEmpty()).thenReturn(false);
        when(readFail.getSize()).thenReturn((long) PNG_BYTES.length);
        when(readFail.getOriginalFilename()).thenReturn("ok.png");
        InputStream broken = mock(InputStream.class);
        when(broken.readNBytes(12)).thenThrow(new IOException("read error"));
        when(readFail.getInputStream()).thenReturn(broken);

        assertThat(catchThrowable(() -> service.store(readFail)))
                .isInstanceOf(BizException.class)
                .hasMessage("无法读取图片，请重新选择");
    }
}
