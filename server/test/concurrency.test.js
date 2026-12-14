// ด่านตรวจของ constitution หลักการ I: ไม่มีชิ้นใดถูกยืมซ้อนวัน แม้ส่งคำขอพร้อมกัน
// (FR-005, FR-010, FR-012, FR-015, SC-003, SC-004, SC-005)
// ตั้งแต่ 002 การจองต้องเข้าสู่ระบบ: สร้างบัญชีของทุกคำขอด้วย accountFor ก่อน
// คำขอจองจึงเริ่มพร้อมกันจริง ไม่ต้องรอการสมัครทีละคำขอ

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';

import { isUniqueViolation } from '../src/db.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, bookingBody, accountFor, insertLoan, findLoan, duplicateDays, pool,
} from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(async () => {
  await teardown();
});

const RANGE = { pickupDate: '2026-12-14', returnDate: '2026-12-16' };

function countBy(responses, pick) {
  const counts = {};
  for (const res of responses) {
    const key = pick(res);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

async function assertNoOverlap() {
  assert.deepEqual(await duplicateDays(), [], 'query Q4 ต้องไม่มีแถว (SC-005)');
}

/** body ของการจอง count รายการ (รหัสนักศึกษาคนละคน) พร้อมบัญชีที่สร้างไว้แล้วของทุกรายการ */
async function bodiesWithAccounts(count, overrides) {
  const bodies = Array.from({ length: count }, () => bookingBody(overrides));
  await Promise.all(bodies.map((body) => accountFor(body)));
  return bodies;
}

test('(1) INSERT แถว loan_days ที่ชิ้นและวันซ้ำ ฐานข้อมูลปฏิเสธด้วย duplicate key (1062) ของ loan_days_one_loan_per_item_per_day', async () => {
  const first = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-14', returnDate: '2026-12-14' });
  const second = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-15', returnDate: '2026-12-15' });
  await assert.rejects(
    pool.query('INSERT INTO loan_days (loan_id, equipment_id, loan_date) VALUES (?, ?, ?)', [
      second.id, first.equipment_id, '2026-12-14',
    ]),
    (err) => err.errno === 1062 && isUniqueViolation(err, 'loan_days_one_loan_per_item_per_day'),
  );
  await assertNoOverlap();
});

test('(1b) ย้ายการยืมไปชิ้นที่มีคนใช้วันเดียวกันด้วย UPDATE ตรงๆ: ON UPDATE CASCADE ชน UNIQUE ของ loan_days (1761) และ isUniqueViolation จับได้', async () => {
  // "เปลี่ยนชิ้น" อาศัย error นี้ตัดสินว่าชิ้นปลายทางไม่ว่าง (data-model.md "เปลี่ยนชิ้น", research R15)
  const taken = await insertLoan({ assetCode: 'DSLR-001', pickupDate: '2026-12-14', returnDate: '2026-12-15' });
  const moving = await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-15', returnDate: '2026-12-16' });
  await assert.rejects(
    pool.query('UPDATE loans SET equipment_id = ? WHERE id = ?', [taken.equipment_id, moving.id]),
    (err) => err.errno === 1761 && isUniqueViolation(err, 'loan_days_one_loan_per_item_per_day'),
  );
  assert.equal((await findLoan(moving.loan_code)).equipment_id, moving.equipment_id);
  await assertNoOverlap();
});

test('(2) จองจนเต็มแล้วจองช่วงที่ทับกันอีก ได้ 409 ไม่ใช่ 500', async () => {
  assert.equal((await book({ typeId: 3, pickupDate: '2026-12-14', returnDate: '2026-12-15' })).status, 201);
  assert.equal((await book({ typeId: 3, pickupDate: '2026-12-14', returnDate: '2026-12-15' })).status, 201);
  const overlap = await book({ typeId: 3, pickupDate: '2026-12-15', returnDate: '2026-12-16' });
  assert.equal(overlap.status, 409);
  assert.equal(overlap.body.error.code, 'NO_AVAILABILITY');
  await assertNoOverlap();
});

test('(3) 20 คำขอพร้อมกันแย่งชิ้นสุดท้าย ได้ 201 หนึ่งรายการและ 409 NO_AVAILABILITY 19 รายการ (SC-003)', async () => {
  assert.equal((await book({ typeId: 3, ...RANGE })).status, 201);
  const bodies = await bodiesWithAccounts(20, { typeId: 3, ...RANGE });
  const responses = await Promise.all(bodies.map((body) => book(body)));
  assert.deepEqual(countBy(responses, (r) => `${r.status} ${r.body?.error?.code ?? ''}`.trim()), {
    201: 1,
    '409 NO_AVAILABILITY': 19,
  });
  await assertNoOverlap();
});

test('(4) ว่าง N ชิ้นแล้วส่ง N คำขอพร้อมกัน ได้ 201 ครบและได้คนละชิ้น (SC-004, FR-010)', async () => {
  assert.equal((await book({ typeId: 4, ...RANGE })).status, 201);
  const bodies = await bodiesWithAccounts(5, { typeId: 4, ...RANGE });
  const responses = await Promise.all(bodies.map((body) => book(body)));
  assert.deepEqual(responses.map((r) => r.status), [201, 201, 201, 201, 201]);
  const assets = new Set(responses.map((r) => r.body.assetCode));
  assert.equal(assets.size, 5);
  assert.ok(![...assets].includes('ARD-001'));
  await assertNoOverlap();
});

test('(5) รหัสนักศึกษาเดียวกันจองประเภทเดียวกันพร้อมกัน สำเร็จรายการเดียว ที่เหลือได้ 409 ACTIVE_LOAN_SAME_TYPE (FR-012)', async () => {
  const studentId = '6509999999';
  const { cookie } = await accountFor(bookingBody({ studentId }));
  const responses = await Promise.all(
    Array.from({ length: 6 }, () => book({ typeId: 4, studentId, ...RANGE }, { cookie })),
  );
  assert.deepEqual(countBy(responses, (r) => `${r.status} ${r.body?.error?.code ?? ''}`.trim()), {
    201: 1,
    '409 ACTIVE_LOAN_SAME_TYPE': 5,
  });
  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM loans WHERE student_id = ?', [studentId]);
  assert.equal(rows[0].n, 1);
  await assertNoOverlap();
});

test('(6) requestId เดียวกันส่งพร้อมกัน มีการยืมรายการเดียวและทุกคำตอบได้รหัสการยืมเดียวกัน (FR-015)', async () => {
  const body = bookingBody({ typeId: 2, ...RANGE, requestId: randomUUID() });
  const { cookie } = await accountFor(body);
  const responses = await Promise.all(Array.from({ length: 8 }, () => api('POST', '/api/loans', { body, cookie })));
  assert.deepEqual(countBy(responses, (r) => r.status), { 200: 7, 201: 1 });
  assert.equal(new Set(responses.map((r) => r.body.loanCode)).size, 1);
  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM loans');
  assert.equal(rows[0].n, 1);
  await assertNoOverlap();
});
