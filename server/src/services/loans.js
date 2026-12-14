// การยืม: จอง ดู เปลี่ยนสถานะ และเปลี่ยนชิ้น (data-model.md, contracts/rest-api.md)
// ด่านสุดท้ายของการกันยืมซ้อนคือ UNIQUE ในฐานข้อมูล โค้ดนี้แปลง error ค่าซ้ำ (duplicate key) เป็นคำตอบที่ถูกต้อง (หลักการ I)

import { randomInt } from 'node:crypto';

import { calendarDays, countBusinessDays } from '../../../shared/dates.js';
import { CANNOT_CANCEL_PICKED_UP_MESSAGE, FIELD_MESSAGES } from '../../../shared/messages.js';
import { formatLoanCode } from '../../../shared/validation.js';
import { isForeignKeyViolation, isUniqueViolation, placeholders, withTransaction } from '../db.js';
import { conflict, HttpError, invalidState, loginRequired, notFound, validationError } from '../errors.js';
import { countAvailable, findCandidates } from './availability.js';
import { listClosedDates } from './closedDates.js';

/** 31 ตัว ไม่มี 0, O, 1, I และ L (research R7) */
const LOAN_CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const LOAN_CODE_LENGTH = 8;
const MAX_CODE_ATTEMPTS = 5;

/**
 * แถวของการยืมพร้อมชื่อประเภทและรหัสครุภัณฑ์
 * item_still_out คือคำเตือน "ชิ้นนี้ยังไม่ถูกคืน" ซึ่งคิดเฉพาะการจองที่ยังไม่รับของ
 * (data-model.md "รายการรายวันของเจ้าหน้าที่", FR-029)
 * account_id ใช้ตัดสินภายใน server เท่านั้น toPublicLoan และ toAdminLoan ไม่ส่งค่านี้ออก (002 research R6)
 */
const LOAN_SELECT = `
  SELECT l.id, l.loan_code, l.request_id, l.type_id, t.name_th AS type_name, l.equipment_id, e.asset_code,
         l.account_id,
         l.full_name, l.student_id, l.email, l.pickup_date, l.return_date, l.status, l.cancel_reason,
         l.returned_on, l.created_at, l.picked_up_at, l.returned_at, l.cancelled_at,
         (l.status = 'booked' AND EXISTS (SELECT 1 FROM loans o
                                           WHERE o.equipment_id = l.equipment_id AND o.id <> l.id
                                             AND o.status = 'picked_up')) AS item_still_out
    FROM loans l
    JOIN equipment_types t ON t.id = l.type_id
    JOIN equipment e ON e.id = l.equipment_id`;
const DAY_ORDER_COLUMNS = 't.sort_order, e.asset_code, l.id';

export function generateLoanCode() {
  let code = '';
  for (let i = 0; i < LOAN_CODE_LENGTH; i += 1) code += LOAN_CODE_ALPHABET[randomInt(LOAN_CODE_ALPHABET.length)];
  return code;
}

/** เห็นแค่ 4 หลักท้าย เช่น ******4567 (FR-016) */
export function maskStudentId(studentId) {
  return '*'.repeat(Math.max(0, studentId.length - 4)) + studentId.slice(-4);
}

/** ผลของ POST /api/loans ตาม contracts/rest-api.md โดยไม่มีอีเมลและรหัสนักศึกษาเต็ม (FR-016, FR-035) */
export function toPublicLoan(row, closedDates = []) {
  return {
    loanCode: formatLoanCode(row.loan_code),
    status: row.status,
    type: { id: row.type_id, name: row.type_name },
    assetCode: row.asset_code,
    pickupDate: row.pickup_date,
    returnDate: row.return_date,
    businessDays: countBusinessDays(row.pickup_date, row.return_date, closedDates),
    fullName: row.full_name,
    studentIdMasked: maskStudentId(row.student_id),
  };
}

/** toPublicLoan พร้อมนับวันทำการด้วยวันปิดในช่วงของการยืมนั้น */
export async function describePublicLoan(db, row) {
  const closedDates = await listClosedDates(db, row.pickup_date, row.return_date);
  return toPublicLoan(row, closedDates);
}

/**
 * ผลของ GET /api/loans/:code คือ toPublicLoan พร้อม cancelReason หรือ null เมื่อไม่พบ
 * ไม่มีอีเมลและรหัสนักศึกษาเต็ม (FR-016, FR-035)
 */
export async function getPublicLoan(db, code) {
  const row = await findLoanByCode(db, code);
  if (!row) return null;
  return { ...(await describePublicLoan(db, row)), cancelReason: row.cancel_reason };
}

export async function findLoanById(db, id) {
  const { rows } = await db.query(`${LOAN_SELECT} WHERE l.id = ?`, [id]);
  return rows[0] ?? null;
}

export async function findLoanByCode(db, code) {
  const { rows } = await db.query(`${LOAN_SELECT} WHERE l.loan_code = ?`, [code]);
  return rows[0] ?? null;
}

async function findLoanByRequestId(db, requestId) {
  const { rows } = await db.query(`${LOAN_SELECT} WHERE l.request_id = ?`, [requestId]);
  return rows[0] ?? null;
}

/**
 * ลองจองชิ้นนี้ภายใต้ SAVEPOINT pick (data-model.md "การจอง" ขั้น 4)
 * ข้อมูลผู้ยืมมาจากแถวบัญชีที่อ่านมาพร้อม session ซึ่งผ่านกติกาตอนสมัครแล้ว พร้อม account_id (002 FR-015, FR-016)
 * คืน id ของการยืม หรือ null เมื่อชิ้นนี้ถูกจองวันใดวันหนึ่งไปแล้ว
 */
async function tryItem(client, input, account, equipmentId) {
  const { requestId, typeId, pickupDate, returnDate } = input;
  // หนึ่งแถวต่อวันตามปฏิทิน รวมเสาร์–อาทิตย์และวันปิดที่อยู่ระหว่างกลาง (FR-005)
  const days = calendarDays(pickupDate, returnDate);
  for (let attempt = 1; ; attempt += 1) {
    await client.query('SAVEPOINT pick');
    try {
      const { insertId: loanId } = await client.query(
        `INSERT INTO loans (loan_code, request_id, type_id, equipment_id, account_id, full_name, student_id, email,
                            pickup_date, return_date)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          generateLoanCode(), requestId, typeId, equipmentId, account.id, account.fullName, account.studentId, account.email,
          pickupDate, returnDate,
        ],
      );
      await client.query(
        `INSERT INTO loan_days (loan_id, equipment_id, loan_date) VALUES ${days.map(() => '(?, ?, ?)').join(', ')}`,
        days.flatMap((day) => [loanId, equipmentId, day]),
      );
      await client.query('RELEASE SAVEPOINT pick');
      return loanId;
    } catch (err) {
      if (isUniqueViolation(err, 'loan_days_one_loan_per_item_per_day')) {
        await client.query('ROLLBACK TO SAVEPOINT pick');
        return null;
      }
      if (isUniqueViolation(err, 'loans_loan_code_key') && attempt < MAX_CODE_ATTEMPTS) {
        await client.query('ROLLBACK TO SAVEPOINT pick');
        continue;
      }
      throw err;
    }
  }
}

/**
 * ขั้น 1 ของ "จองด้วยบัญชี" (002 data-model.md): requestId ที่มีการยืมอยู่แล้ว
 * เป็นการยืมของบัญชีนี้ได้รายการเดิม (200) ส่วนการยืมของบัญชีอื่นหรือการยืมเก่าได้ 400 ที่ช่อง requestId (FR-022)
 */
function repeatedRequest(loan, account) {
  if (loan.account_id !== account.id) throw validationError({ requestId: FIELD_MESSAGES.requestId.invalid });
  return { created: false, loan };
}

async function bookInTransaction(client, input, account, today) {
  const { requestId, typeId, pickupDate, returnDate } = input;
  // กติกาต่อผู้ยืมนับตามรหัสนักศึกษาของบัญชี จึงรวมการยืมที่สร้างก่อนมีระบบสมาชิกด้วย (002 FR-017)
  const { studentId } = account;

  // ขั้น 1: กดยืนยันซ้ำได้การยืมเดิม (FR-015)
  const existing = await findLoanByRequestId(client, requestId);
  if (existing) return repeatedRequest(existing, account);

  // ขั้น 2: งดจองทุกประเภทระหว่างที่มีของเกินกำหนดคืน (FR-037)
  const overdue = await client.query(
    `SELECT 1 FROM loans WHERE student_id = ? AND status = 'picked_up' AND return_date < ? LIMIT 1`,
    [studentId, today],
  );
  if (overdue.rowCount > 0) throw conflict('OVERDUE_LOAN');

  // ประเภทละ 1 รายการ (FR-012) ตรวจก่อนเพื่อให้ได้ข้อความที่ตรงเหตุ ส่วน unique index loans_one_active_loan_per_type ยังเป็นด่านสุดท้าย
  const active = await client.query(
    `SELECT 1 FROM loans WHERE student_id = ? AND type_id = ? AND status IN ('booked', 'picked_up') LIMIT 1`,
    [studentId, typeId],
  );
  if (active.rowCount > 0) throw conflict('ACTIVE_LOAN_SAME_TYPE');

  // ขั้น 3–4: ไล่ลองทีละชิ้น
  const candidates = await findCandidates(client, typeId, pickupDate, returnDate, today);
  for (const equipmentId of candidates) {
    const loanId = await tryItem(client, input, account, equipmentId);
    if (loanId !== null) return { created: true, loan: await findLoanById(client, loanId) };
  }

  // ขั้น 5: ไม่มีชิ้นไหนสำเร็จ ตอบพร้อมจำนวนว่างที่นับใหม่ (FR-011)
  const { available, total } = await countAvailable(client, typeId, pickupDate, returnDate);
  throw conflict('NO_AVAILABILITY', { available, total });
}

/**
 * จองตามหัวข้อ "การจอง" ขั้น 1–5 ใน data-model.md ใน transaction เดียว (READ COMMITTED)
 * โดยใช้บัญชีที่เข้าสู่ระบบ (account คือ req.student) ตามหัวข้อ "จองด้วยบัญชี" ของ 002 data-model.md
 * คืน { created, loan } โดย created เป็น false เมื่อ requestId ซ้ำกับการจองเดิมของบัญชีนี้
 */
export async function createLoan(pool, input, { today, account }) {
  try {
    return await withTransaction(pool, (client) => bookInTransaction(client, input, account, today));
  } catch (err) {
    // บัญชีถูกลบระหว่างจอง: FK ของ account_id ปฏิเสธการเพิ่มการยืม ตอบเหมือนยังไม่ได้เข้าสู่ระบบ (002 research R6)
    if (isForeignKeyViolation(err, 'loans_account_id_fkey')) throw loginRequired();
    // คำขอที่ใช้ requestId เดียวกันซึ่งส่งพร้อมกันอาจบันทึกเสร็จหลังขั้น 1 ของคำขอนี้ จึงชน UNIQUE ของ request_id
    // หรือของประเภทละ 1 หรือได้ 409 จากการตรวจขั้นถัดไปที่เห็นการยืมนั้นแล้ว (เช่น ACTIVE_LOAN_SAME_TYPE)
    // ถ้ามีการยืมของ requestId นี้แล้วให้ตัดสินแบบขั้น 1 (FR-015)
    const concurrentRequest = isUniqueViolation(err, 'loans_request_id_key')
      || isUniqueViolation(err, 'loans_one_active_loan_per_type')
      || (err instanceof HttpError && err.status === 409);
    if (concurrentRequest) {
      const existing = await findLoanByRequestId(pool, input.requestId);
      if (existing) return repeatedRequest(existing, account);
      if (isUniqueViolation(err, 'loans_one_active_loan_per_type')) throw conflict('ACTIVE_LOAN_SAME_TYPE');
    }
    throw err;
  }
}

// ---------------------------------------------------------------------------
// เจ้าหน้าที่: ดูรายการ ดูรายละเอียด และเปลี่ยนสถานะ (US2)
// ---------------------------------------------------------------------------

/** รับไปแล้วและเลยวันคืน (data-model.md "ค่าที่คำนวณเอา") ใช้ทั้งฝั่งเจ้าหน้าที่และหน้า "การยืมของฉัน" */
function isOverdueLoan(row, today) {
  return row.status === 'picked_up' && row.return_date < today;
}

/**
 * การยืมแบบเต็มสำหรับเจ้าหน้าที่ รวมอีเมล รหัสนักศึกษา และเวลาทุกสถานะ (FR-022–FR-024)
 */
export function toAdminLoan(row, today) {
  return {
    loanCode: formatLoanCode(row.loan_code),
    status: row.status,
    cancelReason: row.cancel_reason,
    isOverdue: isOverdueLoan(row, today),
    type: { id: row.type_id, name: row.type_name },
    assetCode: row.asset_code,
    pickupDate: row.pickup_date,
    returnDate: row.return_date,
    returnedOn: row.returned_on,
    fullName: row.full_name,
    studentId: row.student_id,
    email: row.email,
    createdAt: row.created_at,
    pickedUpAt: row.picked_up_at,
    returnedAt: row.returned_at,
    cancelledAt: row.cancelled_at,
    // MySQL คืนผลของนิพจน์ตรรกะเป็น 0 หรือ 1
    itemStillOut: Boolean(row.item_still_out),
  };
}

async function listSwaps(db, loanId) {
  const { rows } = await db.query(
    `SELECT f.asset_code AS from_asset_code, t.asset_code AS to_asset_code, s.swapped_at
       FROM equipment_swaps s
       JOIN equipment f ON f.id = s.from_equipment_id
       JOIN equipment t ON t.id = s.to_equipment_id
      WHERE s.loan_id = ?
      ORDER BY s.swapped_at, s.id`,
    [loanId],
  );
  return rows.map((row) => ({
    fromAssetCode: row.from_asset_code,
    toAssetCode: row.to_asset_code,
    swappedAt: row.swapped_at,
  }));
}

/** toAdminLoan พร้อมประวัติเปลี่ยนชิ้น (FR-024, FR-039) */
export async function describeAdminLoan(db, row, today) {
  return { ...toAdminLoan(row, today), swaps: await listSwaps(db, row.id) };
}

/** รายละเอียดเต็มของการยืม หรือ null เมื่อไม่พบรหัสนี้ */
export async function getAdminLoan(db, code, today) {
  const row = await findLoanByCode(db, code);
  return row ? describeAdminLoan(db, row, today) : null;
}

/**
 * รายการของวันหนึ่งตามหัวข้อ "รายการรายวันของเจ้าหน้าที่" ใน data-model.md
 * overdue มีเฉพาะเมื่อ date เป็นวันนี้ (FR-022, FR-023, FR-029)
 */
export async function listDay(db, date, today) {
  const select = async (where, params, order = `ORDER BY ${DAY_ORDER_COLUMNS}`) => {
    const { rows } = await db.query(`${LOAN_SELECT} WHERE ${where} ${order}`, params);
    return rows.map((row) => toAdminLoan(row, today));
  };
  const isToday = date === today;
  const [handovers, returns, overdue] = await Promise.all([
    select(`l.pickup_date = ? AND l.status <> 'cancelled'`, [date]),
    select(`l.return_date = ? AND l.status <> 'cancelled'`, [date]),
    isToday
      ? select(`l.status = 'picked_up' AND l.return_date < ?`, [today], `ORDER BY l.return_date, ${DAY_ORDER_COLUMNS}`)
      : null,
  ]);
  return isToday ? { date, isToday, handovers, returns, overdue } : { date, isToday, handovers, returns };
}

// ---------------------------------------------------------------------------
// การยืมของบัญชี: หน้า "การยืมของฉัน" (002 US3) และหน้าบัญชีนักศึกษาของเจ้าหน้าที่ (002 US4)
// ---------------------------------------------------------------------------

/**
 * รายการหนึ่งของ GET /api/me/loans (002 contracts/rest-api.md)
 * ไม่มีชื่อ รหัสนักศึกษา หรืออีเมล เพราะเป็นของบัญชีที่เข้าสู่ระบบอยู่ และ isOverdue คิดแบบเดียวกับ toAdminLoan
 */
export function toAccountLoan(row, today) {
  return {
    loanCode: formatLoanCode(row.loan_code),
    status: row.status,
    cancelReason: row.cancel_reason,
    isOverdue: isOverdueLoan(row, today),
    type: { id: row.type_id, name: row.type_name },
    assetCode: row.asset_code,
    pickupDate: row.pickup_date,
    returnDate: row.return_date,
  };
}

/**
 * การยืมทุกรายการของบัญชี (002 data-model.md "การยืมของฉัน") การยืมที่ไม่ผูกบัญชีไม่อยู่ในรายการ (002 FR-023)
 * เรียงตาม 002 FR-020: รายการที่ยังไม่จบอยู่ก่อนโดยวันรับเก่าไปใหม่ แล้วรายการที่จบแล้วโดยวันรับใหม่ไปเก่า
 */
export async function listAccountLoans(db, accountId, today) {
  const { rows } = await db.query(
    `${LOAN_SELECT}
      WHERE l.account_id = ?
      ORDER BY (l.status IN ('booked', 'picked_up')) DESC,
               CASE WHEN l.status IN ('booked', 'picked_up') THEN l.pickup_date END,
               l.pickup_date DESC, l.id DESC`,
    [accountId],
  );
  return rows.map((row) => toAccountLoan(row, today));
}

/**
 * การยืม "จองแล้ว" และ "รับแล้ว" ของบัญชีในรูปการยืมแบบเต็มของ 001 ที่ไม่มี swaps เรียงตามวันรับ
 * (002 data-model.md "ค้นบัญชี", FR-025, FR-028)
 */
export async function listActiveAccountLoans(db, accountId, today) {
  const { rows } = await db.query(
    `${LOAN_SELECT}
      WHERE l.account_id = ? AND l.status IN ('booked', 'picked_up')
      ORDER BY l.pickup_date, l.id`,
    [accountId],
  );
  return rows.map((row) => toAdminLoan(row, today));
}

/** การยืมตาม id ในรูปการยืมแบบเต็มที่ไม่มี swaps ใช้กับ cancelledLoans หลัง COMMIT ของการลบบัญชี (002 FR-028) */
export async function listLoansByIds(db, ids, today) {
  if (ids.length === 0) return [];
  const { rows } = await db.query(
    `${LOAN_SELECT} WHERE l.id IN (${placeholders(ids)}) ORDER BY l.pickup_date, l.id`,
    ids,
  );
  return rows.map((row) => toAdminLoan(row, today));
}

/**
 * สถานะล่าสุดของรหัสนี้ หรือ null เมื่อไม่พบ ใช้อธิบายว่าทำไม UPDATE ไม่โดนแถวใด
 * ถ้าส่ง accountId มา นับเฉพาะการยืมของบัญชีนั้น การยืมของคนอื่นจึงเหมือนไม่พบ (002 FR-022)
 */
async function currentStatus(db, code, accountId) {
  const { rows } = accountId === undefined
    ? await db.query('SELECT status FROM loans WHERE loan_code = ?', [code])
    : await db.query('SELECT status FROM loans WHERE loan_code = ? AND account_id = ?', [code, accountId]);
  return rows[0]?.status ?? null;
}

/**
 * "รับแล้ว": booked → picked_up ได้เฉพาะเมื่อวันนี้เป็นวันรับ (FR-025, FR-028)
 * คืนแถวของการยืมหลังเปลี่ยนสถานะ
 */
export async function pickupLoan(pool, code, today) {
  return withTransaction(pool, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE loans SET status = 'picked_up', picked_up_at = UTC_TIMESTAMP(3)
        WHERE loan_code = ? AND status = 'booked' AND pickup_date = ?`,
      [code, today],
    );
    if (rowCount === 0) {
      const status = await currentStatus(client, code);
      if (status === null) throw notFound();
      if (status !== 'booked') throw invalidState(status);
      throw conflict('NOT_PICKUP_DAY');
    }
    return findLoanByCode(client, code);
  });
}

/**
 * "คืนแล้ว": picked_up → returned โดย returned_on เป็นวันนี้
 * แล้วคืนวันที่หลังวันนี้ให้จองได้ (data-model.md "คืน", FR-026)
 */
export async function returnLoan(pool, code, today) {
  return withTransaction(pool, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE loans SET status = 'returned', returned_on = ?, returned_at = UTC_TIMESTAMP(3)
        WHERE loan_code = ? AND status = 'picked_up'`,
      [today, code],
    );
    if (rowCount === 0) {
      const status = await currentStatus(client, code);
      throw status === null ? notFound() : invalidState(status);
    }
    const loan = await findLoanByCode(client, code);
    await client.query('DELETE FROM loan_days WHERE loan_id = ? AND loan_date > ?', [loan.id, today]);
    return loan;
  });
}

/**
 * ยกเลิก booked → cancelled ด้วยเหตุผล student หรือ staff แล้วคืนทุกวันให้จองได้ (FR-017, FR-018, FR-027)
 * นักศึกษายกเลิกการยืมที่รับของไปแล้วได้ข้อความเฉพาะ (US3 ข้อ 3)
 * ยกเลิกผ่านบัญชี (002 data-model.md "ยกเลิกผ่านบัญชี"): ส่ง { accountId } แล้วเงื่อนไข account_id อยู่ใน WHERE
 * ทั้งตอนยกเลิกและตอนอ่านสถานะ การยืมของบัญชีอื่นหรือการยืมที่ไม่ผูกบัญชีจึงได้ 404 (002 FR-021, FR-022)
 * การเรียกที่ไม่ส่ง accountId ทำงานเหมือน 001
 */
export async function cancelLoan(pool, code, reason, { accountId } = {}) {
  const owned = accountId !== undefined;
  return withTransaction(pool, async (client) => {
    const { rowCount } = await client.query(
      `UPDATE loans SET status = 'cancelled', cancel_reason = ?, cancelled_at = UTC_TIMESTAMP(3)
        WHERE loan_code = ? AND status = 'booked' ${owned ? 'AND account_id = ?' : ''}`,
      owned ? [reason, code, accountId] : [reason, code],
    );
    if (rowCount === 0) {
      const status = await currentStatus(client, code, accountId);
      if (status === null) throw notFound();
      if (status === 'picked_up' && reason === 'student') throw invalidState(status, CANNOT_CANCEL_PICKED_UP_MESSAGE);
      throw invalidState(status);
    }
    const loan = await findLoanByCode(client, code);
    await client.query('DELETE FROM loan_days WHERE loan_id = ?', [loan.id]);
    return loan;
  });
}

/**
 * ยกเลิกการจองหลายรายการพร้อมกันด้วยเหตุผลเดียว แล้วคืนทุกวันของรายการเหล่านั้นให้จองได้
 * ใช้กับ "ยกเลิกเมื่อไม่มารับ" (sweep), "เพิ่มวันปิด" และ "ลบบัญชี" (data-model.md, 002 data-model.md)
 * ids ต้องเป็นการยืม booked ที่ transaction นี้ล็อกไว้แล้วด้วย SELECT ... FOR UPDATE
 */
export async function cancelLoans(client, ids, reason) {
  if (ids.length === 0) return;
  await client.query(
    `UPDATE loans SET status = 'cancelled', cancel_reason = ?, cancelled_at = UTC_TIMESTAMP(3)
      WHERE id IN (${placeholders(ids)})`,
    [reason, ...ids],
  );
  await client.query(`DELETE FROM loan_days WHERE loan_id IN (${placeholders(ids)})`, ids);
}

/**
 * "เปลี่ยนชิ้น" ตามหัวข้อ "เปลี่ยนชิ้น" ขั้น 1–4 ใน data-model.md (FR-039, หลักการ I)
 * ย้ายการจองไปชิ้นอื่นประเภทเดียวกันที่ว่างครบทุกวันและไม่มีของค้าง
 * UNIQUE ของ loan_days ยังเป็นด่านสุดท้ายเมื่อมีการจองแย่งชิ้นเดียวกันพร้อมกัน
 */
export async function swapLoan(pool, code) {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query(
      `SELECT id, type_id, equipment_id, pickup_date, return_date, status
         FROM loans WHERE loan_code = ? FOR UPDATE`,
      [code],
    );
    const loan = rows[0];
    if (!loan) throw notFound();
    if (loan.status !== 'booked') throw invalidState(loan.status);

    const { rows: candidates } = await client.query(
      `SELECT e.id
         FROM equipment e
        WHERE e.type_id = ? AND e.id <> ?
          AND NOT EXISTS (SELECT 1 FROM loan_days d
                           WHERE d.equipment_id = e.id AND d.loan_date BETWEEN ? AND ?)
          AND NOT EXISTS (SELECT 1 FROM loans o WHERE o.equipment_id = e.id AND o.status = 'picked_up')
        ORDER BY e.asset_code`,
      [loan.type_id, loan.equipment_id, loan.pickup_date, loan.return_date],
    );

    for (const { id: toEquipmentId } of candidates) {
      await client.query('SAVEPOINT swap');
      try {
        // FK (loan_id, equipment_id) ของ loan_days เป็น ON UPDATE CASCADE แถวรายวันจึงย้ายตามไปด้วย
        // ถ้าชิ้นใหม่มีคนจองวันใดวันหนึ่งไปแล้ว MySQL ตอบ error 1761 ซึ่ง isUniqueViolation นับเป็นค่าซ้ำด้วย
        await client.query('UPDATE loans SET equipment_id = ? WHERE id = ?', [toEquipmentId, loan.id]);
        await client.query('RELEASE SAVEPOINT swap');
      } catch (err) {
        if (!isUniqueViolation(err, 'loan_days_one_loan_per_item_per_day')) throw err;
        await client.query('ROLLBACK TO SAVEPOINT swap');
        continue;
      }
      await client.query(
        'INSERT INTO equipment_swaps (loan_id, from_equipment_id, to_equipment_id) VALUES (?, ?, ?)',
        [loan.id, loan.equipment_id, toEquipmentId],
      );
      return findLoanById(client, loan.id);
    }
    throw conflict('NO_ALTERNATIVE');
  });
}

// ---------------------------------------------------------------------------
// วันปิดทำการ: การยืมที่กระทบ (US4, FR-030)
// ---------------------------------------------------------------------------

const AFFECTED_ORDER = `ORDER BY ${DAY_ORDER_COLUMNS}`;

/** การยืมที่ยังไม่จบซึ่งวันรับหรือวันคืนตรงวันที่กำหนด (data-model.md "รายการที่กระทบเมื่อเพิ่มวันปิด") */
export async function listLoansTouchingDate(db, date) {
  const { rows } = await db.query(
    `${LOAN_SELECT}
      WHERE l.status IN ('booked', 'picked_up') AND (l.pickup_date = ? OR l.return_date = ?)
      ${AFFECTED_ORDER}`,
    [date, date],
  );
  return rows;
}

/**
 * ขั้น 2–3 ของหัวข้อ "เพิ่มวันปิด" ใน data-model.md (เรียกใน transaction เดียวกับการเพิ่มวันปิด)
 * ยกเลิกการจอง booked ที่วันรับหรือวันคืนตรงวันนั้นด้วยเหตุผล staff แล้วคืนทุกวันของรายการเหล่านั้น
 * คืนแถวของรายการที่ถูกยกเลิก และการยืม picked_up ที่วันรับหรือวันคืนตรงวันนั้น (สถานะไม่เปลี่ยน)
 */
export async function cancelBookingsOnClosedDate(client, date) {
  const { rows: booked } = await client.query(
    `SELECT id FROM loans WHERE status = 'booked' AND (pickup_date = ? OR return_date = ?) FOR UPDATE`,
    [date, date],
  );
  const cancelledIds = booked.map((row) => row.id);
  await cancelLoans(client, cancelledIds, 'staff');
  const cancelledCondition = cancelledIds.length > 0 ? `l.id IN (${placeholders(cancelledIds)}) OR ` : '';
  const { rows } = await client.query(
    `${LOAN_SELECT}
      WHERE ${cancelledCondition}(l.status = 'picked_up' AND (l.pickup_date = ? OR l.return_date = ?))
      ${AFFECTED_ORDER}`,
    [...cancelledIds, date, date],
  );
  return rows;
}
