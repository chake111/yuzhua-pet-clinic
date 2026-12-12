package com.yuzhua.task;

import com.rabbitmq.client.Channel;
import com.rabbitmq.client.Connection;
import com.rabbitmq.client.ConnectionFactory;
import com.rabbitmq.client.MessageProperties;
import com.yuzhua.service.PaymentRecovery;
import jakarta.annotation.PreDestroy;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.jspecify.annotations.Nullable;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;

@Component
@RequiredArgsConstructor
@Slf4j
@ConditionalOnProperty(name = "yuzhua.mq.enabled", havingValue = "true")
public class PaymentOutboxTask {
    private static final int TIMEOUT_MS = 3000;
    private static final int LEASE_SECONDS = 5;
    private static final String LEASE = "payment.publish";
    private static final String QUEUE = "clinic.payment.v5";
    private static final String DEAD = QUEUE + ".dead";
    private final SchedulerLease leases;
    private final PaymentRecovery events;
    private final AtomicBoolean running = new AtomicBoolean();
    private final AtomicBoolean returned = new AtomicBoolean();
    @Value("${spring.rabbitmq.host:localhost}")
    private String host = "";
    @Value("${spring.rabbitmq.port:5672}")
    private int port;
    @Value("${spring.rabbitmq.username:guest}")
    private String username = "";
    @Value("${spring.rabbitmq.password:guest}")
    private String password = "";
    private @Nullable Connection connection;
    private @Nullable Channel publisher;
    private @Nullable Channel consumer;

    @Scheduled(fixedDelay = 1500, initialDelay = 1000)
    public void tick() {
        if (running.compareAndSet(false, true)) {
            Thread.startVirtualThread(this::publish);
        }
    }

    private void publish() {
        try {
            if (leases.tryAcquire(LEASE, LEASE_SECONDS)) {
                try {
                    sendBatch();
                } finally {
                    leases.release(LEASE);
                }
            }
        } finally {
            running.set(false);
        }
    }

    private void sendBatch() {
        var batch = events.pendingEvents();
        if (batch.isEmpty()) {
            try {
                connect();
            } catch (IOException | TimeoutException | RuntimeException ex) {
                close();
                log.debug("消息队列重连等待中", ex);
            }
        }
        for (String event : batch) {
            try {
                var channel = connect();
                returned.set(false);
                channel.basicPublish("", QUEUE, true, MessageProperties.PERSISTENT_TEXT_PLAIN,
                        event.getBytes(StandardCharsets.UTF_8));
                channel.waitForConfirmsOrDie(TIMEOUT_MS);
                if (returned.get()) {
                    throw new IOException("消息未路由");
                }
                events.sent(event);
            } catch (IOException | TimeoutException | RuntimeException | InterruptedException ex) {
                if (ex instanceof InterruptedException) {
                    Thread.currentThread().interrupt();
                }
                close();
                events.failed(event);
                log.warn("消息待重投 {} {}", event, ex.getClass().getSimpleName());
                return;
            }
        }
    }

    private synchronized Channel connect() throws IOException, TimeoutException {
        if (publisher != null && publisher.isOpen() && consumer != null && consumer.isOpen()) {
            return publisher;
        }
        close();
        var factory = new ConnectionFactory();
        factory.setConnectionTimeout(TIMEOUT_MS);
        factory.setHandshakeTimeout(TIMEOUT_MS);
        factory.setHost(host);
        factory.setPort(port);
        factory.setUsername(username);
        factory.setPassword(password);
        factory.setAutomaticRecoveryEnabled(false);
        connection = factory.newConnection();
        Channel out = connection.createChannel();
        out.queueDeclare(DEAD, true, false, false, Map.of());
        out.queueDeclare(QUEUE, true, false, false, Map.of("x-dead-letter-exchange", "", "x-dead-letter-routing-key", DEAD));
        out.confirmSelect();
        out.addReturnListener(returnedMessage -> returned.set(true));
        Channel in = connection.createChannel();
        in.basicQos(1);
        in.basicConsume(QUEUE, false, (tag, delivery) -> {
            long deliveryTag = delivery.getEnvelope().getDeliveryTag();
            try {
                events.consume(new String(delivery.getBody(), StandardCharsets.UTF_8));
                in.basicAck(deliveryTag, false);
            } catch (RuntimeException ex) {
                in.basicNack(deliveryTag, false, !delivery.getEnvelope().isRedeliver());
                log.error("消费失败，数据库补偿保持运行", ex);
            }
        }, tag -> close());
        consumer = in;
        publisher = out;
        return out;
    }

    @PreDestroy
    public synchronized void close() {
        if (connection != null) {
            connection.abort(TIMEOUT_MS);
            connection = null;
        }
        publisher = null;
        consumer = null;
    }
}
