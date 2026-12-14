// npm run db:setup: สร้างฐานข้อมูลตาม DB_NAME (ถ้ายังไม่มี) และตารางจาก server/db/schema.sql
// แล้วบอกจำนวนประเภทและจำนวนอุปกรณ์ รันซ้ำได้โดยไม่ลบข้อมูล และไม่พิมพ์ค่าลับ (หลักการ IV)

import { loadEnv, EnvError } from '../src/env.js';
import { connectionHint, createPool, describeDbTarget } from '../src/db.js';
import { applySchema } from '../src/schema.js';

async function main() {
  let config;
  try {
    config = loadEnv();
  } catch (err) {
    if (err instanceof EnvError) {
      console.error(`สร้างฐานข้อมูลไม่ได้: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  const target = describeDbTarget(config);
  try {
    await applySchema(config, config.DB_NAME);
  } catch (err) {
    const hint = err.code === 'ER_BAD_DB_ERROR' ? 'ตรวจ DB_NAME ใน server/.env' : connectionHint(err);
    console.error(`สร้างฐานข้อมูล ${target} ไม่ได้ (${err.code ?? 'ไม่ทราบรหัส'}): ${hint}`);
    if (!err.code) console.error(err.stack ?? String(err));
    process.exitCode = 1;
    return;
  }

  const pool = createPool(config);
  try {
    const { rows } = await pool.query(
      `SELECT (SELECT COUNT(*) FROM equipment_types) AS types, (SELECT COUNT(*) FROM equipment) AS items`,
    );
    console.log(`ฐานข้อมูล ${target} พร้อมใช้งาน: อุปกรณ์ ${rows[0].types} ประเภท ${rows[0].items} ชิ้น`);
  } finally {
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err?.stack ?? String(err));
  process.exitCode = 1;
});
