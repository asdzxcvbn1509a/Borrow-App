// path นอก /api ตอนใช้งานจริง (หลักการ V, contracts/ui-routes.md "หลักที่ใช้ทุกหน้า")
// - ไฟล์ใน client/dist ยังเสิร์ฟตามเดิม
// - path ที่ไม่มีในหน้าเว็บ เช่น /admin ที่ลืม # ได้ 404 เป็นหน้า HTML ภาษาไทย ไม่ใช่หน้า "Cannot GET" ของ Express
// ใช้ client/dist จำลองในโฟลเดอร์ชั่วคราว test จึงไม่ขึ้นกับว่า build หน้าเว็บแล้วหรือยัง

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { NOT_FOUND_MESSAGES } from '../../shared/messages.js';
import { api, startApp, teardown } from './helpers.js';

const INDEX_HTML = '<!doctype html><html lang="th"><head><title>หน้าแรกจำลอง</title></head><body></body></html>';

let distDir;

before(async () => {
  distDir = mkdtempSync(join(tmpdir(), 'borrow-dist-'));
  writeFileSync(join(distDir, 'index.html'), INDEX_HTML);
  await startApp({ clientDist: distDir });
});

after(async () => {
  await teardown();
  rmSync(distDir, { recursive: true, force: true });
});

test('GET / ยังได้ index.html จาก client/dist', async () => {
  const res = await api('GET', '/');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  assert.equal(res.body, INDEX_HTML);
});

test('path ที่ไม่มีในหน้าเว็บได้ 404 เป็นหน้า HTML ภาษาไทยพร้อมลิงก์ไปทุกหน้า ไม่ใช่ "Cannot GET" ของ Express', async () => {
  const requests = [
    ['GET', '/admin'],
    ['GET', '/check/K7QX-3MPA'],
    ['GET', '/assets/missing.js'],
    ['POST', '/admin'],
    // decode ไม่ได้: serve-static ส่งต่อด้วย next() จึงต้องได้หน้าเดียวกัน
    ['GET', '/%E0%A4%A'],
  ];
  let first;
  for (const [method, path] of requests) {
    const res = await api(method, path);
    const label = `${method} ${path}`;
    // หน้าเดียวกันทุกคำขอ จึงไม่มีส่วนใดของ path ที่ขอถูกแสดงกลับในหน้า
    first ??= res.body;
    assert.equal(res.body, first, label);
    assert.equal(res.status, 404, label);
    assert.equal(res.headers.get('content-type'), 'text/html; charset=utf-8', label);
    const html = res.body;
    assert.match(html, /<html lang="th">/, label);
    assert.match(html, /<meta name="viewport" content="width=device-width, initial-scale=1">/, label);
    assert.match(html, /<meta name="color-scheme" content="light dark">/, label);
    assert.match(html, /<title>ไม่พบหน้านี้ · ยืมอุปกรณ์ห้องปฏิบัติการ<\/title>/, label);
    assert.match(html, /<h1>ไม่พบหน้านี้<\/h1>/, label);
    assert.match(html, /<a href="\/#\/">จองอุปกรณ์<\/a>/, label);
    assert.match(html, /<a href="\/#\/check">ตรวจสอบการยืม<\/a>/, label);
    assert.match(html, /<a href="\/#\/admin">เจ้าหน้าที่<\/a>/, label);
    assert.doesNotMatch(html, /Cannot|lang="en"/, label);
    // สีมาจากเบราว์เซอร์ตาม color-scheme เท่านั้น (หลักการ VI)
    assert.doesNotMatch(html, /(?<![\w-])color\s*:|background|#[0-9a-f]{3,8}\b|rgb\(|hsl\(/i, label);
  }
});

test('/api ที่ไม่มี route ยังได้ 404 เป็น JSON', async () => {
  const res = await api('GET', '/api/nope');
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /^application\/json/);
  assert.equal(res.body.error.code, 'NOT_FOUND');
  assert.equal(res.body.error.message, NOT_FOUND_MESSAGES.route);
});
