// ยกเลิกการจองที่เลยวันรับแล้วไม่มีคนมารับ (FR-036, research R4)
// ตามหัวข้อ "ยกเลิกเมื่อไม่มารับ" ใน data-model.md: ตั้ง loans.status = 'cancelled',
// loans.cancel_reason = 'no_show' และ loans.cancelled_at แล้วลบแถว loan_days ของรายการเหล่านั้น
// รันซ้ำได้โดยไม่เกิดผลซ้ำ
//
// ห้ามใส่เป็น middleware ที่รันก่อนการตรวจข้อมูล: route ต้องเรียก sweep() หลังตรวจผ่านแล้วเท่านั้น
// คำขอที่ได้ 400 จึงไม่เขียนฐานข้อมูล (หลักการ II)

import { withTransaction } from '../db.js';
import { cancelLoans } from '../services/loans.js';

const NO_SHOW_CONDITION = "status = 'booked' AND pickup_date < ?";

/** pool ต้องเป็น pool ของ createPool เพราะการยกเลิกทำใน transaction ของตัวเอง */
export async function sweepNoShows(pool, today) {
  // ส่วนใหญ่ไม่มีรายการที่เลยวันรับ จึงถามแบบไม่ล็อกก่อน คำขอทั่วไปจะได้ไม่ต้องเปิด transaction
  const { rowCount } = await pool.query(`SELECT 1 FROM loans WHERE ${NO_SHOW_CONDITION} LIMIT 1`, [today]);
  if (rowCount === 0) return;
  await withTransaction(pool, async (client) => {
    const { rows } = await client.query(`SELECT id FROM loans WHERE ${NO_SHOW_CONDITION} FOR UPDATE`, [today]);
    await cancelLoans(client, rows.map((row) => row.id), 'no_show');
  });
}

/** คืนฟังก์ชัน sweep() ที่ใช้วันนี้จาก clock ให้ route เรียกหลังตรวจข้อมูลผ่านแล้ว */
export function createSweep({ pool, clock }) {
  return () => sweepNoShows(pool, clock.today());
}
