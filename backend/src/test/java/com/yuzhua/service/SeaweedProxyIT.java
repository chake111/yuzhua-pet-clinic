package com.yuzhua.service;

import com.yuzhua.common.BizException;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SeaweedProxyIT {
    private static final String ACCESS = "smoke";
    private static final String SECRET = "temporary-seaweed-local-smoke";

    @Test
    void realSeaweedPreservesObjectVersions() throws Exception {
        try (GenericContainer<?> weed = new GenericContainer<>("chrislusf/seaweedfs:4.57")
                     .withExposedPorts(8333)
                     .withEnv("AWS_ACCESS_KEY_ID", ACCESS).withEnv("AWS_SECRET_ACCESS_KEY", SECRET)
                     .withEnv("S3_BUCKET", "storage").withEnv("GOMEMLIMIT", "140MiB").withEnv("GOMAXPROCS", "2")
                     .withCreateContainerCmdModifier(cmd -> {
                         cmd.withEntrypoint("weed");
                         cmd.getHostConfig().withMemory(200L * 1024 * 1024);
                     })
                     .withCommand("mini", "-dir=/data", "-ip.bind=0.0.0.0", "-admin.ui=false", "-webdav=false",
                             "-mq.broker=false", "-master.telemetry=false")) {
            weed.start();
            var endpoint = URI.create("http://" + weed.getHost() + ":" + weed.getMappedPort(8333));
            checkStore(new SeaweedStore(endpoint, endpoint, ACCESS, SECRET), endpoint);
        }
    }

    private static void checkStore(SeaweedStore store, URI host) throws Exception {
        byte[] image = "GIF89asample".getBytes(StandardCharsets.US_ASCII);
        String suffix = "/1/" + UUID.randomUUID().toString().replace("-", "");
        String tmp = "tmp" + suffix;
        String saved = "protected" + suffix;
        var upload = host.resolve(store.uploadUrl(tmp));
        try (HttpClient client = HttpClient.newHttpClient()) {
            var response = client.send(HttpRequest.newBuilder(upload).PUT(HttpRequest.BodyPublishers.ofByteArray(image))
                    .header("Content-Type", "image/gif").build(), HttpResponse.BodyHandlers.ofString());
            assertThat(response.statusCode()).isEqualTo(200);
            String version = response.headers().firstValue("etag").orElseThrow().replace("\"", "");
            assertThatThrownBy(() -> store.read(tmp, version, image.length + 1))
                    .isInstanceOf(BizException.class).hasMessageContaining("大小");
            byte[] verified = store.read(tmp, version, image.length);
            assertThat(verified).isEqualTo(image);
            String stored = store.write(saved, "image/gif", verified);
            assertThat(store.read(saved, stored, image.length)).isEqualTo(image);
            byte[] replaced = image.clone();
            replaced[replaced.length - 1] ^= 1;
            var replay = client.send(HttpRequest.newBuilder(upload)
                    .PUT(HttpRequest.BodyPublishers.ofByteArray(replaced)).build(), HttpResponse.BodyHandlers.discarding());
            assertThat(replay.statusCode()).isEqualTo(200);
            assertThat(replay.headers().firstValue("etag").orElseThrow().replace("\"", "")).isNotEqualTo(version);
            assertThatThrownBy(() -> store.read(tmp, version, image.length)).isInstanceOf(BizException.class);
            var visible = client.send(HttpRequest.newBuilder(host.resolve(store.accessUrl(saved))).GET().build(),
                    HttpResponse.BodyHandlers.ofByteArray());
            assertThat(visible.statusCode()).isEqualTo(200);
            assertThat(visible.body()).isEqualTo(image);
            store.delete(tmp);
            store.delete(saved);
        }
    }
}
