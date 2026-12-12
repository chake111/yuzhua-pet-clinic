package com.yuzhua.service;

import com.yuzhua.common.BizException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;

final class GatewayHttp {
    private static final int TIMEOUT_SECONDS = 3;
    private static final HttpClient CLIENT = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(TIMEOUT_SECONDS)).build();
    static final ObjectMapper JSON = new ObjectMapper();

    private GatewayHttp() {}

    static HttpRequest.Builder post(String url, String body) {
        return HttpRequest.newBuilder(URI.create(url)).timeout(Duration.ofSeconds(TIMEOUT_SECONDS))
                .POST(HttpRequest.BodyPublishers.ofString(body));
    }

    static String send(HttpRequest.Builder request) {
        try {
            var response = CLIENT.send(request.build(), HttpResponse.BodyHandlers.ofString());
            if (response.statusCode() != 200) {
                throw unknown();
            }
            return response.body();
        } catch (InterruptedException ex) {
            Thread.currentThread().interrupt();
            throw unknown();
        } catch (IOException ex) {
            throw unknown();
        }
    }

    static String required(JsonNode node, String field) {
        String value = node.path(field).asString("");
        if (value.isBlank()) {
            throw unknown();
        }
        return value;
    }

    static BizException unknown() {
        return new BizException("渠道结果待核实，请稍后查询原订单");
    }
}
