// ยกเลิกการจองที่ไม่มีคนมารับ (FR-036, SC-011, research R4)

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { sweepNoShows, createSweep } from '../src/middleware/sweep.js';
import { clock } from '../src/clock.js';
import {
  DEFAULT_TODAY,
  setupDb,
  resetDb,
  teardown,
  pool,
  setToday,
  insertLoan,
  findLoan,
  loanDates,
  snapshot,
} from './helpers.js';

before(setupDb);
beforeEach(resetDb);
after(teardown);

test('ยกเลิกการจองที่เลยวันรับแล้ว ด้วยเหตุผล no_show และคืนทุกวัน ส่วนการจองที่รับวันนี้ไม่เปลี่ยน', async () => {
  // วันนี้คือจันทร์ 7 ธ.ค. 2026
  const missed = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const dueToday = await insertLoan({ assetCode: 'DSLR-002', pickupDate: DEFAULT_TODAY, returnDate: '2026-12-09' });

  await sweepNoShows(pool, DEFAULT_TODAY);

  const missedAfter = await findLoan(missed.loan_code);
  assert.equal(missedAfter.status, 'cancelled');
  assert.equal(missedAfter.cancel_reason, 'no_show');
  assert.ok(missedAfter.cancelled_at instanceof Date);
  assert.deepEqual(await loanDates(missed.loan_code), []);

  assert.deepEqual(await findLoan(dueToday.loan_code), dueToday);
  assert.deepEqual(await loanDates(dueToday.loan_code), ['2026-12-07', '2026-12-08', '2026-12-09']);

  // รันซ้ำได้โดยไม่เกิดผลซ้ำ
  const before = await snapshot();
  await sweepNoShows(pool, DEFAULT_TODAY);
  assert.deepEqual(await snapshot(), before);
});

test('ไม่แตะการยืมที่รับไปแล้ว คืนแล้ว หรือยกเลิกแล้ว แม้วันรับอยู่ก่อนวันนี้', async () => {
  const pickedUp = await insertLoan({
    assetCode: 'TRIPOD-001', pickupDate: '2026-12-02', returnDate: '2026-12-04', status: 'picked_up',
  });
  const returned = await insertLoan({
    assetCode: 'TRIPOD-002', pickupDate: '2026-12-01', returnDate: '2026-12-03', status: 'returned',
  });
  const cancelled = await insertLoan({
    assetCode: 'TRIPOD-003', pickupDate: '2026-12-01', returnDate: '2026-12-02', status: 'cancelled', cancelReason: 'student',
  });

  const before = await snapshot();
  await sweepNoShows(pool, DEFAULT_TODAY);
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(pickedUp.loan_code)).status, 'picked_up');
  assert.equal((await findLoan(returned.loan_code)).status, 'returned');
  assert.equal((await findLoan(cancelled.loan_code)).cancel_reason, 'student');
});

test('createSweep ใช้วันนี้จาก clock: เมื่อขึ้นวันใหม่ การจองของเมื่อวานถูกยกเลิก', async () => {
  const loan = await insertLoan({ assetCode: 'ARD-001', pickupDate: DEFAULT_TODAY, returnDate: '2026-12-08' });
  const sweep = createSweep({ pool, clock });

  await sweep();
  assert.equal((await findLoan(loan.loan_code)).status, 'booked');

  setToday('2026-12-08');
  await sweep();
  const after = await findLoan(loan.loan_code);
  assert.equal(after.status, 'cancelled');
  assert.equal(after.cancel_reason, 'no_show');
  assert.deepEqual(await loanDates(loan.loan_code), []);
});
