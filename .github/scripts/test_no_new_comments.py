import unittest

from no_new_comments import violations


class CommentPolicy(unittest.TestCase):
    def test_comments(self):
        for lang, code in [
            ("java", b"/** note */\nclass A {} // note"),
            ("typescript", b"const a = 1 /* note */"),
            ("javascript", b"// note"),
            ("vue", b"<template><!-- note --></template>\n<script setup lang='ts'>// note\n</script>\n<style>/* note */</style>"),
            ("html", b"<!-- note -->"),
            ("xml", b"<!-- note --><a/>"),
            ("sql", b"-- note\nSELECT 1; /* note */"),
            ("yaml", b"key: value # note"),
            ("bash", b"#!/bin/bash\necho hi # note"),
            ("python", b"#!/usr/bin/python\nx = 1 # note"),
            ("dockerfile", b"# note\nFROM scratch"),
        ]:
            with self.subTest(lang=lang):
                self.assertEqual(len(list(violations(lang, b"", code))), code.count(b"note"))

    def test_literals(self):
        for lang, code in [
            ("typescript", b"const x = /https?:\\/\\//; const y = `/* text */`"),
            ("java", b'class A { String url = "https://example.org"; }'),
            ("python", b'x = "# text"'),
            ("yaml", b'key: "# text"'),
            ("sql", b"SELECT '-- text';"),
        ]:
            with self.subTest(lang=lang):
                self.assertEqual(list(violations(lang, b"", code)), [])

    def test_history(self):
        before = b"/* old\ntext */"
        self.assertEqual(list(violations("java", before, b"")), [])
        self.assertEqual(list(violations("java", before, b"\n" + before)), [])
        self.assertEqual(list(violations("java", before, before + b"\n" + before)), [3])
        self.assertEqual(list(violations("java", before, b"/* old\nchanged */")), [1])


if __name__ == "__main__":
    unittest.main()
