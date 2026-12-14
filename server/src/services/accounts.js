// บัญชีนักศึกษา (002 data-model.md "SQL สำคัญ", research R1, R2, R4, R7)
// - ไม่มีฟังก์ชันใดคืน password_hash หรือ code_hash และไม่มีการ log รหัสผ่านหรือรหัสตั้งรหัสผ่านใหม่ (FR-005)
// - อีเมลเทียบแบบไม่สนตัวพิมพ์ด้วย LOWER(email) ซึ่งใช้ functional unique index student_accounts_email_key ได้

import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

import { isSameAsStudentId } from '../../../shared/accountValidation.js';
import { FIELD_MESSAGES, NOT_FOUND_MESSAGES } from '../../../shared/messages.js';
import { formatLoanCode } from '../../../shared/validation.js';
import { isForeignKeyViolation, isUniqueViolation, withTransaction } from '../db.js';
import {
  accountExists, accountHasPickedUpLoan, invalidCredentials, invalidResetCode, loginRequired, notFound, validationError,
} from '../errors.js';
import { createStudentSession, deleteAccountSessions } from '../studentSessions.js';
import { cancelLoans, generateLoanCode } from './loans.js';

const STUDENT_ID_KEY = 'student_accounts_student_id_key';
const EMAIL_KEY = 'student_accounts_email_key';
const SESSION_ACCOUNT_FKEY = 'student_sessions_account_id_fkey';
const RESET_CODE_ACCOUNT_FKEY = 'password_reset_codes_account_id_fkey';

function toAccount(row) {
  return { id: row.id, fullName: row.full_name, studentId: row.student_id, email: row.email };
}

/** SHA-256 ของรหัสตั้งรหัสผ่านใหม่แบบไม่มีขีด ตารางเก็บเฉพาะค่านี้ (research R4) */
function hashResetCode(code) {
  return createHash('sha256').update(code, 'utf8').digest();
}

/** ค่าหลอกที่ไม่ตรงกับรหัสใด ใช้เทียบเมื่ออีเมลไม่มีบัญชีหรือไม่มีรหัสที่ใช้ได้ ทุกกรณีจึงทำงานเหมือนกัน */
const DUMMY_RESET_CODE_HASH = hashResetCode(randomBytes(16).toString('hex'));

function accountNotFound() {
  return notFound(NOT_FOUND_MESSAGES.account);
}

/** ข้อความของทุกช่องที่ซ้ำกับบัญชีที่มีอยู่ หรือ null ถ้าไม่ซ้ำ (FR-003) */
async function findDuplicates(db, { studentId, email }) {
  const { rows } = await db.query(
    `SELECT student_id = ? AS same_student_id, LOWER(email) = LOWER(?) AS same_email
       FROM student_accounts
      WHERE student_id = ? OR LOWER(email) = LOWER(?)`,
    [studentId, email, studentId, email],
  );
  if (rows.length === 0) return null;
  const fields = {};
  // MySQL คืนผลของการเทียบเป็น 0 หรือ 1
  if (rows.some((row) => row.same_student_id === 1)) fields.studentId = FIELD_MESSAGES.studentId.exists;
  if (rows.some((row) => row.same_email === 1)) fields.email = FIELD_MESSAGES.email.exists;
  return fields;
}

/**
 * สมัคร (FR-001–FR-003, FR-006): ตรวจข้อมูลซ้ำก่อน hash แล้วเพิ่มบัญชีกับ session ใน transaction เดียว
 * คืน { account, token, expiresAt } หรือ throw 409 ACCOUNT_EXISTS พร้อมข้อความของทุกช่องที่ซ้ำ
 * คำขอที่ส่งพร้อมกันแล้วชน UNIQUE ได้ 409 ที่ช่องของ constraint นั้น
 */
export async function registerAccount(pool, { fullName, studentId, email, password }, { passwords }) {
  const duplicates = await findDuplicates(pool, { studentId, email });
  if (duplicates) throw accountExists(duplicates);

  const passwordHash = await passwords.hash(password);
  try {
    return await withTransaction(pool, async (client) => {
      const { insertId } = await client.query(
        `INSERT INTO student_accounts (full_name, student_id, email, password_hash)
         VALUES (?, ?, ?, ?)`,
        [fullName, studentId, email, passwordHash],
      );
      const account = { id: insertId, fullName, studentId, email };
      const { token, expiresAt } = await createStudentSession(client, account.id);
      return { account, token, expiresAt };
    });
  } catch (err) {
    if (isUniqueViolation(err, STUDENT_ID_KEY)) throw accountExists({ studentId: FIELD_MESSAGES.studentId.exists });
    if (isUniqueViolation(err, EMAIL_KEY)) throw accountExists({ email: FIELD_MESSAGES.email.exists });
    throw err;
  }
}

/**
 * เข้าสู่ระบบ (FR-007): คืนบัญชีเมื่ออีเมลมีบัญชีและรหัสผ่านถูก ไม่งั้นคืน null
 * อีเมลที่ไม่มีบัญชียังตรวจกับ hash หลอก เวลาตอบของสองกรณีจึงใกล้เคียงกัน (research R1)
 */
export async function authenticate(pool, { email, password }, { passwords }) {
  const { rows } = await pool.query(
    `SELECT id, full_name, student_id, email, password_hash
       FROM student_accounts
      WHERE LOWER(email) = LOWER(?)`,
    [email],
  );
  if (rows.length === 0) {
    await passwords.verifyDummy(password);
    return null;
  }
  const [row] = rows;
  return (await passwords.verify(password, row.password_hash)) ? toAccount(row) : null;
}

/** สร้าง session หลังเข้าสู่ระบบ ถ้าบัญชีถูกลบระหว่างนั้น (ชน foreign key) ตอบเหมือนรหัสผ่านผิด */
export async function startSession(pool, accountId) {
  try {
    return await createStudentSession(pool, accountId);
  } catch (err) {
    if (isForeignKeyViolation(err, SESSION_ACCOUNT_FKEY)) throw invalidCredentials();
    throw err;
  }
}

/**
 * เปลี่ยนรหัสผ่าน (FR-033): คืน { wrongCurrentPassword: true } เมื่อรหัสผ่านเดิมไม่ถูก
 * ไม่งั้นเปลี่ยน hash ลบทุก session ของบัญชี และสร้าง session ใหม่ใน transaction เดียว แล้วคืน { token, expiresAt }
 * บัญชีที่ถูกลบไปแล้วได้ 401 LOGIN_REQUIRED
 */
export async function changePassword(pool, accountId, { currentPassword, newPassword }, { passwords }) {
  const { rows } = await pool.query('SELECT password_hash FROM student_accounts WHERE id = ?', [accountId]);
  if (rows.length === 0) throw loginRequired();
  if (!(await passwords.verify(currentPassword, rows[0].password_hash))) return { wrongCurrentPassword: true };

  const passwordHash = await passwords.hash(newPassword);
  return withTransaction(pool, async (client) => {
    const updated = await client.query('UPDATE student_accounts SET password_hash = ? WHERE id = ?', [
      passwordHash,
      accountId,
    ]);
    if (updated.rowCount === 0) throw loginRequired();
    await deleteAccountSessions(client, accountId);
    const { token, expiresAt } = await createStudentSession(client, accountId);
    return { token, expiresAt };
  });
}

/**
 * ตั้งรหัสผ่านใหม่ด้วยรหัสจากเจ้าหน้าที่ใน transaction เดียว (FR-027, data-model.md "ตั้งรหัสผ่านใหม่ด้วยรหัส", research R4)
 * input คือ value ของ validateResetPassword: resetCode เป็น 8 ตัวแบบไม่มีขีด และ newPassword แปลงด้วย NFKC แล้ว
 * - อีเมลไม่มีบัญชี หรือรหัสไม่ตรง ใช้แล้ว หมดอายุ หรือถูกแทน: throw 401 INVALID_RESET_CODE ข้อความเดียวกัน
 * - รหัสผ่านใหม่เหมือนรหัสนักศึกษา: throw 400 ที่ newPassword หลังตรวจรหัสแล้ว และ ROLLBACK รหัสจึงยังใช้ได้
 * คืน { account, token, expiresAt } ของ session ใหม่ ส่วน session เดิมทุกเครื่องของบัญชีถูกลบ
 */
export async function resetPassword(pool, { email, resetCode, newPassword }, { passwords }) {
  const codeHash = hashResetCode(resetCode);
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      'SELECT id, full_name, student_id, email FROM student_accounts WHERE LOWER(email) = LOWER(?)',
      [email],
    );
    if (rows.length === 0) {
      timingSafeEqual(codeHash, DUMMY_RESET_CODE_HASH);
      throw invalidResetCode();
    }
    const account = toAccount(rows[0]);

    // FOR UPDATE: คำขอที่ใช้รหัสเดียวกันพร้อมกันต้องรอ แล้วไม่เห็นรหัสนี้อีกเพราะ used_at ถูกตั้งแล้ว
    const { rows: codes } = await client.query(
      `SELECT code_hash FROM password_reset_codes
        WHERE account_id = ? AND used_at IS NULL AND expires_at > UTC_TIMESTAMP(3)
          FOR UPDATE`,
      [account.id],
    );
    const matches = timingSafeEqual(codeHash, codes[0]?.code_hash ?? DUMMY_RESET_CODE_HASH);
    if (codes.length === 0 || !matches) throw invalidResetCode();

    // ตรวจหลังตรวจรหัสแล้ว ไม่งั้นคนที่ไม่มีรหัสจะใช้ข้อความนี้ทายรหัสนักศึกษาของอีเมลได้ (research R4)
    if (isSameAsStudentId(newPassword, account.studentId)) {
      throw validationError({ newPassword: FIELD_MESSAGES.newPassword.sameAsStudentId });
    }

    const passwordHash = await passwords.hash(newPassword);
    await client.query('UPDATE password_reset_codes SET used_at = UTC_TIMESTAMP(3) WHERE account_id = ?', [account.id]);
    await client.query('UPDATE student_accounts SET password_hash = ? WHERE id = ?', [passwordHash, account.id]);
    await deleteAccountSessions(client, account.id);
    const { token, expiresAt } = await createStudentSession(client, account.id);
    return { account, token, expiresAt };
  });
}

// ---------------------------------------------------------------------------
// เจ้าหน้าที่: ค้น ออกรหัสตั้งรหัสผ่านใหม่ และลบบัญชี (US4)
// ---------------------------------------------------------------------------

const ADMIN_ACCOUNT_SELECT = 'SELECT id, full_name, student_id, email, created_at FROM student_accounts';

/** บัญชีในรูป "ข้อมูลบัญชี" ของ contracts/rest-api.md ซึ่งไม่มีรหัสผ่านหรือ hash (FR-025) */
function toAdminAccount(row) {
  return { ...toAccount(row), createdAt: row.created_at };
}

/**
 * ค้นบัญชีแบบตรงตัวด้วยผลของ validateAccountQuery (data-model.md "ค้นบัญชี", FR-025)
 * query เป็น { kind: 'studentId', studentId } หรือ { kind: 'email', email } ซึ่งเทียบแบบไม่สนตัวพิมพ์ คืน null เมื่อไม่พบ
 */
export async function findAccount(db, query) {
  const { rows } = query.kind === 'studentId'
    ? await db.query(`${ADMIN_ACCOUNT_SELECT} WHERE student_id = ?`, [query.studentId])
    : await db.query(`${ADMIN_ACCOUNT_SELECT} WHERE LOWER(email) = LOWER(?)`, [query.email]);
  return rows[0] ? toAdminAccount(rows[0]) : null;
}

/** บัญชีจากเลขที่บัญชี หรือ null */
export async function getAccount(db, id) {
  const { rows } = await db.query(`${ADMIN_ACCOUNT_SELECT} WHERE id = ?`, [id]);
  return rows[0] ? toAdminAccount(rows[0]) : null;
}

/**
 * ออกรหัสตั้งรหัสผ่านใหม่ (FR-026, data-model.md "ออกรหัสตั้งรหัสผ่านใหม่", research R4)
 * รหัส 8 ตัวจากชุดเดียวกับรหัสการยืม สุ่มด้วย randomInt และเก็บเฉพาะ SHA-256
 * upsert ทำให้รหัสเดิมของบัญชีใช้ไม่ได้ทันที คืน { code: "XXXX-XXXX", expiresAt } ซึ่งเป็นครั้งเดียวที่เห็นรหัส
 * อ่าน expires_at ใน transaction เดียวกับ upsert จึงได้ค่าของคำขอนี้แม้มีคำขอของบัญชีเดียวกันส่งพร้อมกัน
 */
export async function issueResetCode(pool, accountId) {
  const code = generateLoanCode();
  try {
    const { rows } = await withTransaction(pool, async (client) => {
      // UTC_TIMESTAMP(3) เป็นเวลาเดียวกันทั้งคำสั่ง รหัสจึงมีอายุ 60 นาทีพอดี
      await client.query(
        `INSERT INTO password_reset_codes (account_id, code_hash, created_at, expires_at)
         VALUES (?, ?, UTC_TIMESTAMP(3), UTC_TIMESTAMP(3) + INTERVAL 60 MINUTE) AS incoming
         ON DUPLICATE KEY UPDATE
            code_hash = incoming.code_hash, created_at = incoming.created_at,
            expires_at = incoming.expires_at, used_at = NULL`,
        [accountId, hashResetCode(code)],
      );
      return client.query('SELECT expires_at FROM password_reset_codes WHERE account_id = ?', [accountId]);
    });
    return { code: formatLoanCode(code), expiresAt: rows[0].expires_at };
  } catch (err) {
    if (isForeignKeyViolation(err, RESET_CODE_ACCOUNT_FKEY)) throw accountNotFound();
    throw err;
  }
}

/**
 * ลบบัญชีใน transaction เดียว (FR-028, FR-029, data-model.md "ลบบัญชี", research R7)
 * 1. ล็อกแถวบัญชี (การจองที่กำลังเพิ่มการยืมของบัญชีนี้จึงรอ แล้วชน foreign key หรือถูกยกเลิกในขั้น 3)
 * 2. ล็อกการยืมที่ยังไม่จบ ถ้ามี "รับแล้ว" throw 409 โดยไม่มีอะไรเปลี่ยน
 * 3. ยกเลิกการจองทั้งหมดด้วยเหตุผล staff และคืนทุกวัน
 * 4. ลบบัญชี: session และรหัสลบตาม cascade ส่วน loans.account_id เป็น NULL โดยข้อมูลผู้ยืมยังอยู่
 * คืน id ของการจองที่ถูกยกเลิก
 */
export async function deleteAccount(pool, id) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query('SELECT id FROM student_accounts WHERE id = ? FOR UPDATE', [id]);
    if (rows.length === 0) throw accountNotFound();

    const { rows: active } = await client.query(
      `SELECT id, status FROM loans
        WHERE account_id = ? AND status IN ('booked', 'picked_up')
          FOR UPDATE`,
      [id],
    );
    if (active.some((loan) => loan.status === 'picked_up')) throw accountHasPickedUpLoan();

    // ถึงตรงนี้ทุกรายการที่ล็อกไว้เป็น booked และไม่มีการยืมใหม่ของบัญชีนี้ได้ เพราะแถวบัญชีถูกล็อกอยู่
    const cancelledIds = active.map((loan) => loan.id);
    await cancelLoans(client, cancelledIds, 'staff');
    await client.query('DELETE FROM student_accounts WHERE id = ?', [id]);
    return cancelledIds;
  });
}
