// GET /api/admin/day (US2 ข้อ 2, 6 และ 9, FR-022, FR-023, FR-029, FR-036, SC-011, หลักการ II)
// วันนี้คือจันทร์ 7 ธ.ค. 2026

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { FIELD_MESSAGES as M } from '../../shared/messages.js';
import { formatLoanCode } from '../../shared/validation.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, insertLoan, loginAdmin, findLoan, loanDates, snapshot, setToday,
} from './helpers.js';

let cookie;
before(async () => {
  await setupDb();
  await startApp();
  cookie = await loginAdmin();
});
beforeEach(resetDb);
after(teardown);

const codes = (list) => list.map((item) => item.loanCode).sort();

async function seedDay() {
  const a = await insertLoan({
    assetCode: 'DSLR-001', pickupDate: '2026-12-07', returnDate: '2026-12-09', studentId: '6501234567',
    fullName: 'สมชาย ใจดี', email: 'somchai@example.com',
  });
  const b = await insertLoan({ assetCode: 'TRIPOD-001', pickupDate: '2026-12-07', returnDate: '2026-12-07' });
  const c = await insertLoan({ assetCode: 'PROJ-001', pickupDate: '2026-12-03', returnDate: '2026-12-07', status: 'picked_up' });
  const d = await insertLoan({
    assetCode: 'ARD-001', pickupDate: '2026-12-07', returnDate: '2026-12-08', status: 'cancelled', cancelReason: 'student',
  });
  const e = await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-01', returnDate: '2026-12-04', status: 'picked_up' });
  const f = await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-07', returnDate: '2026-12-08' });
  return { a, b, c, d, e, f };
}

test('ไม่ส่ง date ได้วันนี้ พร้อมส่งมอบ รับคืน และเกินกำหนดคืน ที่ไม่รวมรายการที่ยกเลิกแล้ว (US2 ข้อ 2 และ 6)', async () => {
  const { a, b, c, e, f } = await seedDay();
  const res = await api('GET', '/api/admin/day', { cookie });
  assert.equal(res.status, 200);
  assert.equal(res.body.date, '2026-12-07');
  assert.equal(res.body.isToday, true);
  assert.deepEqual(codes(res.body.handovers), codes([a, b, f].map((l) => ({ loanCode: formatLoanCode(l.loan_code) }))));
  assert.deepEqual(codes(res.body.returns), codes([b, c].map((l) => ({ loanCode: formatLoanCode(l.loan_code) }))));
  assert.deepEqual(codes(res.body.overdue), [formatLoanCode(e.loan_code)]);
  assert.equal(res.body.overdue[0].isOverdue, true);

  const item = res.body.handovers.find((l) => l.loanCode === formatLoanCode(a.loan_code));
  assert.deepEqual(
    {
      loanCode: item.loanCode, status: item.status, fullName: item.fullName, studentId: item.studentId, email: item.email,
      type: item.type, assetCode: item.assetCode, pickupDate: item.pickupDate, returnDate: item.returnDate,
      itemStillOut: item.itemStillOut,
    },
    {
      loanCode: formatLoanCode(a.loan_code), status: 'booked', fullName: 'สมชาย ใจดี', studentId: '6501234567',
      email: 'somchai@example.com', type: { id: 1, name: 'กล้อง DSLR' }, assetCode: 'DSLR-001',
      pickupDate: '2026-12-07', returnDate: '2026-12-09', itemStillOut: false,
    },
  );
});

test('itemStillOut เป็นจริงเมื่อชิ้นของการจองยังอยู่กับการยืมอื่นที่รับไปแล้ว (FR-029)', async () => {
  const { a, f } = await seedDay();
  const res = await api('GET', '/api/admin/day', { cookie });
  const byCode = Object.fromEntries(res.body.handovers.map((l) => [l.loanCode, l]));
  assert.equal(byCode[formatLoanCode(f.loan_code)].itemStillOut, true);
  assert.equal(byCode[formatLoanCode(a.loan_code)].itemStillOut, false);
});

test('วันอื่นที่ไม่ใช่วันนี้ไม่มีส่วนเกินกำหนดคืน', async () => {
  const { a } = await seedDay();
  const res = await api('GET', '/api/admin/day?date=2026-12-09', { cookie });
  assert.equal(res.status, 200);
  assert.equal(res.body.isToday, false);
  assert.deepEqual(res.body.handovers, []);
  assert.deepEqual(codes(res.body.returns), [formatLoanCode(a.loan_code)]);
  assert.ok(!('overdue' in res.body));
});

test('ขึ้นวันใหม่แล้วการจองที่ไม่มีคนมารับถูกยกเลิกด้วยเหตุผล no_show และวันที่เหลือว่างให้จอง (US2 ข้อ 9, FR-036, SC-011)', async () => {
  const wednesday = await book({ typeId: 3, pickupDate: '2026-12-09', returnDate: '2026-12-11' });
  assert.equal(wednesday.status, 201);
  setToday('2026-12-10');
  const res = await api('GET', '/api/admin/day', { cookie });
  assert.equal(res.status, 200);
  const loan = await findLoan(wednesday.body.loanCode);
  assert.equal(loan.status, 'cancelled');
  assert.equal(loan.cancel_reason, 'no_show');
  assert.deepEqual(await loanDates(wednesday.body.loanCode), []);
  assert.deepEqual(res.body.handovers, []);

  // วันที่เหลือของชิ้นนั้นว่างให้จอง: จองโปรเจกเตอร์ทั้งสองเครื่องในวันพฤหัส–ศุกร์ได้
  assert.equal((await book({ typeId: 3, pickupDate: '2026-12-10', returnDate: '2026-12-11' })).status, 201);
  assert.equal((await book({ typeId: 3, pickupDate: '2026-12-10', returnDate: '2026-12-11' })).status, 201);
});

test('date ผิดรูปแบบได้ 400 และไม่เปลี่ยนฐานข้อมูลแม้มีการจองที่ไม่มีคนมารับ (หลักการ II)', async () => {
  const noShow = await insertLoan({ assetCode: 'ARD-002', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const before = await snapshot();
  for (const [query, message] of [
    ['date=2026-02-30', M.date.invalid],
    ['date=07-12-2026', M.date.invalid],
    ['date=', M.date.required],
    ['date=2026-12-07&date=2026-12-08', M.date.invalid],
  ]) {
    const res = await api('GET', `/api/admin/day?${query}`, { cookie });
    assert.equal(res.status, 400, query);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(res.body.error.fields, { date: message });
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await findLoan(noShow.loan_code)).status, 'booked');
});
