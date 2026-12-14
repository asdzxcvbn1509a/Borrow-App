// ชะลอการลองผิด นับในหน่วยความจำ (FR-019, FR-021, research R10)
// - consecutive: true  นับครั้งที่ผิดติดกันจนกว่าจะ reset (รหัสผ่านเจ้าหน้าที่)
// - consecutive: false นับครั้งที่ผิดภายใน windowMs ล่าสุด (รหัสการยืม)
// - keyOf(req): สิ่งที่ใช้แยกตัวนับ ค่าเริ่มต้นคือ IP ส่วน 002 ใช้นับต่ออีเมลหรือต่อบัญชีด้วย (research R3)
// เมื่อผิดครบ maxFailures จะล็อก lockMs และ check() จะ throw 429 พร้อมจำนวนวินาทีที่ต้องรอ

import { tooManyAttempts } from '../errors.js';

const PRUNE_THRESHOLD = 1000;

const byIp = (req) => req.ip ?? 'unknown';

export function createThrottle({
  maxFailures,
  windowMs = Infinity,
  lockMs,
  consecutive = false,
  now = Date.now,
  keyOf = byIp,
}) {
  const entries = new Map();

  function prune(time) {
    if (entries.size < PRUNE_THRESHOLD) return;
    for (const [key, entry] of entries) {
      const recent = entry.failures.some((t) => time - t < windowMs);
      if (entry.lockedUntil <= time && !recent) entries.delete(key);
    }
  }

  /** throw 429 ถ้า key ของคำขอนี้ถูกล็อกอยู่ */
  function check(req) {
    const time = now();
    const entry = entries.get(keyOf(req));
    if (entry && entry.lockedUntil > time) {
      throw tooManyAttempts(Math.ceil((entry.lockedUntil - time) / 1000));
    }
  }

  /** บันทึกการลองผิดหนึ่งครั้ง */
  function fail(req) {
    const time = now();
    const key = keyOf(req);
    let entry = entries.get(key);
    if (!entry || (entry.lockedUntil !== 0 && entry.lockedUntil <= time)) {
      entry = { failures: [], lockedUntil: 0 };
      entries.set(key, entry);
    }
    entry.failures.push(time);
    if (!consecutive) entry.failures = entry.failures.filter((t) => time - t < windowMs);
    if (entry.failures.length >= maxFailures) {
      entry.lockedUntil = time + lockMs;
      entry.failures = [];
    }
    prune(time);
  }

  /** ล้างตัวนับของ key นี้ (เช่น เมื่อเจ้าหน้าที่เข้าสู่ระบบสำเร็จ) */
  function reset(req) {
    entries.delete(keyOf(req));
  }

  return { check, fail, reset };
}
