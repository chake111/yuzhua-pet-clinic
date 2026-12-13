package com.yuzhua.service;

import com.yuzhua.common.BizException;
import com.yuzhua.dto.FileUploadDto;
import org.junit.jupiter.api.Test;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.Network;
import org.testcontainers.containers.wait.strategy.Wait;
import org.testcontainers.images.builder.Transferable;
import org.testcontainers.utility.MountableFile;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class SeaweedProxyIT {
    private static final String ACCESS = "smoke";
    private static final String SECRET = "temporary-seaweed-local-smoke";
    private static final String NGINX = "nginx:1.30-alpine";
    private static final String CONF = "/etc/nginx/conf.d/default.conf";

    @Test
    void realSeaweedAndBothProxiesPreserveVersionsAndHideQueryParameters() throws Exception {
        String outer = Files.readString(Path.of("../deploy/upgrade/edge-locations.conf"))
                .replace("127.0.0.1:8088", "inside:8080");
        try (Network network = Network.newNetwork();
             GenericContainer<?> weed = new GenericContainer<>("chrislusf/seaweedfs:4.57")
                     .withNetwork(network).withNetworkAliases("seaweedfs").withExposedPorts(8333)
                     .withEnv("AWS_ACCESS_KEY_ID", ACCESS).withEnv("AWS_SECRET_ACCESS_KEY", SECRET)
                     .withEnv("S3_BUCKET", "storage").withEnv("GOMEMLIMIT", "140MiB").withEnv("GOMAXPROCS", "2")
                     .withCreateContainerCmdModifier(cmd -> {
                         cmd.withEntrypoint("weed");
                         cmd.getHostConfig().withMemory(200L * 1024 * 1024);
                     })
                     .withCommand("mini", "-dir=/data", "-ip.bind=0.0.0.0", "-admin.ui=false", "-webdav=false",
                             "-mq.broker=false", "-master.telemetry=false");
             GenericContainer<?> inside = new GenericContainer<>(NGINX)
                     .withNetwork(network).withNetworkAliases("inside").withExposedPorts(8080)
                     .withCopyFileToContainer(MountableFile.forHostPath("../deploy/nginx/default.conf"), CONF)
                     .withCopyFileToContainer(MountableFile.forHostPath("../deploy/nginx/snippets"), "/etc/nginx/snippets")
                     .waitingFor(Wait.forHttp("/healthz"));
             GenericContainer<?> edge = new GenericContainer<>(NGINX)
                     .withNetwork(network).withExposedPorts(8080)
                     .withCopyToContainer(Transferable.of("server { listen 8080;\n" + outer + "\n}"), CONF)) {
            weed.start();
            inside.start();
            edge.start();
            var host = URI.create("http://" + edge.getHost() + ":" + edge.getMappedPort(8080));
            var endpoint = URI.create("http://" + weed.getHost() + ":" + weed.getMappedPort(8333));
            checkStore(new SeaweedStore(endpoint, host, ACCESS, SECRET), host);
            assertThat(inside.getLogs()).doesNotContain("X-Amz-Signature");
            assertThat(edge.getLogs()).doesNotContain("X-Amz-Signature");
            assertThat(weed.execInContainer("sh", "-c", "wget -q -O /dev/null http://127.0.0.1:9333/cluster/status "
                    + "&& nc -z 127.0.0.1 8333").getExitCode()).isZero();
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
            assertThat(visible.headers().firstValue("cache-control")).hasValue("private, no-store");
            var denied = client.send(HttpRequest.newBuilder(host.resolve("/storage/" + saved)).GET().build(),
                    HttpResponse.BodyHandlers.discarding());
            assertThat(denied.statusCode()).isBetween(400, 499);
            assertThat(client.send(HttpRequest.newBuilder(upload).GET().build(),
                    HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(405);
            assertThat(client.send(HttpRequest.newBuilder(host.resolve(store.accessUrl(saved)))
                    .PUT(HttpRequest.BodyPublishers.ofByteArray(replaced)).build(),
                    HttpResponse.BodyHandlers.discarding()).statusCode()).isEqualTo(405);
            assertThat(uploadSize(client, upload, FileUploadDto.MAX_BYTES)).isEqualTo(200);
            assertThat(uploadSize(client, upload, FileUploadDto.MAX_BYTES + 1)).isEqualTo(413);
            store.delete(tmp);
            store.delete(saved);
        }
    }

    private static int uploadSize(HttpClient client, URI upload, int size) throws Exception {
        return client.send(HttpRequest.newBuilder(upload).expectContinue(true)
                .PUT(HttpRequest.BodyPublishers.ofByteArray(new byte[size])).build(),
                HttpResponse.BodyHandlers.discarding()).statusCode();
    }
}
