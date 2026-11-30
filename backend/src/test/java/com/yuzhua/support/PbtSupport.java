package com.yuzhua.support;

import com.yuzhua.common.BizException;
import com.yuzhua.security.LoginUser;
import com.yuzhua.security.UserContext;
import org.jspecify.annotations.NullMarked;
import org.jspecify.annotations.Nullable;

import java.lang.reflect.Proxy;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.ZoneId;
import java.util.List;
import java.util.SplittableRandom;
import java.util.stream.IntStream;
import java.util.stream.Stream;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.catchThrowable;

@NullMarked
public final class PbtSupport {

    public static final long DEFAULT_SEED = 20261130L;
    public static final int DEFAULT_TRIALS = 100;
    public static final int MUTATION_TRIALS = 30;
    private static final String SEED_ENV = "PBT_SEED";
    private static final String MUTATION_ENV = "MUTATION_MODE";
    private static final String MUTATION_ACTIVE = "1";

    private PbtSupport() {
    }

    public record Trial(int index, long rootSeed, long trialSeed) {

        public SplittableRandom random() {
            return new SplittableRandom(trialSeed);
        }

        public String label() {
            return "PBT_SEED=" + rootSeed + " trial=" + index + " subSeed=" + trialSeed;
        }

        @Override
        public String toString() {
            return label();
        }
    }

    public static long resolveSeed() {
        String raw = System.getenv(SEED_ENV);
        if (raw == null || raw.isBlank()) {
            return DEFAULT_SEED;
        }
        try {
            return Long.parseLong(raw.trim());
        } catch (NumberFormatException e) {
            throw new IllegalStateException("Invalid " + SEED_ENV + ": " + raw, e);
        }
    }

    public static int resolveTrialCount() {
        String raw = System.getenv(MUTATION_ENV);
        if (raw != null && MUTATION_ACTIVE.equals(raw.trim())) {
            return MUTATION_TRIALS;
        }
        return DEFAULT_TRIALS;
    }

    public static Stream<Trial> trials() {
        long seed = resolveSeed();
        int count = resolveTrialCount();
        SplittableRandom root = new SplittableRandom(seed);
        return IntStream.range(0, count)
                .mapToObj(i -> new Trial(i, seed, root.nextLong()));
    }

    public static int intRange(SplittableRandom rng, int minInclusive, int maxInclusive) {
        return rng.nextInt(minInclusive, maxInclusive + 1);
    }

    public static <T> T pick(SplittableRandom rng, List<T> items) {
        return items.get(rng.nextInt(items.size()));
    }

    public static String randomChars(SplittableRandom rng, String alphabet, int minLen, int maxLen) {
        int len = intRange(rng, minLen, maxLen);
        StringBuilder sb = new StringBuilder(len);
        for (int i = 0; i < len; i++) {
            sb.append(alphabet.charAt(rng.nextInt(alphabet.length())));
        }
        return sb.toString();
    }

    public static void withUserContext(LoginUser user, Runnable action) {
        UserContext.set(user);
        try {
            action.run();
        } finally {
            UserContext.clear();
        }
    }

    public static BizException expectBiz(String context, Runnable action) {
        Throwable thrown = catchThrowable(action::run);
        assertThat(thrown).as(context).isInstanceOf(BizException.class);
        return (BizException) thrown;
    }

    public static <T> T proxy(Class<T> type, MapperCall handler) {
        return type.cast(Proxy.newProxyInstance(type.getClassLoader(), new Class<?>[]{type},
                (p, method, args) -> handler.apply(method.getName(), args)));
    }

    public static LocalDate today() {
        return LocalDate.now(ZoneId.systemDefault());
    }

    public static LocalDateTime now() {
        return LocalDateTime.now(ZoneId.systemDefault());
    }

    @FunctionalInterface
    public interface MapperCall {
        @Nullable Object apply(String name, @Nullable Object[] args);
    }
}
