// เข้าสู่ระบบ ออกจากระบบ และ session ของนักศึกษา
// (002 US1 ข้อ 5–10, FR-007–FR-010, FR-012, SC-012, research R1–R3, Edge Cases)
// test ที่ทำให้ต้องรอใช้อีเมลและ IP ที่ไม่ซ้ำกับ test อื่น ตัวนับจึงไม่ค้างข้าม test

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { ERROR_MESSAGES, FIELD_MESSAGES as M } from '../../shared/messages.js';
import { createPasswordHasher } from '../src/passwords.js';
import {
  setupDb, resetDb, teardown, startApp, api, nextIp, registerStudent, loginStudent, loginAdmin, snapshot, pool,
  TEST_PASSWORD,
} from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(teardown);

const TOKEN = /^student_session=[A-Za-z0-9_-]{43}$/;
const WRONG_PASSWORD = 'รหัสผ่านที่ผิดแน่นอน';
const FIFTEEN_MINUTES_S = 15 * 60;

function session(cookie) {
  return api('GET', '/api/auth/session', { cookie });
}

async function sessionCount() {
  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM student_sessions');
  return rows[0].n;
}

function assertTooManyAttempts(res) {
  assert.equal(res.status, 429, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'TOO_MANY_ATTEMPTS');
  assert.equal(res.body.error.message, ERROR_MESSAGES.TOO_MANY_ATTEMPTS);
  const retryAfter = Number(res.headers.get('retry-after'));
  assert.ok(retryAfter > 0 && retryAfter <= FIFTEEN_MINUTES_S, String(retryAfter));
  assert.equal(res.cookie, undefined);
}

function assertInvalidCredentials(res) {
  assert.equal(res.status, 401, JSON.stringify(res.body));
  assert.equal(res.body.error.code, 'INVALID_CREDENTIALS');
  assert.equal(res.body.error.message, ERROR_MESSAGES.INVALID_CREDENTIALS);
  assert.equal(res.cookie, undefined);
}

test('เข้าสู่ระบบด้วยอีเมลที่ตัวพิมพ์ต่างกันและมีช่องว่างหัวท้ายได้ 200 พร้อม cookie ใหม่และข้อมูล session (US1 ข้อ 5, FR-007)', async () => {
  const account = await registerStudent({ fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });
  const res = await loginStudent('  SOMCHAI@Example.com ', TEST_PASSWORD);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.match(res.cookie, TOKEN);
  assert.notEqual(res.cookie, account.cookie);
  const header = res.headers.getSetCookie().find((value) => value.startsWith('student_session='));
  for (const attribute of ['HttpOnly', 'SameSite=Strict', 'Path=/api', 'Max-Age=604800']) {
    assert.ok(header.includes(attribute), header);
  }
  assert.equal(res.body.authenticated, true);
  assert.deepEqual(res.body.account, { fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });
  assert.ok(Date.parse(res.body.expiresAt) > Date.now() + 6 * 24 * 60 * 60 * 1000);

  // เครื่องที่สมัครและเครื่องที่เข้าสู่ระบบมี session แยกกัน
  assert.equal((await session(res.cookie)).body.authenticated, true);
  assert.equal((await session(account.cookie)).body.authenticated, true);
  assert.equal(await sessionCount(), 2);
});

test('รหัสผ่านเทียบหลังแปลงด้วย NFKC: สระอำทั้งสองแบบเข้าสู่ระบบได้ และรหัสผ่านไม่ถูกตัดช่องว่าง (research R1)', async () => {
  const saraAm = 'น้ำใจงามยามเช้า';
  const nikhahitSaraAa = 'น้ําใจงามยามเช้า';
  const account = await registerStudent({ password: saraAm });
  assert.equal((await loginStudent(account.email, nikhahitSaraAa)).status, 200);
  assertInvalidCredentials(await loginStudent(account.email, ` ${saraAm}`));
});

test('รหัสผ่านผิดและอีเมลที่ไม่มีบัญชีได้ 401 INVALID_CREDENTIALS ที่ body เหมือนกันทุกตัวอักษร (US1 ข้อ 6, FR-007)', async () => {
  const account = await registerStudent();
  const wrong = await loginStudent(account.email, WRONG_PASSWORD);
  const unknown = await loginStudent('nobody-here@example.com', TEST_PASSWORD);
  assertInvalidCredentials(wrong);
  assertInvalidCredentials(unknown);
  assert.equal(JSON.stringify(wrong.body), JSON.stringify(unknown.body));
  assert.equal(await sessionCount(), 1);
});

test('การเข้าสู่ระบบไม่ใช้กติกา FR-004 แต่อีเมลผิดรูปแบบหรือไม่ส่งรหัสผ่านได้ 400 ที่ไม่ถูกนับ และไม่เขียนฐานข้อมูล', async () => {
  const account = await registerStudent();
  const ip = nextIp();
  const before = await snapshot();
  const cases = [
    [{ email: 'no-at-sign', password: 'x' }, { email: M.email.format }],
    [{ email: account.email }, { password: M.password.required }],
    [{ email: account.email, password: '' }, { password: M.password.required }],
    [{ email: account.email, password: 12345678 }, { password: M.password.required }],
    [{ email: ' ', password: TEST_PASSWORD }, { email: M.email.required }],
    [{}, { email: M.email.required, password: M.password.required }],
    [[], { email: M.email.required, password: M.password.required }],
  ];
  for (let round = 0; round < 2; round += 1) {
    for (const [body, fields] of cases) {
      const res = await api('POST', '/api/auth/login', { body, ip });
      assert.equal(res.status, 400, JSON.stringify(body));
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.deepEqual(res.body.error.fields, fields, JSON.stringify(body));
    }
  }
  const broken = await api('POST', '/api/auth/login', { rawBody: '{"email":', ip });
  assert.equal(broken.status, 400);
  assert.deepEqual(broken.body.error.fields, { body: M.body.invalidJson });

  // รหัสผ่านสั้นกว่า 8 ตัวผ่านการตรวจข้อมูล แล้วได้ 401 ไม่ใช่ 400
  assertInvalidCredentials(await loginStudent(account.email, '1234567', { ip }));
  assert.deepEqual(await snapshot(), before);

  // 400 ทั้ง 15 ครั้งไม่ถูกนับ IP นี้จึงยังเข้าสู่ระบบได้
  assert.equal((await loginStudent(account.email, TEST_PASSWORD, { ip })).status, 200);
});

test('ผิด 10 ครั้งจาก IP เดียว (คนละอีเมล) แล้วครั้งที่ 11 ได้ 429 แม้รหัสผ่านถูก ส่วน IP อื่นยังเข้าได้ (US1 ข้อ 7, FR-008)', async () => {
  const account = await registerStudent();
  const ip = nextIp();
  for (let i = 0; i < 10; i += 1) {
    assertInvalidCredentials(await loginStudent(`ip-lock-${i}@example.com`, WRONG_PASSWORD, { ip }));
  }
  assertTooManyAttempts(await loginStudent(account.email, TEST_PASSWORD, { ip }));
  assert.equal((await loginStudent(account.email, TEST_PASSWORD)).status, 200);
});

test('ผิด 10 ครั้งด้วยอีเมลเดียวจาก 10 IP แล้วครั้งต่อไปจาก IP ใหม่ได้ 429 ทั้งอีเมลที่มีและไม่มีบัญชีด้วยคำตอบเดียวกัน (US1 ข้อ 8, SC-012)', async () => {
  const account = await registerStudent();
  const ghost = 'ghost-account@example.com';
  for (const email of [account.email, ghost]) {
    for (let i = 0; i < 10; i += 1) assertInvalidCredentials(await loginStudent(email, WRONG_PASSWORD));
  }
  const existing = await loginStudent(account.email, TEST_PASSWORD);
  const missing = await loginStudent(ghost, TEST_PASSWORD);
  assertTooManyAttempts(existing);
  assertTooManyAttempts(missing);
  assert.equal(existing.body.error.code, missing.body.error.code);
  assert.equal(existing.body.error.message, missing.body.error.message);
  assert.deepEqual(Object.keys(existing.body.error).sort(), Object.keys(missing.body.error).sort());

  // อีเมลอื่นจาก IP ใหม่ไม่ติด
  const other = await registerStudent();
  assert.equal((await loginStudent(other.email, TEST_PASSWORD)).status, 200);
});

test('อีเมลเดียวกันที่ตัวพิมพ์ต่างกันหรือมีช่องว่างหัวท้ายนับรวมในตัวนับต่ออีเมลตัวเดียวกัน (Edge Cases)', async () => {
  await registerStudent({ studentId: '6501234567', email: 'somchai@example.com' });
  const variants = ['Somchai@Example.com', ' SOMCHAI@example.com ', 'somchai@EXAMPLE.com', '\tsomchai@example.com', 'SOMCHAI@EXAMPLE.COM'];
  for (let i = 0; i < 10; i += 1) {
    assertInvalidCredentials(await loginStudent(variants[i % variants.length], WRONG_PASSWORD));
  }
  assertTooManyAttempts(await loginStudent('somchai@example.com', TEST_PASSWORD));
});

test('เข้าสู่ระบบสำเร็จไม่ล้างตัวนับทั้งต่อ IP และต่ออีเมล (research R3)', async () => {
  const account = await registerStudent();
  const ip = nextIp();
  for (let i = 0; i < 9; i += 1) assertInvalidCredentials(await loginStudent(`no-reset-${i}@example.com`, WRONG_PASSWORD, { ip }));
  assert.equal((await loginStudent(account.email, TEST_PASSWORD, { ip })).status, 200);
  assertInvalidCredentials(await loginStudent('no-reset-last@example.com', WRONG_PASSWORD, { ip }));
  assertTooManyAttempts(await loginStudent(account.email, TEST_PASSWORD, { ip }));

  const second = await registerStudent();
  for (let i = 0; i < 9; i += 1) assertInvalidCredentials(await loginStudent(second.email, WRONG_PASSWORD));
  assert.equal((await loginStudent(second.email, TEST_PASSWORD)).status, 200);
  assertInvalidCredentials(await loginStudent(second.email, WRONG_PASSWORD));
  assertTooManyAttempts(await loginStudent(second.email, TEST_PASSWORD));
});

test('เครื่องที่เข้าสู่ระบบอยู่ก่อนยังใช้ session ได้ระหว่างที่อีเมลนั้นต้องรอ (FR-008)', async () => {
  const account = await registerStudent();
  for (let i = 0; i < 10; i += 1) assertInvalidCredentials(await loginStudent(account.email, WRONG_PASSWORD));
  assertTooManyAttempts(await loginStudent(account.email, TEST_PASSWORD));
  const current = await session(account.cookie);
  assert.equal(current.status, 200);
  assert.equal(current.body.authenticated, true);
});

test('GET /api/auth/session ที่ไม่มี cookie หรือ cookie ที่ไม่รู้จักได้ 200 { authenticated: false }', async () => {
  for (const cookie of [undefined, 'student_session=', 'student_session=abc', `student_session=${'A'.repeat(43)}`, 'other=1']) {
    const res = await session(cookie);
    assert.equal(res.status, 200, String(cookie));
    assert.deepEqual(res.body, { authenticated: false }, String(cookie));
  }
});

test('session ที่หมดอายุใช้ไม่ได้ทั้ง GET /api/auth/session และ /api/me และการเรียก session ไม่ต่ออายุ (FR-009)', async () => {
  const account = await registerStudent();
  const { rows: [first] } = await pool.query('SELECT expires_at FROM student_sessions');
  await session(account.cookie);
  await session(account.cookie);
  const { rows: [second] } = await pool.query('SELECT expires_at FROM student_sessions');
  assert.equal(second.expires_at.getTime(), first.expires_at.getTime(), 'การเรียก session ต้องไม่ต่ออายุ');

  await pool.query(
    `UPDATE student_sessions
        SET created_at = UTC_TIMESTAMP(3) - INTERVAL 7 DAY - INTERVAL 1 MINUTE,
            expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 MINUTE`,
  );
  assert.deepEqual((await session(account.cookie)).body, { authenticated: false });
  const me = await api('POST', '/api/me/password', {
    cookie: account.cookie,
    body: { currentPassword: TEST_PASSWORD, newPassword: 'รหัสผ่านใหม่ที่ยาวพอ', confirmPassword: 'รหัสผ่านใหม่ที่ยาวพอ' },
  });
  assert.equal(me.status, 401);
  assert.equal(me.body.error.code, 'LOGIN_REQUIRED');
  assert.equal(me.body.error.message, ERROR_MESSAGES.LOGIN_REQUIRED);
});

test('การสร้าง session ลบ session ที่หมดอายุแล้วทิ้ง (research R2)', async () => {
  const expired = await registerStudent();
  const active = await registerStudent();
  await pool.query(
    `UPDATE student_sessions
        SET created_at = UTC_TIMESTAMP(3) - INTERVAL 8 DAY, expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 DAY
      WHERE account_id = (SELECT id FROM student_accounts WHERE email = ?)`,
    [expired.email],
  );
  assert.equal(await sessionCount(), 2);
  assert.equal((await loginStudent(active.email, TEST_PASSWORD)).status, 200);
  const { rows } = await pool.query(
    'SELECT a.email FROM student_sessions s JOIN student_accounts a ON a.id = s.account_id ORDER BY s.created_at',
  );
  assert.deepEqual(rows.map((row) => row.email), [active.email, active.email]);
});

test('ออกจากระบบได้ 204 ล้าง cookie และลบเฉพาะ session ของเครื่องนั้น และเรียกโดยไม่มี cookie ก็ได้ 204 (US1 ข้อ 9, FR-010)', async () => {
  const account = await registerStudent();
  const otherDevice = await loginStudent(account.email, TEST_PASSWORD);
  assert.equal(await sessionCount(), 2);

  const out = await api('POST', '/api/auth/logout', { cookie: account.cookie });
  assert.equal(out.status, 204);
  const cleared = out.headers.getSetCookie().find((value) => value.startsWith('student_session='));
  assert.ok(cleared, 'ต้องล้าง cookie');
  assert.match(cleared, /^student_session=;/);
  assert.ok(cleared.includes('Path=/api'), cleared);
  assert.ok(/Expires=Thu, 01 Jan 1970/.test(cleared) || cleared.includes('Max-Age=0'), cleared);

  assert.deepEqual((await session(account.cookie)).body, { authenticated: false });
  assert.equal((await session(otherDevice.cookie)).body.authenticated, true);
  assert.equal(await sessionCount(), 1);

  for (const cookie of [undefined, account.cookie, 'student_session=abc']) {
    const again = await api('POST', '/api/auth/logout', { cookie });
    assert.equal(again.status, 204, String(cookie));
  }
  assert.equal(await sessionCount(), 1);
});

test('cookie นักศึกษาไม่ให้สิทธิ์เจ้าหน้าที่ และ cookie เจ้าหน้าที่ไม่ใช่ session นักศึกษา (US1 ข้อ 10, FR-012)', async () => {
  const account = await registerStudent();
  for (const path of ['/api/admin/session', '/api/admin/day']) {
    const res = await api('GET', path, { cookie: account.cookie });
    assert.equal(res.status, 401, path);
    assert.equal(res.body.error.code, 'UNAUTHENTICATED', path);
  }
  const admin = await loginAdmin();
  assert.deepEqual((await session(admin)).body, { authenticated: false });
  const me = await api('POST', '/api/me/password', { cookie: admin, body: {} });
  assert.equal(me.status, 401);
  assert.equal(me.body.error.code, 'LOGIN_REQUIRED');
});

test('ทุกคำตอบใต้ /api รวม endpoint ของ 001 คำตอบ error และ 404 มี Cache-Control: no-store (contracts/rest-api.md)', async () => {
  const account = await registerStudent();
  const requests = [
    ['GET', '/api/equipment-types', {}],
    ['GET', '/api/calendar', {}],
    ['GET', '/api/no-such-route', {}],
    ['GET', '/api/loans/0000', {}],
    ['GET', '/api/admin/session', {}],
    ['GET', '/api/auth/session', {}],
    ['GET', '/api/auth/session', { cookie: account.cookie }],
    ['POST', '/api/auth/login', { body: {} }],
    ['POST', '/api/auth/login', { rawBody: '{' }],
    ['POST', '/api/auth/logout', {}],
  ];
  for (const [method, path, options] of requests) {
    const res = await api(method, path, options);
    assert.equal(res.headers.get('cache-control'), 'no-store', `${method} ${path} (${res.status})`);
  }
  const login = await loginStudent(account.email, TEST_PASSWORD);
  assert.equal(login.headers.get('cache-control'), 'no-store');
});

test('บัญชีที่ hash ด้วยค่า N อื่นยังเข้าสู่ระบบได้ เพราะอ่านค่าจากข้อความที่เก็บ (research R1)', async () => {
  const hasher = createPasswordHasher({ N: 2048, r: 8, p: 1 });
  const hash = await hasher.hash(TEST_PASSWORD);
  assert.match(hash, /^scrypt\$2048\$8\$1\$/);
  await pool.query(
    'INSERT INTO student_accounts (full_name, student_id, email, password_hash) VALUES (?, ?, ?, ?)',
    ['บัญชี เดิม', '6507777777', 'old-params@example.com', hash],
  );
  const res = await loginStudent('old-params@example.com', TEST_PASSWORD);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.account.studentId, '6507777777');
  assertInvalidCredentials(await loginStudent('old-params@example.com', WRONG_PASSWORD));
});
