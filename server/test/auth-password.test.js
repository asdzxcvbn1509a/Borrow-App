// เปลี่ยนรหัสผ่าน (002 US1 ข้อ 11–12, FR-004, FR-033, SC-010, research R3)
// และตั้งรหัสผ่านใหม่ด้วยรหัสจากเจ้าหน้าที่ (US4 ข้อ 3–4, FR-026, FR-027, research R4) ในครึ่งหลังของไฟล์

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { ERROR_MESSAGES, FIELD_MESSAGES as M } from '../../shared/messages.js';
import {
  setupDb, resetDb, teardown, startApp, restartApp, api, registerStudent, loginStudent, studentCookie, snapshot, pool,
  loginAdmin, nextIp, TEST_PASSWORD,
} from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
// resetDb เริ่มเลขที่บัญชีใหม่ บัญชีแรกของทุก test จึงเป็นเลข 1 เหมือนกัน
// ตัวนับต่อบัญชีอยู่ในหน่วยความจำของ app จึงต้องเปิด app ใหม่ทุก test ไม่ให้ตัวนับค้างข้าม test
beforeEach(async () => {
  await resetDb();
  await restartApp();
});
after(teardown);

const THAI = /[฀-๿]/;
const TOKEN = /^student_session=[A-Za-z0-9_-]{43}$/;
const NEW_PASSWORD = 'ภูเขาสีเขียวยามเย็น';
const WRONG_PASSWORD = 'รหัสผ่านที่ผิดแน่นอน';

function changeBody(overrides = {}) {
  return { currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD, ...overrides };
}

function changePassword(cookie, body, options = {}) {
  return api('POST', '/api/me/password', { cookie, body, ...options });
}

async function accountRow(email) {
  const { rows } = await pool.query('SELECT id, password_hash FROM student_accounts WHERE email = ?', [email]);
  return rows[0];
}

async function sessionsOf(email) {
  const { rows } = await pool.query(
    `SELECT s.token_hash FROM student_sessions s JOIN student_accounts a ON a.id = s.account_id
      WHERE a.email = ? ORDER BY s.token_hash`,
    [email],
  );
  return rows.map((row) => row.token_hash.toString('hex'));
}

async function isAuthenticated(cookie) {
  const res = await api('GET', '/api/auth/session', { cookie });
  return res.body.authenticated;
}

test('ไม่มี session ได้ 401 LOGIN_REQUIRED ก่อนตรวจข้อมูล แม้ body ผิด (contracts/rest-api.md)', async () => {
  for (const [cookie, body] of [[undefined, {}], [undefined, changeBody()], ['student_session=abc', []]]) {
    const res = await changePassword(cookie, body);
    assert.equal(res.status, 401);
    assert.equal(res.body.error.code, 'LOGIN_REQUIRED');
    assert.equal(res.body.error.message, ERROR_MESSAGES.LOGIN_REQUIRED);
  }
});

test('เปลี่ยนสำเร็จได้ 200 พร้อม cookie ใหม่ session อื่นทุกเครื่องสิ้นสุด และเข้าสู่ระบบได้ด้วยรหัสผ่านใหม่เท่านั้น (US1 ข้อ 11, FR-033)', async () => {
  const account = await registerStudent({ fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });
  const otherDevice = await loginStudent(account.email, TEST_PASSWORD);
  const hashBefore = (await accountRow(account.email)).password_hash;

  const res = await changePassword(account.cookie, changeBody());
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const cookie = studentCookie(res);
  assert.match(cookie, TOKEN);
  assert.notEqual(cookie, account.cookie);
  assert.notEqual(cookie, otherDevice.cookie);
  assert.equal(res.body.authenticated, true);
  assert.deepEqual(res.body.account, { fullName: 'สมชาย ใจดี', studentId: '6501234567', email: 'somchai@example.com' });
  assert.ok(!JSON.stringify(res.body).includes(NEW_PASSWORD));

  assert.equal(await isAuthenticated(account.cookie), false);
  assert.equal(await isAuthenticated(otherDevice.cookie), false);
  assert.equal(await isAuthenticated(cookie), true);
  assert.equal((await sessionsOf(account.email)).length, 1);
  assert.notEqual((await accountRow(account.email)).password_hash, hashBefore);

  assert.equal((await loginStudent(account.email, TEST_PASSWORD)).status, 401);
  assert.equal((await loginStudent(account.email, NEW_PASSWORD)).status, 200);
});

test('รหัสผ่านเดิมผิดได้ 400 ที่ currentPassword โดย hash และ session ไม่เปลี่ยน (US1 ข้อ 12)', async () => {
  const account = await registerStudent();
  const hashBefore = (await accountRow(account.email)).password_hash;
  const sessionsBefore = await sessionsOf(account.email);

  const res = await changePassword(account.cookie, changeBody({ currentPassword: WRONG_PASSWORD }));
  assert.equal(res.status, 400);
  assert.equal(res.body.error.code, 'VALIDATION_ERROR');
  assert.deepEqual(res.body.error.fields, { currentPassword: M.currentPassword.wrong });
  assert.equal(studentCookie(res), undefined);

  assert.equal((await accountRow(account.email)).password_hash, hashBefore);
  assert.deepEqual(await sessionsOf(account.email), sessionsBefore);
  assert.equal(await isAuthenticated(account.cookie), true);
});

test('รหัสผ่านเดิมผิด 10 ครั้งแล้วครั้งที่ 11 ได้ 429 แม้ถูก โดยบัญชีอื่นและการเข้าสู่ระบบของบัญชีนี้ไม่ติด (US1 ข้อ 12, research R3)', async () => {
  const account = await registerStudent();
  const other = await registerStudent();
  // แต่ละคำขอมาจาก IP ใหม่ ตัวนับนี้นับต่อบัญชี
  for (let i = 0; i < 10; i += 1) {
    const res = await changePassword(account.cookie, changeBody({ currentPassword: WRONG_PASSWORD }));
    assert.equal(res.status, 400, `ครั้งที่ ${i + 1}`);
  }
  const blocked = await changePassword(account.cookie, changeBody());
  assert.equal(blocked.status, 429);
  assert.equal(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal(studentCookie(blocked), undefined);
  assert.equal(await isAuthenticated(account.cookie), true);

  // เครื่องอื่นของบัญชีเดียวกันก็ติด เพราะนับต่อบัญชี
  const secondDevice = await loginStudent(account.email, TEST_PASSWORD);
  assert.equal(secondDevice.status, 200, 'การเข้าสู่ระบบของบัญชีนี้ต้องไม่ติด');
  assert.equal((await changePassword(secondDevice.cookie, changeBody())).status, 429);

  assert.equal((await changePassword(other.cookie, changeBody())).status, 200);
});

test('รหัสผ่านใหม่ที่ผิดกติกา ช่องที่ไม่กรอก และสองช่องไม่ตรงกันได้ 400 ที่ไม่ถูกนับ และไม่เขียนฐานข้อมูล (FR-004, SC-010)', async () => {
  const account = await registerStudent({ studentId: '6501234567', email: 'Somchai@Example.com' });
  const before = await snapshot();
  const withNew = (password) => changeBody({ newPassword: password, confirmPassword: password });
  const cases = [
    [withNew('1234567'), { newPassword: M.newPassword.length }],
    [withNew('12345678'), { newPassword: M.newPassword.common }],
    [withNew('Password'), { newPassword: M.newPassword.common }],
    [withNew('6501234567'), { newPassword: M.newPassword.sameAsStudentId }],
    [withNew('somchai@example.com'), { newPassword: M.newPassword.sameAsEmail }],
    [changeBody({ confirmPassword: `${NEW_PASSWORD} ` }), { confirmPassword: M.confirmPassword.mismatch }],
    [changeBody({ confirmPassword: '' }), { confirmPassword: M.confirmPassword.required }],
    [changeBody({ currentPassword: '' }), { currentPassword: M.currentPassword.required }],
    [{}, {
      currentPassword: M.currentPassword.required, newPassword: M.newPassword.required,
      confirmPassword: M.confirmPassword.required,
    }],
    [[], {
      currentPassword: M.currentPassword.required, newPassword: M.newPassword.required,
      confirmPassword: M.confirmPassword.required,
    }],
  ];
  // ส่งแต่ละกรณี 2 รอบ (เกิน 10 ครั้ง) เพื่อให้เห็นว่า 400 จากการตรวจข้อมูลไม่ถูกนับ
  for (let round = 0; round < 2; round += 1) {
    for (const [body, fields] of cases) {
      const res = await changePassword(account.cookie, body);
      const label = JSON.stringify(body).slice(0, 120);
      assert.equal(res.status, 400, label);
      assert.equal(res.body.error.code, 'VALIDATION_ERROR');
      assert.deepEqual(res.body.error.fields, fields, label);
      for (const message of Object.values(res.body.error.fields)) assert.match(message, THAI);
    }
  }
  const broken = await api('POST', '/api/me/password', { cookie: account.cookie, rawBody: '{"currentPassword":' });
  assert.equal(broken.status, 400);
  assert.deepEqual(broken.body.error.fields, { body: M.body.invalidJson });

  assert.deepEqual(await snapshot(), before);
  assert.equal((await changePassword(account.cookie, changeBody())).status, 200);
});

test('cookie ของบัญชีที่ถูกลบในฐานข้อมูลได้ 401 LOGIN_REQUIRED', async () => {
  const account = await registerStudent();
  await pool.query('DELETE FROM student_accounts WHERE email = ?', [account.email]);
  const res = await changePassword(account.cookie, changeBody());
  assert.equal(res.status, 401);
  assert.equal(res.body.error.code, 'LOGIN_REQUIRED');
  assert.equal(await isAuthenticated(account.cookie), false);
});

// ---------------------------------------------------------------------------
// ตั้งรหัสผ่านใหม่ด้วยรหัสจากเจ้าหน้าที่ (US4 ข้อ 3–4, FR-008, FR-026, FR-027, research R3, R4)
// รหัสออกผ่าน POST /api/admin/accounts/:id/reset-code ตัวนับ resetThrottle นับ 401 ต่อ IP
// ---------------------------------------------------------------------------

const INVALID_RESET_CODE = { error: { code: 'INVALID_RESET_CODE', message: ERROR_MESSAGES.INVALID_RESET_CODE } };
const RESET_PASSWORD = 'ดวงดาวพราวฟ้ายามค่ำ';

/** ออกรหัสตั้งรหัสผ่านใหม่ด้วย endpoint ของเจ้าหน้าที่ แล้วคืน { code, expiresAt } */
async function issueResetCode(email) {
  const { id } = await accountRow(email);
  const res = await api('POST', `/api/admin/accounts/${id}/reset-code`, { cookie: await loginAdmin() });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body;
}

/** รหัสรูปแบบถูกต้องที่ไม่ใช่ code */
function otherCode(code) {
  return code === 'ZZZZ-ZZZZ' ? 'YYYY-YYYY' : 'ZZZZ-ZZZZ';
}

function resetBody(email, resetCode, overrides = {}) {
  return { email, resetCode, newPassword: RESET_PASSWORD, confirmPassword: RESET_PASSWORD, ...overrides };
}

function resetPassword(body, options = {}) {
  return api('POST', '/api/auth/reset-password', { body, ...options });
}

/** แถวรหัสตั้งรหัสผ่านใหม่ของบัญชี หรือ null */
async function resetCodeRow(email) {
  const { rows } = await pool.query(
    `SELECT r.used_at FROM password_reset_codes r JOIN student_accounts a ON a.id = r.account_id
      WHERE a.email = ?`,
    [email],
  );
  return rows[0] ?? null;
}

test('ตั้งรหัสผ่านใหม่ด้วยรหัสแบบมีขีด ไม่มีขีด และตัวเล็กได้ 200 พร้อม cookie รหัสถูกใช้ session อื่นทุกเครื่องสิ้นสุด และเข้าได้ด้วยรหัสผ่านใหม่เท่านั้น (US4 ข้อ 3, FR-027)', async () => {
  const variants = [
    ['มีขีด', (code) => code],
    ['ไม่มีขีด', (code) => code.replace('-', '')],
    ['ตัวเล็ก', (code) => code.toLowerCase()],
  ];
  for (const [label, variant] of variants) {
    const account = await registerStudent({ fullName: 'สมชาย ใจดี' });
    const otherDevice = await loginStudent(account.email, TEST_PASSWORD);
    const { code } = await issueResetCode(account.email);

    const res = await resetPassword(resetBody(account.email, variant(code)));
    assert.equal(res.status, 200, `${label}: ${JSON.stringify(res.body)}`);
    const cookie = studentCookie(res);
    assert.match(cookie, TOKEN);
    assert.equal(res.body.authenticated, true);
    assert.deepEqual(res.body.account, { fullName: 'สมชาย ใจดี', studentId: account.studentId, email: account.email });
    assert.ok(Number.isFinite(Date.parse(res.body.expiresAt)), label);
    assert.ok(!JSON.stringify(res.body).includes(RESET_PASSWORD));
    assert.notEqual((await resetCodeRow(account.email)).used_at, null, label);

    assert.equal(await isAuthenticated(account.cookie), false, label);
    assert.equal(await isAuthenticated(otherDevice.cookie), false, label);
    assert.equal(await isAuthenticated(cookie), true, label);
    assert.equal((await sessionsOf(account.email)).length, 1, label);
    assert.equal((await loginStudent(account.email, TEST_PASSWORD)).status, 401, label);
    assert.equal((await loginStudent(account.email, RESET_PASSWORD)).status, 200, label);
  }
});

test('อีเมลที่ตัวพิมพ์ต่างจากตอนสมัครและมีช่องว่างหัวท้ายก็ตั้งรหัสผ่านใหม่ได้ (Edge Cases)', async () => {
  const account = await registerStudent({ email: 'Somchai@Example.com' });
  const { code } = await issueResetCode(account.email);
  const res = await resetPassword(resetBody('  sOMCHAI@example.COM ', code));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.account.email, 'Somchai@Example.com');
  assert.equal((await loginStudent('somchai@example.com', RESET_PASSWORD)).status, 200);
});

test('รหัสที่ใช้แล้ว หมดอายุ ถูกแทนด้วยรหัสใหม่ ผิด และอีเมลที่ไม่มีบัญชีได้ 401 INVALID_RESET_CODE ข้อความเดียวกัน และรหัสผ่านไม่เปลี่ยน (US4 ข้อ 4, FR-026)', async () => {
  const account = await registerStudent();
  async function expectInvalid(body, label) {
    const hashBefore = (await accountRow(account.email)).password_hash;
    const res = await resetPassword(body);
    assert.equal(res.status, 401, `${label}: ${JSON.stringify(res.body)}`);
    assert.deepEqual(res.body, INVALID_RESET_CODE, label);
    assert.equal(studentCookie(res), undefined, label);
    assert.equal((await accountRow(account.email)).password_hash, hashBefore, label);
  }

  const { code: first } = await issueResetCode(account.email);
  await expectInvalid(resetBody(account.email, otherCode(first)), 'รหัสผิด');
  await expectInvalid(resetBody('nobody@example.com', first), 'อีเมลที่ไม่มีบัญชี');

  const { code: replacement } = await issueResetCode(account.email);
  await expectInvalid(resetBody(account.email, first), 'รหัสแรกหลังออกรหัสใหม่แทน');

  // เลื่อนเวลาออกและเวลาหมดอายุไปในอดีตพร้อมกัน (CHECK expires_at > created_at ยังผ่าน)
  await pool.query(
    `UPDATE password_reset_codes
        SET created_at = UTC_TIMESTAMP(3) - INTERVAL 2 HOUR, expires_at = UTC_TIMESTAMP(3) - INTERVAL 1 HOUR`,
  );
  await expectInvalid(resetBody(account.email, replacement), 'รหัสที่หมดอายุ');
  assert.equal((await loginStudent(account.email, TEST_PASSWORD)).status, 200);

  const { code: fresh } = await issueResetCode(account.email);
  assert.equal((await resetPassword(resetBody(account.email, fresh))).status, 200);
  await expectInvalid(
    resetBody(account.email, fresh, { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD }),
    'รหัสที่ใช้แล้ว',
  );
  assert.equal((await loginStudent(account.email, RESET_PASSWORD)).status, 200);
  assert.equal((await loginStudent(account.email, NEW_PASSWORD)).status, 401);
});

test('รหัสผ่านใหม่ที่เหมือนรหัสนักศึกษาได้ 400 ที่ newPassword หลังตรวจรหัสแล้ว ไม่ถูกนับ และรหัสยังใช้ได้ (research R4)', async () => {
  const account = await registerStudent({ studentId: '6501234567' });
  const { code } = await issueResetCode(account.email);
  const sameAsStudentId = { newPassword: '6501234567', confirmPassword: '6501234567' };

  // รหัสผิดได้ 401 ไม่ใช่ข้อความเรื่องรหัสนักศึกษา จึงใช้ทายรหัสนักศึกษาของอีเมลไม่ได้
  const guess = await resetPassword(resetBody(account.email, otherCode(code), sameAsStudentId));
  assert.equal(guess.status, 401);
  assert.deepEqual(guess.body, INVALID_RESET_CODE);

  const before = await snapshot();
  const ip = nextIp();
  for (let i = 1; i <= 11; i += 1) {
    const res = await resetPassword(resetBody(account.email, code, sameAsStudentId), { ip });
    assert.equal(res.status, 400, `ครั้งที่ ${i}`);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(res.body.error.fields, { newPassword: M.newPassword.sameAsStudentId });
    assert.equal(studentCookie(res), undefined);
  }
  assert.deepEqual(await snapshot(), before);
  assert.equal((await resetCodeRow(account.email)).used_at, null);

  const ok = await resetPassword(resetBody(account.email, code), { ip });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
});

test('401 ครบ 10 ครั้งจาก IP เดียวทำให้ครั้งที่ 11 ได้ 429 แม้รหัสถูก ส่วน 400 ไม่ถูกนับ (FR-008, research R3)', async () => {
  const account = await registerStudent();
  const { code } = await issueResetCode(account.email);
  const ip = nextIp();
  for (let i = 1; i <= 12; i += 1) {
    const res = await resetPassword(resetBody(account.email, 'abc'), { ip });
    assert.equal(res.status, 400, `400 ครั้งที่ ${i}`);
  }
  for (let i = 1; i <= 10; i += 1) {
    const res = await resetPassword(resetBody(account.email, otherCode(code)), { ip });
    assert.equal(res.status, 401, `401 ครั้งที่ ${i}`);
  }
  const hashBefore = (await accountRow(account.email)).password_hash;

  const blocked = await resetPassword(resetBody(account.email, code), { ip });
  assert.equal(blocked.status, 429);
  assert.deepEqual(blocked.body.error.code, 'TOO_MANY_ATTEMPTS');
  assert.equal(blocked.body.error.message, ERROR_MESSAGES.TOO_MANY_ATTEMPTS);
  assert.ok(Number(blocked.headers.get('retry-after')) > 0);
  assert.equal(studentCookie(blocked), undefined);
  assert.equal((await accountRow(account.email)).password_hash, hashBefore);
  assert.equal((await resetCodeRow(account.email)).used_at, null);

  // นับต่อ IP: เครื่องอื่นยังใช้รหัสเดียวกันได้
  assert.equal((await resetPassword(resetBody(account.email, code))).status, 200);
});

test('อีเมลที่ถูกชะลอการเข้าสู่ระบบยังตั้งรหัสผ่านใหม่ได้ (FR-008, Edge Cases)', async () => {
  const account = await registerStudent();
  for (let i = 1; i <= 10; i += 1) {
    assert.equal((await loginStudent(account.email, WRONG_PASSWORD)).status, 401, `ครั้งที่ ${i}`);
  }
  assert.equal((await loginStudent(account.email, TEST_PASSWORD)).status, 429);

  const { code } = await issueResetCode(account.email);
  const res = await resetPassword(resetBody(account.email, code));
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(await isAuthenticated(studentCookie(res)), true);
});

test('ใช้รหัสเดียวกันพร้อมกันสองคำขอได้ 200 หนึ่งรายการและ 401 หนึ่งรายการ (research R4)', async () => {
  const account = await registerStudent();
  const { code } = await issueResetCode(account.email);
  const results = await Promise.all([
    resetPassword(resetBody(account.email, code)),
    resetPassword(resetBody(account.email, code, { newPassword: NEW_PASSWORD, confirmPassword: NEW_PASSWORD })),
  ]);
  assert.deepEqual(results.map((res) => res.status).sort(), [200, 401]);
  assert.deepEqual(results.find((res) => res.status === 401).body, INVALID_RESET_CODE);

  const [winner, loser] = results[0].status === 200 ? [RESET_PASSWORD, NEW_PASSWORD] : [NEW_PASSWORD, RESET_PASSWORD];
  assert.equal((await sessionsOf(account.email)).length, 1);
  assert.equal((await loginStudent(account.email, winner)).status, 200);
  assert.equal((await loginStudent(account.email, loser)).status, 401);
});

test('ข้อมูลผิดทุกกรณีของการตั้งรหัสผ่านใหม่ได้ 400 ที่ไม่ถูกนับ และไม่เปลี่ยนฐานข้อมูล (SC-010)', async () => {
  const account = await registerStudent({ email: 'Somchai@Example.com' });
  const { code } = await issueResetCode(account.email);
  const before = await snapshot();
  const withNew = (password) => ({ newPassword: password, confirmPassword: password });
  const allRequired = {
    email: M.email.required,
    resetCode: M.resetCode.required,
    newPassword: M.newPassword.required,
    confirmPassword: M.confirmPassword.required,
  };
  const cases = [
    [{}, allRequired],
    [[], allRequired],
    [resetBody(account.email, ''), { resetCode: M.resetCode.required }],
    [resetBody(account.email, ' - '), { resetCode: M.resetCode.required }],
    [resetBody(account.email, 'abc'), { resetCode: M.resetCode.format }],
    [resetBody(account.email, 'K7QX-3MP'), { resetCode: M.resetCode.format }],
    [resetBody(account.email, 'K7QX-3MPA2'), { resetCode: M.resetCode.format }],
    [resetBody(account.email, 'O0I1-L0O1'), { resetCode: M.resetCode.format }],
    [resetBody('somchai', code), { email: M.email.format }],
    [resetBody(account.email, code, withNew('1234567')), { newPassword: M.newPassword.length }],
    [resetBody(account.email, code, withNew('12345678')), { newPassword: M.newPassword.common }],
    [resetBody(account.email, code, withNew('somchai@example.com')), { newPassword: M.newPassword.sameAsEmail }],
    [resetBody(account.email, code, { confirmPassword: `${RESET_PASSWORD} ` }), { confirmPassword: M.confirmPassword.mismatch }],
    [resetBody(account.email, code, { confirmPassword: '' }), { confirmPassword: M.confirmPassword.required }],
  ];
  // ทุกกรณีจาก IP เดียว (เกิน 10 ครั้ง) เพื่อให้เห็นว่า 400 ไม่ถูกนับ
  const ip = nextIp();
  for (const [body, fields] of cases) {
    const res = await resetPassword(body, { ip });
    const label = JSON.stringify(body).slice(0, 120);
    assert.equal(res.status, 400, label);
    assert.equal(res.body.error.code, 'VALIDATION_ERROR', label);
    assert.deepEqual(res.body.error.fields, fields, label);
    for (const message of Object.values(res.body.error.fields)) assert.match(message, THAI);
  }
  const broken = await api('POST', '/api/auth/reset-password', { rawBody: '{"email":', ip });
  assert.equal(broken.status, 400);
  assert.deepEqual(broken.body.error.fields, { body: M.body.invalidJson });

  assert.deepEqual(await snapshot(), before);
  assert.equal((await resetPassword(resetBody(account.email, code), { ip })).status, 200);
});
