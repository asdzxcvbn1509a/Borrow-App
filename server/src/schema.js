// สร้างฐานข้อมูล (ถ้ายังไม่มี) แล้วรัน server/db/schema.sql (research R15)
// ใช้โดย npm run db:setup (ฐานตาม DB_NAME) และ integration test (ฐาน borrow_test)

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import mysql from 'mysql2/promise';

import { assertDatabaseName, connectionOptions } from './db.js';

const SCHEMA_PATH = join(dirname(fileURLToPath(import.meta.url)), '..', 'db', 'schema.sql');

/** ฐานข้อมูลของ integration test (แยกจากฐานที่ใช้งานจริง) */
export const TEST_DATABASE = 'borrow_test';

/** ตารางของแอป เรียงจากตารางลูกไปตารางแม่ จึงลบตามลำดับนี้ได้โดยไม่ชน foreign key */
export const APP_TABLES = Object.freeze([
  'loan_days', 'equipment_swaps', 'password_reset_codes', 'student_sessions', 'loans', 'closed_dates',
  'student_accounts', 'equipment', 'equipment_types',
]);

/**
 * สร้างฐาน database แบบ utf8mb4 / utf8mb4_0900_bin ถ้ายังไม่มี แล้วรัน schema.sql (รันซ้ำได้โดยไม่ลบข้อมูล)
 * dropTables: ลบตารางของแอปก่อน ตารางจึงตรงกับ schema.sql ล่าสุดเสมอ ใช้ได้เฉพาะฐาน borrow_test
 */
export async function applySchema(config, database, { dropTables = false } = {}) {
  assertDatabaseName(database);
  if (dropTables && database !== TEST_DATABASE) {
    throw new Error(`ลบตารางได้เฉพาะในฐาน ${TEST_DATABASE}`);
  }
  const connection = await mysql.createConnection({ ...connectionOptions(config), multipleStatements: true });
  try {
    await connection.query("SET SESSION sql_mode = 'TRADITIONAL,ONLY_FULL_GROUP_BY'");
    await connection.query(
      `CREATE DATABASE IF NOT EXISTS \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_bin`,
    );
    await connection.query(`USE \`${database}\``);
    if (dropTables) await connection.query(`DROP TABLE IF EXISTS ${APP_TABLES.join(', ')}`);
    await connection.query(readFileSync(SCHEMA_PATH, 'utf8'));
  } finally {
    await connection.end();
  }
}
