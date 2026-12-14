// เก็บและตรวจรหัสผ่านด้วย scrypt ที่มีในตัว Node (FR-005, FR-007, research R1)
// - รูปที่เก็บ: scrypt$N$r$p$<salt base64url>$<hash base64url> (data-model.md student_accounts.password_hash)
// - แปลงรหัสผ่านด้วย NFKC ทุกครั้งก่อน hash และก่อนตรวจ ไม่ตัดช่องว่าง และแยกตัวพิมพ์เล็กใหญ่
// - ค่า N, r, p ตอนตรวจอ่านจากข้อความที่เก็บ จึงเพิ่มค่าภายหลังได้โดยบัญชีเดิมยังเข้าได้
// - ไฟล์นี้ไม่ log รหัสผ่านหรือ hash ใดๆ

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const KEY_LENGTH = 32;
const SALT_LENGTH = 16;
const MAXMEM = 64 * 1024 * 1024;
const PREFIX = 'scrypt';
const BASE64URL = /^[A-Za-z0-9_-]+$/;
const POSITIVE_INTEGER = /^[1-9][0-9]{0,9}$/;

function derive(password, salt, { N, r, p }, keyLength = KEY_LENGTH) {
  return new Promise((resolve, reject) => {
    scrypt(password.normalize('NFKC'), salt, keyLength, { N, r, p, maxmem: MAXMEM }, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

function encode({ N, r, p }, salt, hash) {
  return [PREFIX, N, r, p, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

/** แยกข้อความที่เก็บเป็นพารามิเตอร์ salt และ hash หรือคืน null เมื่อผิดรูป */
function parse(stored) {
  if (typeof stored !== 'string') return null;
  const parts = stored.split('$');
  if (parts.length !== 6 || parts[0] !== PREFIX) return null;
  const [, rawN, rawR, rawP, rawSalt, rawHash] = parts;
  if (![rawN, rawR, rawP].every((value) => POSITIVE_INTEGER.test(value))) return null;
  if (!BASE64URL.test(rawSalt) || !BASE64URL.test(rawHash)) return null;
  const params = { N: Number(rawN), r: Number(rawR), p: Number(rawP) };
  const salt = Buffer.from(rawSalt, 'base64url');
  const hash = Buffer.from(rawHash, 'base64url');
  if (salt.length === 0 || hash.length === 0) return null;
  return { params, salt, hash };
}

export function createPasswordHasher({ N = 32768, r = 8, p = 3 } = {}) {
  const params = { N, r, p };

  /** hash รหัสผ่านด้วย salt ใหม่ คืนข้อความที่เก็บลงฐานข้อมูล */
  async function hash(password) {
    const salt = randomBytes(SALT_LENGTH);
    const key = await derive(password, salt, params);
    return encode(params, salt, key);
  }

  // hash หลอกสร้างครั้งเดียวตอนสร้าง hasher (ตอนเริ่ม server) จากรหัสสุ่มที่ไม่มีใครรู้
  // ถ้าพารามิเตอร์ผิด error จะไปโผล่ตอนเรียก verifyDummy แทนที่จะเป็น unhandled rejection
  const dummy = hash(randomBytes(SALT_LENGTH).toString('base64url'));
  dummy.catch(() => {});

  /** true เมื่อรหัสผ่านตรงกับข้อความที่เก็บ false เมื่อไม่ตรง ไม่ใช่ข้อความ หรือข้อความที่เก็บผิดรูป */
  async function verify(password, stored) {
    if (typeof password !== 'string') return false;
    const parsed = parse(stored);
    if (!parsed) return false;
    let key;
    try {
      key = await derive(password, parsed.salt, parsed.params, parsed.hash.length);
    } catch {
      return false; // พารามิเตอร์ที่ scrypt ไม่รับ เช่น N ไม่ใช่กำลังของ 2
    }
    return timingSafeEqual(key, parsed.hash);
  }

  /** ตรวจกับ hash หลอกเพื่อให้เวลาตอบใกล้เคียงกรณีที่มีบัญชี แล้วคืน false เสมอ (FR-007) */
  async function verifyDummy(password) {
    await verify(typeof password === 'string' ? password : '', await dummy);
    return false;
  }

  return { hash, verify, verifyDummy };
}
