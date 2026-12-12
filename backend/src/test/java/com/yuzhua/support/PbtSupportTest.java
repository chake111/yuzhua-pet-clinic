package com.yuzhua.support;

import org.junit.jupiter.api.Test;

import java.nio.file.Path;
import java.util.concurrent.TimeUnit;

import static org.assertj.core.api.Assertions.assertThat;

class PbtSupportTest {
    @Test
    void trialSequencesAreReproducibleAndMutationRunsUseTheShortPrefix() throws Exception {
        String baseline = sequence(null, false);
        assertThat(baseline.lines().count()).isEqualTo(100);
        assertThat(baseline).startsWith("PBT_SEED=20261130 trial=0 subSeed=");
        String custom = sequence("42", false);
        String reduced = sequence("42", true);
        assertThat(reduced.lines().count()).isEqualTo(30);
        assertThat(reduced).startsWith("PBT_SEED=42 trial=0 subSeed=");
        assertThat(custom).startsWith(reduced);
        assertThat(custom.lines().count()).isEqualTo(100);
    }

    private static String sequence(String seed, boolean mutation) throws Exception {
        ProcessBuilder builder = new ProcessBuilder(Path.of(System.getProperty("java.home"), "bin", "java").toString(),
                "-cp", System.getProperty("java.class.path"), PbtSupportTest.class.getName());
        var env = builder.environment();
        if (seed == null) {
            env.remove("PBT_SEED");
        } else {
            env.put("PBT_SEED", seed);
        }
        env.put("MUTATION_MODE", mutation ? "1" : "0");
        Process run = builder.redirectError(ProcessBuilder.Redirect.INHERIT).start();
        try {
            var output = new String(run.getInputStream().readAllBytes(), java.nio.charset.StandardCharsets.UTF_8);
            assertThat(run.waitFor(20, TimeUnit.SECONDS)).isTrue();
            assertThat(run.exitValue()).isZero();
            return output;
        } finally {
            run.destroyForcibly();
        }
    }

    public static void main(String[] args) {
        PbtSupport.trials().forEach(trial -> System.out.println(trial.label()));
    }
}
