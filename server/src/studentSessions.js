// session ของนักศึกษาเก็บในฐานข้อมูล (FR-006, FR-009, FR-010, research R2, data-model.md "session")
// - token สุ่ม 32 ไบต์ ส่งใน cookie เป็น base64url และตารางเก็บเฉพาะ SHA-256 ของค่านั้น
// - อายุ 7 วันนับจากเวลาเข้าสู่ระบบ และไม่ต่ออายุตามการใช้งาน
// - ทุกฟังก์ชันรับ pool หรือ client ของ transaction (db) และไม่ log token

import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;
// 32 ไบต์เป็น base64url แบบไม่มี padding ได้ 43 ตัว ค่าที่ไม่ใช่รูปนี้ไม่ต้องถามฐานข้อมูล
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

function hashToken(token) {
  return createHash('sha256').update(token, 'utf8').digest();
}

function isWellFormedToken(token) {
  return typeof token === 'string' && TOKEN_PATTERN.test(token);
}

/** ลบ session ที่หมดอายุทิ้ง แล้วสร้าง session ใหม่ของบัญชี คืน { token, expiresAt } */
export async function createStudentSession(db, accountId) {
  await db.query('DELETE FROM student_sessions WHERE expires_at <= UTC_TIMESTAMP(3)');
  const token = randomBytes(TOKEN_BYTES).toString('base64url');
  const tokenHash = hashToken(token);
  // created_at ใช้ค่าเริ่มต้น UTC_TIMESTAMP(3) ซึ่งเป็นเวลาเดียวกันทั้งคำสั่ง อายุจึงเป็น 7 วันพอดี
  await db.query(
    `INSERT INTO student_sessions (token_hash, account_id, expires_at)
     VALUES (?, ?, UTC_TIMESTAMP(3) + INTERVAL 7 DAY)`,
    [tokenHash, accountId],
  );
  const { rows } = await db.query('SELECT expires_at FROM student_sessions WHERE token_hash = ?', [tokenHash]);
  return { token, expiresAt: rows[0].expires_at };
}

/** ข้อมูลบัญชีกับ expiresAt ของ session ที่ยังไม่หมดอายุ หรือ null */
export async function findStudentSession(db, token) {
  if (!isWellFormedToken(token)) return null;
  const { rows } = await db.query(
    `SELECT a.id, a.full_name, a.student_id, a.email, s.expires_at
       FROM student_sessions s
       JOIN student_accounts a ON a.id = s.account_id
      WHERE s.token_hash = ? AND s.expires_at > UTC_TIMESTAMP(3)`,
    [hashToken(token)],
  );
  if (rows.length === 0) return null;
  const [row] = rows;
  return {
    id: row.id,
    fullName: row.full_name,
    studentId: row.student_id,
    email: row.email,
    expiresAt: row.expires_at,
  };
}

/** ลบเฉพาะ session ของ token นี้ (ออกจากระบบเฉพาะเครื่องนั้น) */
export async function deleteStudentSession(db, token) {
  if (!isWellFormedToken(token)) return;
  await db.query('DELETE FROM student_sessions WHERE token_hash = ?', [hashToken(token)]);
}

/** ลบทุก session ของบัญชี (ตั้งหรือเปลี่ยนรหัสผ่าน) */
export async function deleteAccountSessions(db, accountId) {
  await db.query('DELETE FROM student_sessions WHERE account_id = ?', [accountId]);
}
