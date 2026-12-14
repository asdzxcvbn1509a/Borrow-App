// การเข้าสู่ระบบเจ้าหน้าที่ (US2 ข้อ 1 และ 8, FR-020, FR-021, research R9, R10)

import { test, before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';

import { FIELD_MESSAGES as M, ERROR_MESSAGES } from '../../shared/messages.js';
import { createSessionStore } from '../src/sessions.js';
import { setupDb, resetDb, teardown, startApp, api, book, loginAdmin, snapshot, config } from './helpers.js';

before(async () => {
  await setupDb();
  await startApp();
});
beforeEach(resetDb);
after(teardown);

const PROTECTED = [
  ['POST', '/api/admin/logout'],
  ['GET', '/api/admin/session'],
  ['GET', '/api/admin/day'],
  ['GET', '/api/admin/day?date=2026-12-07'],
  ['GET', '/api/admin/loans/K7QX3MPA'],
  ['POST', '/api/admin/loans/K7QX3MPA/pickup'],
  ['POST', '/api/admin/loans/K7QX3MPA/return'],
  ['POST', '/api/admin/loans/K7QX3MPA/cancel'],
  ['POST', '/api/admin/loans/K7QX3MPA/swap'],
  ['GET', '/api/admin/closed-dates'],
  ['POST', '/api/admin/closed-dates/preview'],
  ['POST', '/api/admin/closed-dates'],
  ['DELETE', '/api/admin/closed-dates/2026-12-10'],
];

test('ทุก route ใต้ /api/admin ยกเว้น login ที่ไม่มี cookie หรือ cookie ผิด ได้ 401 โดยไม่มีข้อมูลการยืม (US2 ข้อ 1, FR-020)', async () => {
  const booked = await book();
  assert.equal(booked.status, 201);
  for (const cookie of [undefined, 'admin_session=not-a-real-token', 'other=1']) {
    for (const [method, path] of PROTECTED) {
      const res = await api(method, path, { cookie, body: method === 'GET' ? undefined : {} });
      assert.equal(res.status, 401, `${method} ${path}`);
      assert.deepEqual(res.body, { error: { code: 'UNAUTHENTICATED', message: ERROR_MESSAGES.UNAUTHENTICATED } });
    }
  }
});

test('login ที่ไม่ส่งรหัสผ่านหรือรหัสผ่านไม่ใช่ข้อความได้ 400 และไม่เปลี่ยนฐานข้อมูล', async () => {
  const before = await snapshot();
  for (const body of [{}, { password: '' }, { password: 12345678 }, { password: null }, ['x']]) {
    const res = await api('POST', '/api/admin/login', { body });
    assert.equal(res.status, 400, JSON.stringify(body));
    assert.equal(res.body.error.code, 'VALIDATION_ERROR');
    assert.deepEqual(res.body.error.fields, { password: M.password.required });
  }
  const broken = await api('POST', '/api/admin/login', { rawBody: '{"password":' });
  assert.equal(broken.status, 400);
  assert.deepEqual(await snapshot(), before);
});

test('รหัสผิดได้ 401 WRONG_PASSWORD รหัสถูกได้ 204 พร้อม cookie ตาม research R9 แล้วดู session และออกจากระบบได้', async () => {
  const wrong = await api('POST', '/api/admin/login', { body: { password: 'wrong-password' } });
  assert.equal(wrong.status, 401);
  assert.deepEqual(wrong.body, { error: { code: 'WRONG_PASSWORD', message: ERROR_MESSAGES.WRONG_PASSWORD } });
  assert.equal(wrong.headers.get('set-cookie'), null);

  const ok = await api('POST', '/api/admin/login', { body: { password: config.ADMIN_PASSWORD } });
  assert.equal(ok.status, 204);
  const setCookie = ok.headers.get('set-cookie');
  assert.match(setCookie, /^admin_session=[A-Za-z0-9_-]{40,};/);
  assert.match(setCookie, /;\s*HttpOnly/i);
  assert.match(setCookie, /;\s*SameSite=Strict/i);
  assert.match(setCookie, /;\s*Path=\/api\/admin(;|$)/);
  assert.match(setCookie, /;\s*Max-Age=28800(;|$)/);
  assert.doesNotMatch(setCookie, /;\s*Secure/i, 'คำขอแบบ http ไม่ใส่ Secure');
  assert.ok(!setCookie.includes(config.ADMIN_PASSWORD));
  const cookie = setCookie.split(';')[0];

  const session = await api('GET', '/api/admin/session', { cookie });
  assert.equal(session.status, 200);
  assert.equal(session.body.authenticated, true);
  const expiresIn = Date.parse(session.body.expiresAt) - Date.now();
  assert.ok(expiresIn > 7.9 * 3600 * 1000 && expiresIn <= 8 * 3600 * 1000, `expiresAt ${session.body.expiresAt}`);

  const logout = await api('POST', '/api/admin/logout', { cookie });
  assert.equal(logout.status, 204);
  assert.match(logout.headers.get('set-cookie') ?? '', /^admin_session=;/);
  const after = await api('GET', '/api/admin/session', { cookie });
  assert.equal(after.status, 401);
  assert.equal(after.body.error.code, 'UNAUTHENTICATED');
});

test('ผิด 5 ครั้งติดกัน ครั้งที่ 6 ได้ 429 พร้อม Retry-After แม้รหัสถูก (US2 ข้อ 8, FR-021)', async () => {
  const ip = '10.200.0.1';
  for (let i = 0; i < 5; i += 1) {
    const res = await api('POST', '/api/admin/login', { body: { password: `wrong-${i}` }, ip });
    assert.equal(res.status, 401);
  }
  const locked = await api('POST', '/api/admin/login', { body: { password: config.ADMIN_PASSWORD }, ip });
  assert.equal(locked.status, 429);
  assert.equal(locked.body.error.code, 'TOO_MANY_ATTEMPTS');
  assert.equal(locked.body.error.message, ERROR_MESSAGES.TOO_MANY_ATTEMPTS);
  const retryAfter = Number(locked.headers.get('retry-after'));
  assert.ok(retryAfter > 890 && retryAfter <= 900, `Retry-After ${retryAfter}`);
  assert.equal(locked.headers.get('set-cookie'), null);

  // เครื่องอื่นไม่โดนล็อกไปด้วย
  const other = await api('POST', '/api/admin/login', { body: { password: config.ADMIN_PASSWORD }, ip: '10.200.0.2' });
  assert.equal(other.status, 204);
});

test('เข้าสู่ระบบสำเร็จแล้วตัวนับเริ่มใหม่ จึงผิดได้อีก 4 ครั้งโดยไม่โดนล็อก', async () => {
  const ip = '10.200.0.3';
  for (let i = 0; i < 4; i += 1) {
    assert.equal((await api('POST', '/api/admin/login', { body: { password: 'nope-nope' }, ip })).status, 401);
  }
  await loginAdmin({ ip });
  for (let i = 0; i < 4; i += 1) {
    assert.equal((await api('POST', '/api/admin/login', { body: { password: 'nope-nope' }, ip })).status, 401);
  }
  assert.equal((await api('POST', '/api/admin/login', { body: { password: config.ADMIN_PASSWORD }, ip })).status, 204);
});

test('createSessionStore: token สุ่ม 32 ไบต์ หมดอายุเมื่อเลย 8 ชั่วโมง และ destroy แล้วใช้ไม่ได้ (Assumptions)', () => {
  let now = Date.UTC(2026, 11, 7, 1, 0, 0);
  const store = createSessionStore({ now: () => now });
  const first = store.create();
  const second = store.create();
  assert.notEqual(first.token, second.token);
  assert.equal(Buffer.from(first.token, 'base64url').length, 32);
  assert.equal(first.expiresAt, new Date(now + 8 * 3600 * 1000).toISOString());

  now += 8 * 3600 * 1000 - 1;
  assert.ok(store.get(first.token));
  now += 1;
  assert.equal(store.get(first.token), null);

  const third = store.create();
  store.destroy(third.token);
  assert.equal(store.get(third.token), null);
  assert.equal(store.get(undefined), null);
});
