import assert from 'node:assert/strict'
import { parseClinicTimestamp as parse } from '/project/frontend/src/utils/clinicTime.ts'
import { canSubmitPayment } from '/project/frontend/src/domain/paymentDeadline.ts'

const nan = value => assert.ok(Number.isNaN(parse(value)))
const tests = [
  () => ['2026-02-30T12:00Z', '2025-02-29T00:00:00Z'].forEach(nan),
  () => ['2024-04-31T23:59:59-07:00', '2024-02-30T01:00:00+08:00'].forEach(nan),
  () => ['2026-02-31T00:00:00+0800', '2026-09-31T00:00-0330'].forEach(nan),
  () => { nan('1900-02-29T23:00Z'); assert.equal(parse('2000-02-29T23:30:00-03:30'), Date.UTC(2000, 2, 1, 3)) },
  () => {
    const epoch = Date.UTC(2024, 1, 29, 4)
    for (const raw of ['2024-02-29T04:00Z', '2024-02-29 12:00:00+08:00', '2024-02-29T12:00:00+0800', '2024-02-29 12:00:00']) assert.equal(parse(raw), epoch)
  },
  () => { assert.equal(parse(0), 0); assert.equal(parse(new Date(0)), 0); for (const raw of [null, undefined, '', '2026-02-30', '2026-02-30T12:00']) nan(raw) },
  () => assert.equal(canSubmitPayment({ status: 0, payStatus: 0, payDeadline: '2026-02-30T23:59:00Z' }, Date.UTC(2026, 1, 28)), false),
  () => {
    for (let year = 1996; year <= 2036; year++) for (let month = 1; month <= 12; month++) {
      const last = new Date(Date.UTC(year, month, 0)).getUTCDate()
      const date = day => String(year) + '-' + String(month).padStart(2, '0') + '-' + day + 'T23:00:00-0500'
      assert.equal(parse(date(last)), Date.UTC(year, month - 1, last + 1, 4))
      nan(date(last + 1))
    }
  }
]
console.log(JSON.stringify(tests.map(fn => { try { fn(); return 1 } catch { return 0 } })))
