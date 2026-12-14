// บัญชีนักศึกษาฝั่งเจ้าหน้าที่ (002 US4, FR-012, FR-025, FR-026, FR-028, FR-029, FR-031, research R7)
// GET /api/admin/accounts?q=, GET /api/admin/accounts/:id, POST /api/admin/accounts/:id/reset-code
// และ DELETE /api/admin/accounts/:id วันนี้คือจันทร์ 7 ธ.ค. 2026

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { ERROR_MESSAGES, FIELD_MESSAGES as M, NOT_FOUND_MESSAGES } from '../../shared/messages.js';
import { formatLoanCode, normalizeLoanCode } from '../../shared/validation.js';
import {
  setupDb, resetDb, teardown, startApp, api, book, insertLoan, findLoan, loanDates, snapshot, pool, registerStudent,
  loginStudent, loginAdmin, TEST_PASSWORD,
} from './helpers.js';

let adminCookie;
before(async () => {
  await setupDb();
  await startApp();
  adminCookie = await loginAdmin();
});
beforeEach(resetDb);
after(teardown);

const UNAUTHENTICATED = { error: { code: 'UNAUTHENTICATED', message: ERROR_MESSAGES.UNAUTHENTICATED } };
const ACCOUNT_NOT_FOUND = { error: { code: 'NOT_FOUND', message: NOT_FOUND_MESSAGES.account } };
const LOGIN_REQUIRED = { error: { code: 'LOGIN_REQUIRED', message: ERROR_MESSAGES.LOGIN_REQUIRED } };
/** ฟิลด์ของบัญชีตาม "ข้อมูลบัญชี" ใน contracts/rest-api.md */
const ACCOUNT_KEYS = ['createdAt', 'email', 'fullName', 'id', 'studentId'];
/** การยืมแบบเต็มของ 001 (GET /api/admin/loans/:code) ที่ไม่มี swaps */
const ADMIN_LOAN_KEYS = [
  'assetCode', 'cancelReason', 'cancelledAt', 'createdAt', 'email', 'fullName', 'isOverdue', 'itemStillOut', 'loanCode',
  'pickedUpAt', 'pickupDate', 'returnDate', 'returnedAt', 'returnedOn', 'status', 'studentId', 'type',
];
const RESET_CODE = /^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/;
const SIXTY_MINUTES = 60 * 60 * 1000;

function adminApi(method, path, options = {}) {
  return api(method, path, { cookie: adminCookie, ...options });
}

function searchAccount(q) {
  return adminApi('GET', `/api/admin/accounts?q=${encodeURIComponent(q)}`);
}

async function accountRow(studentId) {
  const { rows } = await pool.query('SELECT id, created_at FROM student_accounts WHERE student_id = ?', [studentId]);
  return rows[0] ?? null;
}

/** การยืมในรูปของ GET /api/admin/loans/:code โดยตัด swaps ออก */
async function adminLoan(code) {
  const res = await adminApi('GET', `/api/admin/loans/${formatLoanCode(code)}`);
  assert.equal(res.status, 200);
  const { swaps, ...loan } = res.body;
  assert.deepEqual(swaps, []);
  return loan;
}

function sha256(text) {
  return createHash('sha256').update(text, 'utf8').digest();
}

/** JSON ทั้งก้อนไม่มีรหัสผ่าน hash หรือรูป scrypt$ (FR-005, FR-025) */
function assertNoSecrets(body) {
  const json = JSON.stringify(body);
  assert.doesNotMatch(json, /password/i);
  assert.doesNotMatch(json, /hash/i);
  assert.ok(!json.includes('scrypt$'));
  assert.ok(!json.includes(TEST_PASSWORD));
}

/** การยืมที่ยังไม่จบของรหัสนักศึกษานี้ที่หลุดจากบัญชี ต้องไม่มี (research R7) */
async function orphanedActiveLoans(studentId) {
  const { rows } = await pool.query(
    `SELECT loan_code, status FROM loans
      WHERE student_id = ? AND status IN ('booked', 'picked_up') AND account_id IS NULL`,
    [studentId],
  );
  return rows;
}

test('ทุก endpoint ของบัญชีที่ไม่มี cookie เจ้าหน้าที่ รวมถึงที่มีแค่ cookie นักศึกษา ได้ 401 UNAUTHENTICATED ก่อนตรวจข้อมูล (FR-012, quickstart.md Q15)', async () => {
  const student = await registerStudent();
  const { id } = await accountRow(student.studentId);
  // การจองที่ไม่มีคนมารับ: ถ้าเรียก sweep() ก่อนตรวจสิทธิ์ snapshot จะเปลี่ยน
  await insertLoan({
    assetCode: 'ARD-006', pickupDate: '2026-12-04', returnDate: '2026-12-08', studentId: student.studentId, accountId: id,
  });
  const before = await snapshot();
  const requests = [
    ['GET', `/api/admin/accounts?q=${student.studentId}`],
    ['GET', '/api/admin/accounts'],
    ['GET', '/api/admin/accounts?q=abc'],
    ['GET', `/api/admin/accounts/${id}`],
    ['GET', '/api/admin/accounts/abc'],
    ['POST', `/api/admin/accounts/${id}/reset-code`],
    ['POST', '/api/admin/accounts/0/reset-code'],
    ['DELETE', `/api/admin/accounts/${id}`],
    ['DELETE', '/api/admin/accounts/2147483648'],
  ];
  const cookies = [undefined, 'admin_session=garbage', student.cookie, `${student.cookie}; admin_session=`];
  for (const [method, path] of requests) {
    for (const cookie of cookies) {
      const res = await api(method, path, { cookie });
      assert.equal(res.status, 401, `${method} ${path} ${cookie}`);
      assert.deepEqual(res.body, UNAUTHENTICATED);
    }
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await api('GET', '/api/auth/session', { cookie: student.cookie })).body.authenticated, true);
});

test('ค้นด้วยรหัสนักศึกษาหรืออีเมล (ตัวพิมพ์ต่างกันและมีช่องว่าง) ได้บัญชีและการยืมที่ยังไม่จบเรียงตามวันรับ โดยไม่มีรหัสผ่านหรือ hash (US4 ข้อ 1, FR-025)', async () => {
  const a = await registerStudent({ fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'Somchai@Example.com' });
  const { id, created_at: createdAt } = await accountRow(a.studentId);
  const owner = { studentId: a.studentId, fullName: 'สมชาย ใจดี', email: a.email };
  const tripod = await book({ typeId: 2, pickupDate: '2026-12-09', returnDate: '2026-12-10' }, { cookie: a.cookie });
  assert.equal(tripod.status, 201);
  // การจองของบัญชีอื่นไม่อยู่ในรายการ (จองก่อนเพิ่มการจองที่ไม่มีคนมารับ เพราะการจองเรียก sweep())
  assert.equal((await book({ typeId: 4, pickupDate: '2026-12-08', returnDate: '2026-12-09' })).status, 201);
  const overdue = await insertLoan({
    ...owner, assetCode: 'PROJ-001', pickupDate: '2026-12-02', returnDate: '2026-12-04', status: 'picked_up', accountId: id,
  });
  // ไม่อยู่ในรายการ: การจองที่ไม่มีคนมารับ (ถูกยกเลิกก่อนอ่าน) การยืมที่จบแล้ว และการยืมเก่าที่ไม่ผูกบัญชี
  const noShow = await insertLoan({
    ...owner, assetCode: 'ARD-003', pickupDate: '2026-12-04', returnDate: '2026-12-08', accountId: id,
  });
  await insertLoan({
    ...owner, assetCode: 'ARD-001', pickupDate: '2026-12-08', returnDate: '2026-12-09', status: 'cancelled',
    cancelReason: 'student', accountId: id,
  });
  await insertLoan({
    ...owner, assetCode: 'DSLR-002', pickupDate: '2026-12-01', returnDate: '2026-12-02', status: 'returned', accountId: id,
  });
  await insertLoan({ ...owner, assetCode: 'DSLR-001', pickupDate: '2026-12-10', returnDate: '2026-12-11' });

  const responses = [];
  for (const q of ['6501234567', ' 6501234567 ', 'Somchai@Example.com', '  somchai@EXAMPLE.com  ']) {
    const res = await searchAccount(q);
    assert.equal(res.status, 200, `${q}: ${JSON.stringify(res.body)}`);
    responses.push(res.body);
  }

  const swept = await findLoan(noShow.loan_code);
  assert.equal(swept.status, 'cancelled');
  assert.equal(swept.cancel_reason, 'no_show');

  const expected = {
    account: {
      id, fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'Somchai@Example.com', createdAt: createdAt.toISOString(),
    },
    activeLoans: [await adminLoan(overdue.loan_code), await adminLoan(tripod.body.loanCode)],
  };
  for (const body of responses) assert.deepEqual(body, expected);
  assert.deepEqual(Object.keys(responses[0].account).sort(), ACCOUNT_KEYS);
  for (const loan of responses[0].activeLoans) assert.deepEqual(Object.keys(loan).sort(), ADMIN_LOAN_KEYS);
  assert.deepEqual(
    responses[0].activeLoans.map((loan) => [loan.status, loan.isOverdue]),
    [['picked_up', true], ['booked', false]],
  );
  assertNoSecrets(responses[0]);
});

test('ค้นหรือเปิดบัญชีที่ไม่มีได้ 404 "ไม่พบบัญชีนี้" (FR-025, FR-026, FR-028)', async () => {
  const a = await registerStudent({ studentId: '6501234567', email: 'somchai@example.com' });
  const { id } = await accountRow(a.studentId);
  for (const q of ['6501234568', '650123456', 'somchai@example.co', 'nobody@example.com']) {
    const res = await searchAccount(q);
    assert.equal(res.status, 404, q);
    assert.deepEqual(res.body, ACCOUNT_NOT_FOUND);
  }
  const requests = [
    ['GET', `/api/admin/accounts/${id + 1}`],
    ['GET', '/api/admin/accounts/2147483647'],
    ['POST', `/api/admin/accounts/${id + 1}/reset-code`],
    ['DELETE', `/api/admin/accounts/${id + 1}`],
  ];
  for (const [method, path] of requests) {
    const res = await adminApi(method, path);
    assert.equal(res.status, 404, `${method} ${path}`);
    assert.deepEqual(res.body, ACCOUNT_NOT_FOUND);
  }
  const { rows } = await pool.query('SELECT COUNT(*) AS codes FROM password_reset_codes');
  assert.equal(rows[0].codes, 0);
  assert.ok(await accountRow(a.studentId));
});

test('GET /api/admin/accounts/:id ได้บัญชีและการยืมที่ยังไม่จบในรูปเดียวกับการค้น (FR-028)', async () => {
  const a = await registerStudent({ fullName: 'สมหญิง รักเรียน' });
  const { id } = await accountRow(a.studentId);
  assert.equal((await book({ typeId: 3, pickupDate: '2026-12-08', returnDate: '2026-12-09' }, { cookie: a.cookie })).status, 201);
  await insertLoan({
    assetCode: 'TRIPOD-002', pickupDate: '2026-12-07', returnDate: '2026-12-08', status: 'picked_up',
    studentId: a.studentId, accountId: id,
  });

  const byId = await adminApi('GET', `/api/admin/accounts/${id}`);
  assert.equal(byId.status, 200, JSON.stringify(byId.body));
  assert.deepEqual(byId.body, (await searchAccount(a.studentId)).body);
  assert.equal(byId.body.account.fullName, 'สมหญิง รักเรียน');
  assert.deepEqual(byId.body.activeLoans.map((loan) => loan.status), ['picked_up', 'booked']);
  assertNoSecrets(byId.body);
});

test('ออกรหัสได้ 201 รหัส XXXX-XXXX อายุ 60 นาที ฐานข้อมูลเก็บเฉพาะ SHA-256 และออกซ้ำแล้วยังมีแถวเดียว (US4 ข้อ 2, FR-026)', async () => {
  const a = await registerStudent();
  const { id } = await accountRow(a.studentId);

  const first = await adminApi('POST', `/api/admin/accounts/${id}/reset-code`);
  assert.equal(first.status, 201, JSON.stringify(first.body));
  assert.deepEqual(Object.keys(first.body).sort(), ['code', 'expiresAt']);
  assert.match(first.body.code, RESET_CODE);
  const fromNow = Date.parse(first.body.expiresAt) - Date.now();
  assert.ok(fromNow > SIXTY_MINUTES - 60 * 1000 && fromNow <= SIXTY_MINUTES + 60 * 1000, `หมดอายุในอีก ${fromNow} ms`);

  const read = async () => (await pool.query(
    'SELECT account_id, code_hash, created_at, expires_at, used_at FROM password_reset_codes',
  )).rows;
  const [row] = await read();
  assert.equal(row.account_id, id);
  assert.equal(row.used_at, null);
  assert.equal(row.expires_at.getTime() - row.created_at.getTime(), SIXTY_MINUTES);
  assert.equal(first.body.expiresAt, row.expires_at.toISOString());
  assert.deepEqual(row.code_hash, sha256(normalizeLoanCode(first.body.code)));

  // ออกรหัสใหม่: แถวเดิมถูกแทน รหัสเดิมจึงใช้ไม่ได้ทันที
  await pool.query('UPDATE password_reset_codes SET used_at = UTC_TIMESTAMP(3)');
  const second = await adminApi('POST', `/api/admin/accounts/${id}/reset-code`);
  assert.equal(second.status, 201);
  assert.match(second.body.code, RESET_CODE);
  assert.notEqual(second.body.code, first.body.code);
  const rows = await read();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].used_at, null);
  assert.deepEqual(rows[0].code_hash, sha256(normalizeLoanCode(second.body.code)));
  assert.equal(rows[0].expires_at.getTime() - rows[0].created_at.getTime(), SIXTY_MINUTES);
});

test('ลบบัญชีที่มีการจองได้ 200 พร้อมการจองที่ถูกยกเลิก session และรหัสหายไป การยืมยังอยู่พร้อมข้อมูลเดิม และสมัครใหม่ได้ทันที (US4 ข้อ 5 และ 7, FR-028, FR-029)', async () => {
  const a = await registerStudent({ fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });
  const { id } = await accountRow(a.studentId);
  const owner = { studentId: a.studentId, fullName: 'สมชาย ใจดี', email: a.email };
  const otherDevice = await loginStudent(a.email, TEST_PASSWORD);
  const booking = await book({ typeId: 1, pickupDate: '2026-12-08', returnDate: '2026-12-10' }, { cookie: a.cookie });
  assert.equal(booking.status, 201);
  // การจองที่เลยวันรับแล้วถูกยกเลิกเป็น no_show ก่อน จึงไม่อยู่ใน cancelledLoans
  const noShow = await insertLoan({
    ...owner, assetCode: 'TRIPOD-001', pickupDate: '2026-12-04', returnDate: '2026-12-08', accountId: id,
  });
  const returned = await insertLoan({
    ...owner, assetCode: 'ARD-001', pickupDate: '2026-12-01', returnDate: '2026-12-02', status: 'returned', accountId: id,
  });
  assert.equal((await adminApi('POST', `/api/admin/accounts/${id}/reset-code`)).status, 201);

  const res = await adminApi('DELETE', `/api/admin/accounts/${id}`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.deepEqual(Object.keys(res.body), ['cancelledLoans']);
  assert.equal(res.body.cancelledLoans.length, 1);
  const [cancelled] = res.body.cancelledLoans;
  assert.deepEqual(Object.keys(cancelled).sort(), ADMIN_LOAN_KEYS);
  assert.equal(cancelled.loanCode, booking.body.loanCode);
  assert.equal(cancelled.status, 'cancelled');
  assert.equal(cancelled.cancelReason, 'staff');
  assert.deepEqual([cancelled.fullName, cancelled.studentId, cancelled.email], ['สมชาย ใจดี', '6501234567', 'somchai@example.com']);
  assert.deepEqual(cancelled, await adminLoan(booking.body.loanCode));
  assertNoSecrets(res.body);
  assert.deepEqual(await loanDates(booking.body.loanCode), []);

  // session ทุกเครื่องของบัญชีใช้ไม่ได้ และรหัสตั้งรหัสผ่านใหม่หายไปตาม cascade
  for (const cookie of [a.cookie, otherDevice.cookie]) {
    const mine = await api('GET', '/api/me/loans', { cookie });
    assert.equal(mine.status, 401);
    assert.deepEqual(mine.body, LOGIN_REQUIRED);
  }
  const { rows: [counts] } = await pool.query(
    `SELECT (SELECT COUNT(*) FROM student_accounts) AS accounts,
            (SELECT COUNT(*) FROM student_sessions) AS sessions,
            (SELECT COUNT(*) FROM password_reset_codes) AS codes`,
  );
  assert.deepEqual(counts, { accounts: 0, sessions: 0, codes: 0 });

  // การยืมทุกรายการยังอยู่ ไม่ผูกบัญชีแล้ว และยังมีชื่อ รหัสนักศึกษา และอีเมลเดิม (FR-029)
  const { rows } = await pool.query('SELECT account_id, full_name, student_id, email FROM loans ORDER BY id');
  assert.equal(rows.length, 3);
  for (const row of rows) {
    assert.deepEqual(row, {
      account_id: null, full_name: 'สมชาย ใจดี', student_id: '6501234567', email: 'somchai@example.com',
    });
  }
  assert.equal((await findLoan(noShow.loan_code)).cancel_reason, 'no_show');
  assert.equal((await findLoan(returned.loan_code)).status, 'returned');
  assert.equal((await adminLoan(booking.body.loanCode)).fullName, 'สมชาย ใจดี');
  assert.deepEqual((await adminApi('GET', `/api/admin/accounts/${id}`)).body, ACCOUNT_NOT_FOUND);

  // รหัสนักศึกษาและอีเมลเดิมสมัครใหม่ได้ทันที
  const again = await registerStudent({ fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });
  assert.ok(again.cookie);
});

test('บัญชีที่มีการยืม "รับแล้ว" ลบไม่ได้ (409 ACCOUNT_HAS_PICKED_UP_LOAN) และไม่มีอะไรเปลี่ยน (US4 ข้อ 6)', async () => {
  const a = await registerStudent();
  const { id } = await accountRow(a.studentId);
  assert.equal((await book({ typeId: 1, pickupDate: '2026-12-08', returnDate: '2026-12-09' }, { cookie: a.cookie })).status, 201);
  await insertLoan({
    assetCode: 'TRIPOD-001', pickupDate: '2026-12-07', returnDate: '2026-12-08', status: 'picked_up',
    studentId: a.studentId, accountId: id,
  });
  assert.equal((await adminApi('POST', `/api/admin/accounts/${id}/reset-code`)).status, 201);
  const before = await snapshot();

  const res = await adminApi('DELETE', `/api/admin/accounts/${id}`);
  assert.equal(res.status, 409);
  assert.deepEqual(res.body, {
    error: { code: 'ACCOUNT_HAS_PICKED_UP_LOAN', message: ERROR_MESSAGES.ACCOUNT_HAS_PICKED_UP_LOAN },
  });
  assert.deepEqual(await snapshot(), before);
  assert.equal((await api('GET', '/api/me/loans', { cookie: a.cookie })).status, 200);
});

test('ลบบัญชีพร้อมกับการจองของบัญชีนั้น หรือพร้อมกับการกด "รับแล้ว" ไม่มีการยืมที่ยังไม่จบหลุดจากบัญชี (research R7)', async () => {
  // ลบบัญชีพร้อมกับการจอง: จองก่อนแล้วถูกยกเลิกในการลบ หรือลบก่อนแล้วการจองได้ 401
  for (let round = 1; round <= 5; round += 1) {
    const a = await registerStudent();
    const { id } = await accountRow(a.studentId);
    const [deleted, booked] = await Promise.all([
      adminApi('DELETE', `/api/admin/accounts/${id}`),
      book({ typeId: 1, pickupDate: '2026-12-08', returnDate: '2026-12-09' }, { cookie: a.cookie }),
    ]);
    assert.equal(deleted.status, 200, `จองรอบ ${round}: ${JSON.stringify(deleted.body)}`);
    if (booked.status === 201) {
      assert.deepEqual(deleted.body.cancelledLoans.map((loan) => loan.loanCode), [booked.body.loanCode]);
    } else {
      assert.equal(booked.status, 401, `จองรอบ ${round}: ${JSON.stringify(booked.body)}`);
      assert.deepEqual(booked.body, LOGIN_REQUIRED);
      assert.deepEqual(deleted.body.cancelledLoans, []);
    }
    assert.deepEqual(await orphanedActiveLoans(a.studentId), []);
  }

  // ลบบัญชีพร้อมกับ "รับแล้ว": ลบก่อนแล้วการรับได้ 409 INVALID_STATE หรือรับก่อนแล้วการลบได้ 409
  for (let round = 1; round <= 5; round += 1) {
    const a = await registerStudent();
    const { id } = await accountRow(a.studentId);
    const booking = await book({ typeId: 4, pickupDate: '2026-12-07', returnDate: '2026-12-08' }, { cookie: a.cookie });
    assert.equal(booking.status, 201);
    const [deleted, picked] = await Promise.all([
      adminApi('DELETE', `/api/admin/accounts/${id}`),
      adminApi('POST', `/api/admin/loans/${booking.body.loanCode}/pickup`),
    ]);
    const label = `รับรอบ ${round}: ${deleted.status} ${picked.status}`;
    if (deleted.status === 200) {
      assert.equal(picked.status, 409, label);
      assert.equal(picked.body.error.code, 'INVALID_STATE');
      assert.equal(picked.body.error.status, 'cancelled');
      assert.deepEqual(deleted.body.cancelledLoans.map((loan) => loan.loanCode), [booking.body.loanCode]);
    } else {
      assert.equal(deleted.status, 409, label);
      assert.equal(deleted.body.error.code, 'ACCOUNT_HAS_PICKED_UP_LOAN');
      assert.equal(picked.status, 200, label);
      assert.ok(await accountRow(a.studentId));
    }
    assert.deepEqual(await orphanedActiveLoans(a.studentId), []);
  }
});

test(':id หรือ q ที่ผิดของทุก endpoint ได้ 400 โดยไม่เปลี่ยนฐานข้อมูล (FR-031)', async () => {
  const a = await registerStudent();
  const { id } = await accountRow(a.studentId);
  // การจองที่ไม่มีคนมารับ: ถ้าเรียก sweep() ก่อนตรวจข้อมูล snapshot จะเปลี่ยน
  await insertLoan({
    assetCode: 'ARD-006', pickupDate: '2026-12-04', returnDate: '2026-12-08', studentId: a.studentId, accountId: id,
  });
  const before = await snapshot();

  const queries = [
    ['/api/admin/accounts', M.q.required],
    ['/api/admin/accounts?q=', M.q.required],
    ['/api/admin/accounts?q=%20%20', M.q.required],
    [`/api/admin/accounts?q=${a.studentId}&q=${a.studentId}`, M.q.required],
    ['/api/admin/accounts?q=1234567', M.q.format],
    ['/api/admin/accounts?q=12345678901234', M.q.format],
    ['/api/admin/accounts?q=abc', M.q.format],
    ['/api/admin/accounts?q=somchai%40example', M.q.format],
  ];
  for (const [path, message] of queries) {
    const res = await adminApi('GET', path);
    assert.equal(res.status, 400, path);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(res.body.error.fields, { q: message }, path);
  }

  for (const bad of ['0', 'abc', '2147483648', '-1', '1.5', '01', '1e3', '%20']) {
    const requests = [
      ['GET', `/api/admin/accounts/${bad}`],
      ['POST', `/api/admin/accounts/${bad}/reset-code`],
      ['DELETE', `/api/admin/accounts/${bad}`],
    ];
    for (const [method, path] of requests) {
      const res = await adminApi(method, path);
      assert.equal(res.status, 400, `${method} ${path}`);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.deepEqual(res.body.error.fields, { id: M.id.invalid }, `${method} ${path}`);
    }
  }
  assert.deepEqual(await snapshot(), before);
});
