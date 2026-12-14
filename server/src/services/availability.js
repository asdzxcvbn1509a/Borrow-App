// ประเภทอุปกรณ์และจำนวนชิ้นว่าง (FR-001, FR-006, FR-009) ตาม SQL ใน data-model.md

/** ทุกประเภทเรียงตาม equipment_types.sort_order พร้อมจำนวนชิ้นทั้งหมด */
export async function listEquipmentTypes(db) {
  const { rows } = await db.query(
    `SELECT t.id, t.code, t.name_th AS name, COUNT(e.id) AS total
       FROM equipment_types t
       LEFT JOIN equipment e ON e.type_id = t.id
      GROUP BY t.id
      ORDER BY t.sort_order, t.id`,
  );
  return rows;
}

export async function typeExists(db, typeId) {
  const { rowCount } = await db.query('SELECT 1 FROM equipment_types WHERE id = ?', [typeId]);
  return rowCount > 0;
}

/** จำนวนชิ้นที่ว่างครบทุกวันในช่วง และจำนวนทั้งหมดของประเภท (data-model.md "จำนวนชิ้นว่าง") */
export async function countAvailable(db, typeId, pickupDate, returnDate) {
  const { rows } = await db.query(
    `SELECT COUNT(*) AS total,
            COUNT(CASE WHEN NOT EXISTS (
              SELECT 1 FROM loan_days d
               WHERE d.equipment_id = e.id AND d.loan_date BETWEEN ? AND ?
            ) THEN 1 END) AS available
       FROM equipment e
      WHERE e.type_id = ?`,
    [pickupDate, returnDate, typeId],
  );
  return rows[0];
}

/**
 * ชิ้นที่ว่างครบทุกวันในช่วง (data-model.md "การจอง" ขั้น 3)
 * ชิ้นที่ยังอยู่กับการยืมที่เกินกำหนดคืนไว้ท้ายสุด แล้วเรียงตาม equipment.asset_code
 */
export async function findCandidates(db, typeId, pickupDate, returnDate, today) {
  const { rows } = await db.query(
    `SELECT e.id
       FROM equipment e
      WHERE e.type_id = ?
        AND NOT EXISTS (SELECT 1 FROM loan_days d
                         WHERE d.equipment_id = e.id AND d.loan_date BETWEEN ? AND ?)
      ORDER BY EXISTS (SELECT 1 FROM loans o
                        WHERE o.equipment_id = e.id AND o.status = 'picked_up'
                          AND o.return_date < ?),
               e.asset_code`,
    [typeId, pickupDate, returnDate, today],
  );
  return rows.map((row) => row.id);
}
