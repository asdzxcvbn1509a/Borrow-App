// POST /api/loans ผ่านบัญชีนักศึกษา (002 US2 ข้อ 4–8, FR-013, FR-015–FR-017, FR-022, SC-004, research R6)
// วันนี้คือจันทร์ 7 ธ.ค. 2026

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';

import { FIELD_MESSAGES as M, ERROR_MESSAGES } from '../../shared/messages.js';
import {
  setupDb, resetDb, teardown, startApp, api, bookingBody, insertLoan, findLoan, snapshot, pool, registerStudent,
  loginAdmin,
} from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(teardown);

const LOAN_CODE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;

/** POST /api/loans ด้วย cookie ที่กำหนด (undefined คือไม่ส่ง cookie) */
function postLoan(body, cookie) {
  return api('POST', '/api/loans', { body, cookie });
}

function assertLoginRequired(res, label) {
  assert.equal(res.status, 401, label);
  assert.deepEqual(res.body, { error: { code: 'LOGIN_REQUIRED', message: ERROR_MESSAGES.LOGIN_REQUIRED } }, label);
}

async function loanCount(where = 'TRUE', params = []) {
  const { rows } = await pool.query(`SELECT COUNT(*) AS n FROM loans WHERE ${where}`, params);
  return rows[0].n;
}

async function accountId(studentId) {
  const { rows } = await pool.query('SELECT id FROM student_accounts WHERE student_id = ?', [studentId]);
  return rows[0]?.id;
}

/**
 * รอจนมีคำสั่งที่มีข้อความ fragment กำลังรอ lock ของ InnoDB (ไม่เกิน 5 วินาที)
 * อ่านจาก performance_schema.data_lock_waits ซึ่งเป็นข้อมูลสด ไม่ใช้ information_schema.INNODB_TRX
 * เพราะ INNODB_TRX มาจาก cache ที่ไม่อัปเดตเลยถ้าถูกอ่านถี่กว่าทุก 0.1 วินาที
 */
async function waitForLockWait(fragment) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    const { rows } = await pool.query(
      `SELECT COUNT(*) AS n
         FROM performance_schema.data_lock_waits w
         JOIN performance_schema.threads t ON t.THREAD_ID = w.REQUESTING_THREAD_ID
        WHERE t.PROCESSLIST_INFO LIKE ?`,
      [`%${fragment}%`],
    );
    if (rows[0].n > 0) return;
    await delay(20);
  }
  throw new Error(`ไม่พบคำสั่ง "${fragment}" ที่รอ lock ภายใน 5 วินาที`);
}

test('ไม่มี cookie หรือ cookie ใช้ไม่ได้ได้ 401 LOGIN_REQUIRED ทั้งเมื่อ body ถูกและผิด และไม่เขียนฐานข้อมูล (US2 ข้อ 5, FR-012, FR-013)', async () => {
  // การจองที่ไม่มีคนมารับ: ถ้า route เรียก sweep() ก่อนตรวจสิทธิ์ snapshot จะเปลี่ยน
  await insertLoan({ assetCode: 'ARD-006', pickupDate: '2026-12-04', returnDate: '2026-12-08' });
  const adminCookie = await loginAdmin();
  const before = await snapshot();
  const bodies = [
    bookingBody(),
    bookingBody({ typeId: 99 }),
    bookingBody({ pickupDate: '2026-12-12', returnDate: '2026-12-14' }),
    { typeId: 'x' },
    {},
    [],
  ];
  const cookies = [undefined, 'student_session=not-a-token', `student_session=${'A'.repeat(43)}`, adminCookie];
  for (const cookie of cookies) {
    for (const body of bodies) {
      assertLoginRequired(await postLoan(body, cookie), `${cookie?.split('=')[0]} ${JSON.stringify(body).slice(0, 60)}`);
    }
  }
  assert.deepEqual(await snapshot(), before);
});

test('cookie ที่ออกจากระบบแล้ว session ที่หมดอายุ และ cookie ของบัญชีที่ถูกลบได้ 401 LOGIN_REQUIRED และไม่สร้างการยืม (US2 ข้อ 8, FR-009, FR-010)', async () => {
  const loggedOut = await registerStudent();
  assert.equal((await api('POST', '/api/auth/logout', { cookie: loggedOut.cookie })).status, 204);

  const expired = await registerStudent();
  await pool.query(
    `UPDATE student_sessions
        SET created_at = UTC_TIMESTAMP(3) - INTERVAL 8 DAY, expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 DAY
      WHERE account_id = ?`,
    [await accountId(expired.studentId)],
  );

  const deleted = await registerStudent();
  await pool.query('DELETE FROM student_accounts WHERE student_id = ?', [deleted.studentId]);

  const before = await snapshot();
  for (const [label, account] of [['logged out', loggedOut], ['expired', expired], ['deleted', deleted]]) {
    assertLoginRequired(await postLoan(bookingBody({ studentId: account.studentId }), account.cookie), label);
    assertLoginRequired(await postLoan({}, account.cookie), label);
  }
  assert.deepEqual(await snapshot(), before);
});

test('เข้าสู่ระบบแล้วจองได้ 201 ในรูปเดิมของ 001 โดยใช้ชื่อ รหัสนักศึกษา และอีเมลของบัญชี แม้ body แนบค่าอื่นมา (US2 ข้อ 4 และ 6, FR-015, FR-016)', async () => {
  const account = await registerStudent({
    fullName: '  สมหญิง รักเรียน ', studentId: '6501112222', email: ' Somying@Example.com ',
  });
  // รับพฤหัส 10 คืนอังคาร 15 = 4 วันทำการ
  const body = bookingBody({
    typeId: 1, pickupDate: '2026-12-10', returnDate: '2026-12-15',
    fullName: 'คนอื่น แอบอ้าง', studentId: '6509998888', email: 'other@example.com',
  });
  const res = await postLoan(body, account.cookie);
  assert.equal(res.status, 201);
  assert.match(res.body.loanCode, LOAN_CODE);
  assert.deepEqual({ ...res.body, loanCode: 'X' }, {
    loanCode: 'X',
    status: 'booked',
    type: { id: 1, name: 'กล้อง DSLR' },
    assetCode: 'DSLR-001',
    pickupDate: '2026-12-10',
    returnDate: '2026-12-15',
    businessDays: 4,
    fullName: 'สมหญิง รักเรียน',
    studentIdMasked: '******2222',
  });

  const row = await findLoan(res.body.loanCode);
  assert.deepEqual(
    { fullName: row.full_name, studentId: row.student_id, email: row.email, accountId: row.account_id },
    { fullName: 'สมหญิง รักเรียน', studentId: '6501112222', email: 'Somying@Example.com', accountId: await accountId('6501112222') },
  );
  assert.equal(row.request_id, body.requestId);
  assert.equal(await loanCount('student_id = ? OR email = ?', ['6509998888', 'other@example.com']), 0);
});

test('จองหลายรายการจากหลายบัญชีแล้ว ทุกการยืมที่ผูกบัญชีมีชื่อ รหัสนักศึกษา และอีเมลตรงกับบัญชี (SC-004)', async () => {
  const accounts = [];
  for (let i = 1; i <= 3; i += 1) accounts.push(await registerStudent({ fullName: `นักศึกษา คนที่ ${i}` }));
  for (const account of accounts) {
    for (const typeId of [1, 2, 4]) {
      const fake = { fullName: 'ชื่อ ปลอม', studentId: '6599990000', email: 'fake@example.com' };
      const res = await postLoan(bookingBody({ typeId, ...fake }), account.cookie);
      assert.equal(res.status, 201);
    }
  }
  assert.equal(await loanCount('account_id IS NOT NULL'), 9);
  const { rows } = await pool.query(
    `SELECT l.loan_code FROM loans l JOIN student_accounts a ON a.id = l.account_id
      WHERE l.full_name <> a.full_name OR l.student_id <> a.student_id OR l.email <> a.email`,
  );
  assert.deepEqual(rows, []);
});

test('การยืมเก่าที่ไม่มีบัญชีแต่รหัสนักศึกษาตรงกันนับตามกติกาของ 001 และข้อความไม่บอกรายละเอียดการยืมเก่า (US2 ข้อ 7, FR-017)', async () => {
  const studentId = '6501234567';
  const legacy = await insertLoan({ assetCode: 'DSLR-002', pickupDate: '2026-12-14', returnDate: '2026-12-15', studentId });
  const account = await registerStudent({ studentId });

  const camera = await postLoan(bookingBody({ typeId: 1, pickupDate: '2026-12-16', returnDate: '2026-12-17' }), account.cookie);
  assert.equal(camera.status, 409);
  assert.deepEqual(camera.body, {
    error: { code: 'ACTIVE_LOAN_SAME_TYPE', message: ERROR_MESSAGES.ACTIVE_LOAN_SAME_TYPE },
  });
  const tripod = await postLoan(bookingBody({ typeId: 2 }), account.cookie);
  assert.equal(tripod.status, 201);
  assert.equal((await findLoan(legacy.loan_code)).status, 'booked');

  const lateId = '6507654321';
  await insertLoan({ assetCode: 'PROJ-001', pickupDate: '2026-12-01', returnDate: '2026-12-04', status: 'picked_up', studentId: lateId });
  const late = await registerStudent({ studentId: lateId });
  for (const typeId of [1, 3]) {
    const res = await postLoan(bookingBody({ typeId }), late.cookie);
    assert.equal(res.status, 409);
    assert.deepEqual(res.body, { error: { code: 'OVERDUE_LOAN', message: ERROR_MESSAGES.OVERDUE_LOAN } });
  }
  assert.equal(await loanCount('account_id = ?', [await accountId(lateId)]), 0);
});

test('requestId เดิมของบัญชีเดียวกันได้ 200 พร้อมรายการเดิม ส่วน requestId ของบัญชีอื่นหรือของการยืมเก่าได้ 400 (FR-022, research R6)', async () => {
  const owner = await registerStudent();
  const other = await registerStudent();
  const body = bookingBody({ typeId: 2 });
  const first = await postLoan(body, owner.cookie);
  assert.equal(first.status, 201);
  const again = await postLoan(body, owner.cookie);
  assert.equal(again.status, 200);
  assert.deepEqual(again.body, first.body);

  const legacy = await insertLoan({ assetCode: 'ARD-001', pickupDate: '2026-12-14', returnDate: '2026-12-15' });
  const before = await snapshot();
  const cases = [
    ['การยืมของบัญชีอื่น', body, other.cookie],
    ['การยืมของบัญชีอื่น ช่องอื่นต่างไป', bookingBody({ typeId: 3, requestId: body.requestId.toUpperCase() }), other.cookie],
    ['การยืมเก่า', bookingBody({ typeId: 4, requestId: legacy.request_id }), owner.cookie],
    ['การยืมเก่า บัญชีอื่น', bookingBody({ typeId: 4, requestId: legacy.request_id }), other.cookie],
  ];
  for (const [label, requestBody, cookie] of cases) {
    const res = await postLoan(requestBody, cookie);
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR', label);
    assert.deepEqual(res.body.error.fields, { requestId: M.requestId.invalid }, label);
  }
  assert.deepEqual(await snapshot(), before);
});

test('สองบัญชีส่ง requestId เดียวกันพร้อมกัน มีการยืมรายการเดียว และบัญชีที่ไม่ใช่เจ้าของได้ 400 ทุกคำขอ (research R6)', async () => {
  const a = await registerStudent();
  const b = await registerStudent();
  const body = bookingBody({ typeId: 4, pickupDate: '2026-12-14', returnDate: '2026-12-16' });
  const senders = Array.from({ length: 8 }, (_, i) => (i % 2 === 0 ? a : b));
  const responses = await Promise.all(senders.map((account) => postLoan(body, account.cookie)));

  assert.equal(await loanCount(), 1);
  const { rows } = await pool.query(
    'SELECT a.student_id FROM loans l JOIN student_accounts a ON a.id = l.account_id WHERE l.request_id = ?',
    [body.requestId],
  );
  assert.equal(rows.length, 1);
  const owner = rows[0].student_id === a.studentId ? a : b;

  const ownerResponses = responses.filter((_, i) => senders[i] === owner);
  assert.deepEqual(ownerResponses.map((res) => res.status).sort(), [200, 200, 200, 201]);
  assert.equal(new Set(ownerResponses.map((res) => res.body.loanCode)).size, 1);
  for (const res of responses.filter((_, i) => senders[i] !== owner)) {
    assert.equal(res.status, 400);
    assert.deepEqual(res.body.error.fields, { requestId: M.requestId.invalid });
  }
});

test('บัญชีถูกลบระหว่างจองได้ 401 LOGIN_REQUIRED และไม่มีการยืมถูกสร้าง (research R6, Edge Cases)', async () => {
  const account = await registerStudent();
  const id = await accountId(account.studentId);
  const locker = await pool.connect();
  let pending;
  try {
    await locker.query('BEGIN');
    await locker.query('SELECT id FROM student_accounts WHERE id = ? FOR UPDATE', [id]);
    pending = postLoan(bookingBody({ typeId: 2 }), account.cookie);
    // การเพิ่มการยืมต้องรอ lock ของแถวบัญชีเพราะ FK loans_account_id_fkey
    await waitForLockWait('INSERT INTO loans');
    await locker.query('DELETE FROM student_accounts WHERE id = ?', [id]);
    await locker.query('COMMIT');
  } catch (err) {
    await locker.query('ROLLBACK');
    throw err;
  } finally {
    locker.release();
  }
  assertLoginRequired(await pending);
  assert.equal(await loanCount(), 0);
});
