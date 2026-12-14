// POST /api/auth/register (002 US1 ข้อ 1–4, FR-001–FR-006, FR-008, FR-031, SC-003, SC-010, หลักการ II)

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { ERROR_MESSAGES, FIELD_MESSAGES as M } from '../../shared/messages.js';
import {
  setupDb, resetDb, teardown, startApp, api, nextIp, nextStudentId, registerStudent, studentCookie, snapshot, pool,
  TEST_PASSWORD,
} from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(teardown);

const THAI = /[฀-๿]/;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const TOKEN = /^student_session=[A-Za-z0-9_-]{43}$/;

/** body การสมัครที่ถูกต้องทุกช่อง ด้วยรหัสนักศึกษาและอีเมลใหม่ */
function registrationBody(overrides = {}) {
  const studentId = overrides.studentId ?? nextStudentId();
  return {
    fullName: 'นักศึกษา ทดสอบ',
    studentId,
    email: `s${studentId}@example.com`,
    password: TEST_PASSWORD,
    confirmPassword: TEST_PASSWORD,
    ...overrides,
  };
}

function register(body, options = {}) {
  return api('POST', '/api/auth/register', { body, ...options });
}

function countBy(responses, pick) {
  const counts = {};
  for (const res of responses) {
    const key = pick(res);
    counts[key] = (counts[key] ?? 0) + 1;
  }
  return counts;
}

/** query ของ quickstart.md Q3: ต้องไม่มีแถว */
async function duplicateAccounts() {
  const byStudentId = await pool.query('SELECT student_id FROM student_accounts GROUP BY 1 HAVING count(*) > 1');
  const byEmail = await pool.query('SELECT lower(email) FROM student_accounts GROUP BY 1 HAVING count(*) > 1');
  return [...byStudentId.rows, ...byEmail.rows];
}

test('สมัครสำเร็จได้ 201 พร้อม cookie ตาม contract และข้อมูล session แล้ว GET /api/auth/session ใช้ cookie นั้นได้ (US1 ข้อ 1, FR-006)', async () => {
  const startedAt = Date.now();
  const res = await register({
    fullName: '  สมชาย ใจดี ',
    studentId: ' 6501234567 ',
    email: ' Somchai@Example.com ',
    password: TEST_PASSWORD,
    confirmPassword: TEST_PASSWORD,
  });
  assert.equal(res.status, 201, JSON.stringify(res.body));

  const header = res.headers.getSetCookie().find((value) => value.startsWith('student_session='));
  assert.ok(header, 'ต้องมี Set-Cookie ของ student_session');
  const [pair, ...attributes] = header.split(';').map((part) => part.trim());
  assert.match(pair, TOKEN);
  assert.ok(attributes.includes('HttpOnly'), header);
  assert.ok(attributes.includes('SameSite=Strict'), header);
  assert.ok(attributes.includes('Path=/api'), header);
  assert.ok(attributes.includes('Max-Age=604800'), header);
  assert.ok(!attributes.some((part) => part.toLowerCase() === 'secure'), 'เรียกทาง http ต้องไม่มี Secure');

  assert.deepEqual(Object.keys(res.body).sort(), ['account', 'authenticated', 'expiresAt']);
  assert.equal(res.body.authenticated, true);
  // ชื่อและรหัสนักศึกษาถูกตัดช่องว่าง อีเมลเก็บตามที่พิมพ์หลังตัดช่องว่างหัวท้าย
  assert.deepEqual(res.body.account, { fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'Somchai@Example.com' });
  const expiresAt = Date.parse(res.body.expiresAt);
  assert.ok(Math.abs(expiresAt - (startedAt + WEEK_MS)) < 60_000, res.body.expiresAt);

  const session = await api('GET', '/api/auth/session', { cookie: pair });
  assert.equal(session.status, 200);
  assert.deepEqual(session.body, res.body);
});

test('ฐานข้อมูลเก็บ hash แบบ scrypt$1024$8$1$ และ hash ของ token ไม่มีรหัสผ่านหรือ token ในแถวหรือในคำตอบใด (FR-005)', async () => {
  const res = await register(registrationBody({ studentId: '6501234567', email: 'somchai@example.com' }));
  assert.equal(res.status, 201);
  const cookie = studentCookie(res);
  const token = cookie.split('=')[1];

  const { rows: accounts } = await pool.query('SELECT * FROM student_accounts');
  assert.equal(accounts.length, 1);
  assert.match(accounts[0].password_hash, /^scrypt\$1024\$8\$1\$[A-Za-z0-9_-]{22}\$[A-Za-z0-9_-]{43}$/);
  assert.ok(!JSON.stringify(accounts[0]).includes(TEST_PASSWORD));

  const { rows: sessions } = await pool.query('SELECT * FROM student_sessions');
  assert.equal(sessions.length, 1);
  assert.equal(sessions[0].account_id, accounts[0].id);
  assert.equal(sessions[0].token_hash.length, 32);
  assert.ok(!sessions[0].token_hash.equals(Buffer.from(token, 'base64url')), 'ต้องไม่เก็บ token เอง');

  const session = await api('GET', '/api/auth/session', { cookie });
  for (const body of [res.body, session.body]) {
    const text = JSON.stringify(body);
    assert.ok(!text.includes(TEST_PASSWORD));
    assert.ok(!text.includes('scrypt'));
    assert.ok(!text.includes(token));
    assert.ok(!('id' in body.account));
  }
});

test('รหัสนักศึกษาซ้ำกับอีเมลอื่นได้ 409 ACCOUNT_EXISTS ที่ fields.studentId เท่านั้น และไม่ตั้ง cookie (US1 ข้อ 2, FR-003)', async () => {
  await registerStudent({ fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });
  const before = await snapshot();

  const res = await register(registrationBody({ studentId: '6501234567', email: 'other@example.com' }));
  assert.equal(res.status, 409);
  assert.equal(res.body.error.code, 'ACCOUNT_EXISTS');
  assert.equal(res.body.error.message, ERROR_MESSAGES.ACCOUNT_EXISTS);
  assert.deepEqual(res.body.error.fields, { studentId: M.studentId.exists });
  assert.equal(studentCookie(res), undefined);
  assert.deepEqual(await snapshot(), before);
});

test('อีเมลซ้ำแบบตัวพิมพ์ต่างกันได้ 409 ที่ fields.email และซ้ำทั้งสองช่องได้ทั้งสองช่อง โดยไม่บอกข้อมูลของบัญชีเดิม (US1 ข้อ 3, FR-002, FR-003)', async () => {
  await registerStudent({ fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });

  const sameEmail = await register(registrationBody({ email: 'Somchai@Example.com' }));
  assert.equal(sameEmail.status, 409);
  assert.equal(sameEmail.body.error.code, 'ACCOUNT_EXISTS');
  assert.deepEqual(sameEmail.body.error.fields, { email: M.email.exists });

  const spaced = await register(registrationBody({ email: '  SOMCHAI@example.COM ' }));
  assert.equal(spaced.status, 409);
  assert.deepEqual(spaced.body.error.fields, { email: M.email.exists });

  const both = await register(registrationBody({ fullName: 'คนอื่น ทดสอบ', studentId: '6501234567', email: 'somchai@example.com' }));
  assert.equal(both.status, 409);
  assert.deepEqual(both.body.error.fields, { studentId: M.studentId.exists, email: M.email.exists });
  const text = JSON.stringify(both.body);
  assert.ok(!text.includes('สมชาย'));
  assert.ok(!text.toLowerCase().includes('somchai@example.com'));

  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM student_accounts');
  assert.equal(rows[0].n, 1);
});

test('10 คำขอพร้อมกันด้วยรหัสนักศึกษาเดียวกัน และอีก 10 คำขอด้วยอีเมลเดียวกันที่ตัวพิมพ์ต่างกัน ได้ 201 ชุดละหนึ่งรายการ (SC-003, FR-002)', async () => {
  const sameStudentId = await Promise.all(
    Array.from({ length: 10 }, (_, i) => register(registrationBody({ studentId: '6509999999', email: `race${i}@example.com` }))),
  );
  assert.deepEqual(countBy(sameStudentId, (r) => `${r.status} ${r.body?.error?.code ?? ''}`.trim()), {
    201: 1,
    '409 ACCOUNT_EXISTS': 9,
  });
  for (const res of sameStudentId.filter((r) => r.status === 409)) {
    assert.deepEqual(res.body.error.fields, { studentId: M.studentId.exists });
  }

  const variants = ['dup@example.com', 'DUP@example.com', 'Dup@Example.com', 'dUp@exAmple.com', 'DUP@EXAMPLE.COM'];
  const sameEmail = await Promise.all(
    Array.from({ length: 10 }, (_, i) => register(registrationBody({ email: variants[i % variants.length] }))),
  );
  assert.deepEqual(countBy(sameEmail, (r) => `${r.status} ${r.body?.error?.code ?? ''}`.trim()), {
    201: 1,
    '409 ACCOUNT_EXISTS': 9,
  });
  for (const res of sameEmail.filter((r) => r.status === 409)) {
    assert.deepEqual(res.body.error.fields, { email: M.email.exists });
  }

  assert.deepEqual(await duplicateAccounts(), [], 'query Q3 ต้องไม่มีแถว');
  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM student_accounts');
  assert.equal(rows[0].n, 2);
});

test('409 ครบ 10 ครั้งจาก IP เดียวทำให้ครั้งที่ 11 ได้ 429 แม้ข้อมูลไม่ซ้ำ ส่วน 400 ไม่ถูกนับ (FR-008)', async () => {
  await registerStudent({ studentId: '6501234567', email: 'somchai@example.com' });
  const ip = nextIp();

  for (let i = 0; i < 12; i += 1) {
    const invalid = await register(registrationBody({ password: '1234567', confirmPassword: '1234567' }), { ip });
    assert.equal(invalid.status, 400);
  }
  for (let i = 0; i < 10; i += 1) {
    const duplicate = await register(registrationBody({ studentId: '6501234567', email: `x${i}@example.com` }), { ip });
    assert.equal(duplicate.status, 409, `ครั้งที่ ${i + 1}`);
  }

  const blocked = await register(registrationBody(), { ip });
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');
  assert.equal(blocked.body.error.message, ERROR_MESSAGES.TOO_MANY_ATTEMPTS);
  const retryAfter = Number(blocked.headers.get('retry-after'));
  assert.ok(retryAfter > 0 && retryAfter <= 15 * 60, String(retryAfter));

  // ข้อมูลผิดยังได้ 400 เพราะตรวจข้อมูลก่อนดูตัวนับ และ IP อื่นสมัครได้ตามปกติ
  assert.equal((await register({}, { ip })).status, 400);
  assert.equal((await register(registrationBody())).status, 201);
  const { rows } = await pool.query('SELECT COUNT(*) AS n FROM student_accounts');
  assert.equal(rows[0].n, 2);
});

test('ข้อมูลผิดทุกกติกาได้ 400 พร้อมข้อความไทยที่ช่องที่ผิด และไม่เขียนฐานข้อมูล (US1 ข้อ 4, FR-004, FR-031, SC-010)', async () => {
  await registerStudent({ studentId: '6501234567', email: 'somchai@example.com' });
  const before = await snapshot();
  const valid = registrationBody({ studentId: '6501234568', email: 'somying@example.com' });
  const withPassword = (password) => ({ ...valid, password, confirmPassword: password });

  const cases = [
    // กติการหัสผ่านของ FR-004 (เหมือน T006)
    [withPassword('1234567'), { password: M.password.length }],
    [withPassword('ข'.repeat(65)), { password: M.password.length }],
    [withPassword('12345678'), { password: M.password.common }],
    [withPassword('Password'), { password: M.password.common }],
    [withPassword('6501234568'), { password: M.password.sameAsStudentId }],
    [withPassword('SomYing@Example.com'), { password: M.password.sameAsEmail }],
    [{ ...valid, password: undefined }, { password: M.password.required, confirmPassword: M.confirmPassword.mismatch }],
    [{ ...valid, password: 12345678, confirmPassword: 12345678 }, {
      password: M.password.required, confirmPassword: M.confirmPassword.required,
    }],
    [{ ...valid, confirmPassword: 'ทะเลสีครามยามค่ำ' }, { confirmPassword: M.confirmPassword.mismatch }],
    [{ ...valid, confirmPassword: `${TEST_PASSWORD} ` }, { confirmPassword: M.confirmPassword.mismatch }],
    [{ ...valid, confirmPassword: '' }, { confirmPassword: M.confirmPassword.required }],
    // กรณีชื่อ รหัสนักศึกษา และอีเมลที่ย้ายมาจาก bookings.test.js (002 T033)
    [{ ...valid, fullName: 'ก' }, { fullName: M.fullName.length }],
    [{ ...valid, fullName: 12345 }, { fullName: M.fullName.length }],
    [{ ...valid, fullName: '   ' }, { fullName: M.fullName.required }],
    [{ ...valid, studentId: '12345' }, { studentId: M.studentId.format }],
    [{ ...valid, studentId: 6501234568 }, { studentId: M.studentId.format }],
    [{ ...valid, email: 'no-at-sign' }, { email: M.email.format }],
    [{ ...valid, email: `${'a'.repeat(250)}@x.co` }, { email: M.email.tooLong }],
    [[], {
      fullName: M.fullName.required, studentId: M.studentId.required, email: M.email.required,
      password: M.password.required, confirmPassword: M.confirmPassword.required,
    }],
  ];
  for (const [body, fields] of cases) {
    const res = await register(body);
    const label = JSON.stringify(body).slice(0, 120);
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(res.body.error.fields, fields, label);
    for (const message of Object.values(res.body.error.fields)) assert.match(message, THAI);
    assert.equal(studentCookie(res), undefined);
  }

  const broken = await api('POST', '/api/auth/register', { rawBody: '{"fullName": "สมชาย",' });
  assert.equal(broken.status, 400);
  assert.deepEqual(broken.body.error.fields, { body: M.body.invalidJson });

  const notObject = await api('POST', '/api/auth/register', { rawBody: '"สมชาย"' });
  assert.equal(notObject.status, 400);
  assert.equal(notObject.body.error.code, 'VALIDATION_ERROR');

  const huge = await register({ ...valid, fullName: 'ก'.repeat(11000) });
  assert.equal(huge.status, 400);
  assert.deepEqual(huge.body.error.fields, { body: M.body.tooLarge });

  assert.deepEqual(await snapshot(), before);
});

test('ช่องที่ไม่รู้จัก เช่น passwordHash และ id ถูกละทิ้ง (contracts/rest-api.md, หลักการ II)', async () => {
  const forged = 'scrypt$1$1$1$AAAA$AAAA';
  const res = await register(registrationBody({ passwordHash: forged, password_hash: forged, id: 999, createdAt: '2000-01-01' }));
  assert.equal(res.status, 201);
  const { rows } = await pool.query('SELECT id, password_hash, created_at FROM student_accounts');
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].id, 999);
  assert.notEqual(rows[0].password_hash, forged);
  assert.match(rows[0].password_hash, /^scrypt\$1024\$8\$1\$/);
  assert.ok(rows[0].created_at.getFullYear() > 2000);
  assert.match(studentCookie(res), TOKEN);
});
