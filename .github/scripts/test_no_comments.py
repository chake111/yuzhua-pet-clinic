import unittest

from unittest.mock import patch

from no_comments import check, comments


class CommentPolicy(unittest.TestCase):
    def test_comments(self):
        for lang, code in [
            ("java", b"/** note */\nclass A {} // note"),
            ("typescript", b"const a = 1 /* note */"),
            ("javascript", b"// note"),
            ("vue", b"<template><!-- note --></template>\n<script setup lang='ts'>// note\n</script>\n<style>/* note */</style>"),
            ("html", b"<!-- note -->"),
            ("xml", b"<!-- note --><a/>"),
            ("sql", b"-- note\nSELECT 1; /* note */ # note"),
            ("yaml", b"key: value # note"),
            ("bash", b"#!/bin/bash\necho hi # note"),
            ("python", b"#!/usr/bin/python\nx = 1 # note"),
            ("hash", b"# note"),
            ("dockerfile", b"# note\nFROM scratch"),
        ]:
            with self.subTest(lang=lang):
                self.assertEqual(len(list(comments(lang, code))), code.count(b"note"))

    def test_literals(self):
        for lang, code in [
            ("typescript", b"const x = /https?:\\/\\//; const y = `/* text */`"),
            ("java", b'class A { String url = "https://example.org"; }'),
            ("python", b'x = "# text"'),
            ("yaml", b'key: "# text"'),
            ("sql", b"SELECT '-- text', '# text', `#id`, 1--2;"),
        ]:
            with self.subTest(lang=lang):
                self.assertEqual(list(comments(lang, code)), [])

    def test_unchanged_file(self):
        with patch("no_comments.subprocess.check_output", return_value=b"old.java\0README.md\0"), \
                patch("no_comments.Path.read_bytes", return_value=b"class A {}\n/* old\ntext */"), \
                patch("builtins.print") as output:
            self.assertTrue(check())
            self.assertIn("old.java:2", output.call_args_list[0].args[0])


if __name__ == "__main__":
    unittest.main()
