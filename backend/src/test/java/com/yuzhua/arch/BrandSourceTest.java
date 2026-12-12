package com.yuzhua.arch;

import com.yuzhua.props.BrandProperties;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;

import java.lang.classfile.ClassFile;
import java.lang.classfile.constantpool.Utf8Entry;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.regex.Pattern;

import static org.junit.jupiter.api.Assertions.assertFalse;

@Tag("meta")
class BrandSourceTest {

    @Test
    void productionClassesUseConfiguredBrand() throws Exception {
        var owner = BrandProperties.class;
        var classes = Path.of(owner.getProtectionDomain().getCodeSource().getLocation().toURI());
        var source = classes.resolve(owner.getName().replace('.', '/') + ".class");
        var names = Pattern.compile("\\|").splitAsStream(new BrandProperties().getFullName())
                .filter(name -> !name.isBlank()).toList();
        try (var files = Files.walk(classes.resolve("com/yuzhua"))) {
            for (var file : files.filter(path -> path.toString().endsWith(".class")).toList()) {
                if (file.equals(source)) {
                    continue;
                }
                for (var entry : ClassFile.of().parse(file).constantPool()) {
                    if (entry instanceof Utf8Entry text) {
                        for (var name : names) {
                            assertFalse(text.stringValue().contains(name), () -> classes.relativize(file) + " 需从 BrandProperties 取品牌文案");
                        }
                    }
                }
            }
        }
    }
}
