"""Negative controls for the archived assertion audit. All edits are in memory or temporary directories."""
import csv
import gzip
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

sys.dont_write_bytecode = True
import audit


class AuditControls(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.copy = Path(self.directory.name)

    def check_rows(self, filename, edit, operation):
        with (audit.HERE / filename).open(encoding='utf-8-sig', newline='') as data:
            rows = list(csv.reader(data))
        edit(rows)
        with (self.copy / filename).open('w', encoding='utf8', newline='') as out:
            csv.writer(out).writerows(rows)
        with patch.object(audit, 'HERE', self.copy):
            operation()

    def test_missing_or_double_counted_statement(self):
        with self.assertRaisesRegex(ValueError, 'partition'):
            self.check_rows('review.csv', lambda rows: rows.pop(), audit.decisions)
        with self.assertRaisesRegex(ValueError, 'duplicate review'):
            self.check_rows('review.csv', lambda rows: rows.append(rows[1]), audit.decisions)

    def test_unsupported_direct_claim(self):
        def promote(rows):
            rows[1][1] = 'D'
        with self.assertRaisesRegex(ValueError, 'case mismatch'):
            self.check_rows('review.csv', promote, audit.decisions)

    def test_wrong_method_or_wrong_assertion(self):
        reviews = audit.decisions()
        def validate():
            audit.focus_lines({519: ('page', [238])}, reviews)
        with self.assertRaisesRegex(ValueError, 'bad focus'):
            self.check_rows('focus.csv', lambda rows: rows[1].__setitem__(1, '385'), validate)
        with self.assertRaisesRegex(ValueError, 'not a check'):
            self.check_rows('focus.csv', lambda rows: rows[1].__setitem__(2, '99999'), validate)

    def test_case_names_and_check_locations_are_not_interchangeable(self):
        files = audit.sources()
        reviews = audit.decisions()
        runs = audit.load_runs()
        name = audit.keys()[590]
        path, begin, end = audit.scopes(files)[name][0]
        files[path][begin+1:end] = ['' if audit.CHECK.search(s) else s for s in files[path][begin+1:end]]
        with self.assertRaisesRegex(ValueError, 'empty assertion scope'):
            audit.check_sites(files, runs, reviews)

    def test_changed_assertion_body_invalidates_snapshot(self):
        files = audit.sources()
        reviews = audit.decisions()
        runs = audit.load_runs()
        _, valid = audit.check_sites(files, runs, reviews)
        path, begin, end = audit.scopes(files)[audit.keys()[589]][0]
        numbers = [i for i in range(begin, end) if 'assert.equal(ui.pageWidth, width)' in files[path][i]]
        self.assertEqual(len(numbers), 1)
        files[path][numbers[0]] = '    assert.equal(true, true)'
        _, tampered = audit.check_sites(files, runs, reviews)
        changed = [a[0] for a, b in zip(valid, tampered) if a[6] != b[6]]
        self.assertEqual(changed, [589])
        with patch.object(audit, 'HERE', self.copy):
            audit.table('evidence.csv', valid, False)
            with self.assertRaisesRegex(ValueError, 'out of date'):
                audit.table('evidence.csv', tampered, True)

    def test_unchanged_totals_do_not_prove_a_prior_test_ran(self):
        data = (audit.HERE / 'cases.log').read_text(encoding='utf8')
        name = audit.keys()[1]
        self.assertIn(name, data)
        (self.copy / 'cases.log').write_text(data.replace(name, 'differentTest'), encoding='utf8')
        with patch.object(audit, 'HERE', self.copy):
            with self.assertRaisesRegex(ValueError, 'prior result missing'):
                audit.load_runs()

    def test_rewritten_original_is_detected_even_if_new_checks_pass(self):
        rows = audit.decisions()
        _, evidence = audit.check_sites(audit.sources(), audit.load_runs(), rows)
        before = audit.sources(audit.BASE)
        path, begin, end = audit.scopes(before)[audit.keys()[11]][0]
        target, = [pos for pos in range(begin, end) if 'assertThrows(' in before[path][pos]]
        before[path][target] = '        assertTrue(true);'
        with self.assertRaisesRegex(ValueError, 'prior case body changed'):
            audit.original_methods(before, {11: 1}, evidence)

    def test_kill_requires_failure_evidence(self):
        runs = audit.load_runs()
        with gzip.open(audit.HERE / 'mutations.csv.gz', 'rt', encoding='utf-8-sig', newline='') as data:
            records = list(csv.reader(data))
        killed = next(row for row in records if 'KILLED' in row)
        killed[-1] = ''
        with gzip.open(self.copy / 'mutations.csv.gz', 'wt', encoding='utf8', newline='') as out:
            csv.writer(out).writerows(records)
        with patch.object(audit, 'HERE', self.copy):
            with self.assertRaisesRegex(ValueError, 'missing or duplicate failure evidence'):
                audit.validate_mutations(runs)


if __name__ == '__main__':
    unittest.main(verbosity=2)
