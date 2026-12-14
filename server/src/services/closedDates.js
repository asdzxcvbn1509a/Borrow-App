// วันปิดทำการ (FR-002, FR-030) จาก data-model.md closed_dates.closed_on และ closed_dates.note

import { isUniqueViolation, withTransaction } from '../db.js';
import { conflict } from '../errors.js';
// loans.js ก็ import listClosedDates จากไฟล์นี้ ทั้งสองไฟล์ใช้กันเฉพาะฟังก์ชันที่เรียกตอนรับคำขอ จึงโหลดได้ไม่ว่าไฟล์ใดถูก import ก่อน
import { cancelBookingsOnClosedDate, listLoansTouchingDate, toAdminLoan } from './loans.js';

/** วันปิดตั้งแต่ from ถึง to (รวมทั้งสองวัน) เรียงตามวัน ในรูป { date, note } */
export async function listClosedDates(db, from, to) {
  const { rows } = await db.query(
    `SELECT closed_on AS date, note
       FROM closed_dates
      WHERE closed_on BETWEEN ? AND ?
      ORDER BY closed_on`,
    [from, to],
  );
  return rows;
}

/** วันปิดตั้งแต่วันนี้เป็นต้นไป (GET /api/admin/closed-dates) */
export async function listUpcomingClosedDates(db, today) {
  const { rows } = await db.query(
    `SELECT closed_on AS date, note FROM closed_dates WHERE closed_on >= ? ORDER BY closed_on`,
    [today],
  );
  return rows;
}

/** การยืมที่จะกระทบถ้าเพิ่มวันนี้เป็นวันปิด โดยยังไม่เปลี่ยนอะไร */
export async function previewClosedDate(db, date, today) {
  const rows = await listLoansTouchingDate(db, date);
  return rows.map((row) => toAdminLoan(row, today));
}

/**
 * เพิ่มวันปิดตามหัวข้อ "เพิ่มวันปิด" ใน data-model.md ใน transaction เดียว
 * วันที่ปิดอยู่แล้วตอบ 409 ALREADY_CLOSED โดยไม่ยกเลิกอะไร
 * คืน { date, note, affected } โดย affected มีสถานะหลังเพิ่ม
 */
export async function addClosedDate(pool, { date, note }, today) {
  return withTransaction(pool, async (client) => {
    try {
      await client.query('INSERT INTO closed_dates (closed_on, note) VALUES (?, ?)', [date, note]);
    } catch (err) {
      // closed_on เป็น primary key วันที่ปิดอยู่แล้ว (รวมถึงคำขอที่ส่งพร้อมกัน) จึงชน key PRIMARY
      if (isUniqueViolation(err, 'PRIMARY')) throw conflict('ALREADY_CLOSED');
      throw err;
    }
    const affected = await cancelBookingsOnClosedDate(client, date);
    return { date, note, affected: affected.map((row) => toAdminLoan(row, today)) };
  });
}

/** ลบวันปิด คืน false เมื่อไม่มีวันนี้ (การยืมที่มีอยู่แล้วยังถือวันของตัวเองตามเดิม) */
export async function removeClosedDate(db, date) {
  const { rowCount } = await db.query('DELETE FROM closed_dates WHERE closed_on = ?', [date]);
  return rowCount > 0;
}
