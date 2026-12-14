// การเชื่อมต่อ MySQL 8.4 ผ่าน pool ของ mysql2 (research R2, R5, R15)
// SQL ทั้งหมดในโปรเจกต์ต้องเป็น parameterized query: คำสั่งที่มี parameter ส่งผ่าน execute() ซึ่งเป็น prepared statement ฝั่ง server
// ทุกที่เรียก db.query(sql, params) แล้วได้ { rows, rowCount, insertId } ได้ทั้งจาก pool และจาก client ของ transaction

import mysql from 'mysql2/promise';

const DATABASE_NAME = /^[a-z_][a-z0-9_]*$/;
const MAX_TRANSACTION_ATTEMPTS = 3;

const ER_DUP_ENTRY = 1062;
const ER_LOCK_DEADLOCK = 1213;
const ER_NO_REFERENCED_ROW_2 = 1452;
// ON UPDATE CASCADE ทำให้แถวในตารางลูกชน UNIQUE (เช่น เปลี่ยนชิ้นไปชิ้นที่มีคนใช้วันเดียวกัน)
const ER_FOREIGN_DUPLICATE_KEY_WITH_CHILD_INFO = 1761;

/**
 * ค่าที่ตั้งให้ทุก connection ใหม่ (research R15)
 * - READ COMMITTED: ทุกคำสั่งเห็นข้อมูลที่ commit ล่าสุด และ InnoDB ล็อกเฉพาะแถวที่ตรงเงื่อนไข ตามที่ data-model.md ออกแบบไว้
 *   (ค่าเริ่มต้นของ MySQL คือ REPEATABLE READ ซึ่งล็อกช่องว่างระหว่างแถวด้วย)
 * - time_zone UTC: คอลัมน์ DATETIME ทุกตัวเก็บเวลา UTC
 * - sql_mode แบบ strict: ข้อมูลผิดชนิดหรือยาวเกินต้อง error ไม่ใช่ถูกตัดทิ้งเงียบๆ
 * - lc_messages: ข้อความ error เป็นภาษาอังกฤษเสมอ เพราะชื่อ key และ constraint อ่านจากข้อความนี้
 */
const SESSION_SETTINGS =
  "SET SESSION transaction_isolation = 'READ-COMMITTED', time_zone = '+00:00', " +
  "sql_mode = 'TRADITIONAL,ONLY_FULL_GROUP_BY', lc_messages = 'en_US'";

/** คำแนะนำภาษาไทยเมื่อเชื่อมต่อฐานข้อมูลไม่ได้ ตามรหัส error ของ mysql2 (ไม่มีค่าลับในข้อความ) */
const CONNECTION_HINTS = {
  ECONNREFUSED: 'เปิด MySQL ใน CAMPP แล้วตรวจ DB_HOST และ DB_PORT ใน server/.env',
  ENOTFOUND: 'ตรวจ DB_HOST ใน server/.env',
  ETIMEDOUT: 'ตรวจว่า MySQL เปิดอยู่ และ DB_HOST กับ DB_PORT ใน server/.env ถูกต้อง',
  ER_ACCESS_DENIED_ERROR: 'user หรือรหัสผ่านฐานข้อมูลไม่ถูกต้อง กรุณาตรวจ DB_USER ใน server/.env และ DB_PASSWORD ใน server/.env.local',
  ER_DBACCESS_DENIED_ERROR: 'user นี้เข้าฐานข้อมูลนี้ไม่ได้ กรุณาตรวจ DB_USER และ DB_NAME ใน server/.env',
  ER_BAD_DB_ERROR: 'ไม่พบฐานข้อมูลนี้ กรุณารัน npm run db:setup ในโฟลเดอร์ server (ขั้น 2 ใน quickstart.md)',
  PUBLIC_KEY_RETRIEVAL_NOT_ALLOWED:
    'MySQL ขอตรวจรหัสผ่านแบบเต็ม ซึ่งระบบทำได้เฉพาะเมื่อ MySQL อยู่บนเครื่องนี้ กรุณาตั้ง DB_HOST ใน server/.env เป็น 127.0.0.1',
};

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1']);

/** MySQL อยู่บนเครื่องเดียวกับ server หรือไม่ (localhost, 127.x.x.x หรือ ::1) */
export function isLoopbackHost(host) {
  return LOOPBACK_HOSTS.has(host) || /^127(?:\.\d{1,3}){3}$/.test(host);
}

export function connectionHint(err) {
  return CONNECTION_HINTS[err?.code] ?? 'ตรวจค่าการเชื่อมต่อใน server/.env และ server/.env.local';
}

/** user@host:port/ฐานข้อมูล สำหรับข้อความแจ้งปัญหา (ไม่มีรหัสผ่าน) */
export function describeDbTarget(config, database = config.DB_NAME) {
  return `${config.DB_USER}@${config.DB_HOST}:${config.DB_PORT}/${database}`;
}

export function assertDatabaseName(name) {
  if (typeof name !== 'string' || !DATABASE_NAME.test(name)) throw new Error('ชื่อฐานข้อมูลไม่ถูกต้อง');
}

/** ค่าการเชื่อมต่อที่ใช้ร่วมกันระหว่าง pool ของแอปและ connection ที่สร้างตาราง (schema.js) */
export function connectionOptions(config) {
  return {
    host: config.DB_HOST,
    port: config.DB_PORT,
    user: config.DB_USER,
    password: config.DB_PASSWORD,
    // ข้อความที่ส่งไปใช้ collation เดียวกับคอลัมน์ (utf8mb4_0900_bin): เทียบตรงตัวทุกตัวอักษร รวมตัวพิมพ์เล็กใหญ่
    charset: 'UTF8MB4_0900_BIN',
    // ค่าชนิด DATE กลับมาเป็นข้อความ YYYY-MM-DD ไม่แปลงเป็น Date ตามเขตเวลาของเครื่อง
    dateStrings: ['DATE'],
    // DATETIME เก็บและอ่านเป็นเวลา UTC
    timezone: 'Z',
    // บัญชีแบบ caching_sha2_password (ค่าเริ่มต้นของ MySQL 8.4) ต้องตรวจรหัสผ่านแบบเต็มในการเชื่อมต่อแรกหลังเปิด MySQL
    // การเชื่อมต่อนี้ไม่มี TLS จึงต้องขอ public key ของ server มาเข้ารหัสรหัสผ่าน อนุญาตเฉพาะ MySQL บนเครื่องนี้
    // เพราะผู้ที่จะสวมรอยเป็น server บน loopback ได้ต้องคุมเครื่องนี้อยู่แล้ว (research R15)
    allowPublicKeyRetrieval: isLoopbackHost(config.DB_HOST),
  };
}

function toResult([result]) {
  if (Array.isArray(result)) return { rows: result, rowCount: result.length };
  return { rows: [], rowCount: result.affectedRows, insertId: result.insertId };
}

/** คำสั่งที่มี parameter เป็น prepared statement ส่วนคำสั่งที่ไม่มี (เช่น START TRANSACTION, SAVEPOINT) ส่งตรง */
async function run(target, sql, params = []) {
  return toResult(params.length > 0 ? await target.execute(sql, params) : await target.query(sql));
}

function wrapConnection(connection) {
  return {
    query: (sql, params) => run(connection, sql, params),
    release: () => connection.release(),
    destroy: () => connection.destroy(),
  };
}

export function createPool(config, { database = config.DB_NAME } = {}) {
  assertDatabaseName(database);
  const pool = mysql.createPool({ ...connectionOptions(config), database, connectionLimit: 10 });
  pool.on('connection', (connection) => {
    // connection ที่ว่างอยู่หลุด (เช่น ปิด MySQL ใน CAMPP ชั่วคราว) ต้องไม่ทำให้ server ล่ม pool จะเปิดใหม่เองในคำขอถัดไป
    connection.on('error', (err) => {
      console.error(`การเชื่อมต่อฐานข้อมูลขัดข้อง (${err.code ?? 'ไม่ทราบรหัส'})`);
    });
    // คำสั่งนี้เข้าคิวของ connection ก่อนคำสั่งแรกของผู้ที่ขอ connection เสมอ
    connection.query(SESSION_SETTINGS, (err) => {
      if (!err) return;
      console.error(`ตั้งค่าการเชื่อมต่อฐานข้อมูลไม่สำเร็จ (${err.code ?? 'ไม่ทราบรหัส'})`);
      connection.destroy();
    });
  });
  return {
    query: (sql, params) => run(pool, sql, params),
    connect: async () => wrapConnection(await pool.getConnection()),
    end: () => pool.end(),
  };
}

/** "?, ?, ?" หนึ่งตัวต่อหนึ่งค่า สำหรับ IN (...) และ VALUES หลายแถว (ต่อเฉพาะเครื่องหมาย ไม่ต่อค่า) */
export function placeholders(values) {
  if (values.length === 0) throw new Error('ต้องมีค่าอย่างน้อยหนึ่งค่า');
  return values.map(() => '?').join(', ');
}

function isDeadlock(err) {
  return err?.errno === ER_LOCK_DEADLOCK;
}

/**
 * รัน fn(client) ใน transaction เดียว: START TRANSACTION → COMMIT หรือ ROLLBACK แล้วคืน client ทุกครั้ง
 * ถ้า InnoDB เลือก transaction นี้เป็นฝั่งที่ต้องยกเลิกเพราะ deadlock ให้รันทั้ง transaction ใหม่ (research R15)
 * fn จึงต้องทำงานเฉพาะในฐานข้อมูล และรันซ้ำได้
 */
export async function withTransaction(pool, fn) {
  for (let attempt = 1; ; attempt += 1) {
    const client = await pool.connect();
    let broken = false;
    try {
      await client.query('START TRANSACTION');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (err) {
      try {
        await client.query('ROLLBACK');
      } catch {
        broken = true;
      }
      if (!isDeadlock(err) || attempt >= MAX_TRANSACTION_ATTEMPTS) throw err;
    } finally {
      if (broken) client.destroy();
      else client.release();
    }
  }
}

/** ชื่อ key ท้ายข้อความ เช่น "... for key 'loans.loans_loan_code_key'" ได้ "loans_loan_code_key" */
function duplicateKeyName(err) {
  const match = /key '([^']+)'$/.exec(err?.sqlMessage ?? '');
  return match ? match[1].slice(match[1].lastIndexOf('.') + 1) : undefined;
}

/** error ค่าซ้ำ (ER_DUP_ENTRY หรือซ้ำจาก ON UPDATE CASCADE) ของ key ที่ระบุ หรือของ key ใดก็ได้ถ้าไม่ระบุ */
export function isUniqueViolation(err, keyName) {
  const duplicate = err?.errno === ER_DUP_ENTRY || err?.errno === ER_FOREIGN_DUPLICATE_KEY_WITH_CHILD_INFO;
  return duplicate && (keyName === undefined || duplicateKeyName(err) === keyName);
}

/** error เพิ่มหรือแก้แถวที่อ้างถึงแถวที่ไม่มี (ER_NO_REFERENCED_ROW_2) ของ constraint ที่ระบุ หรือของ constraint ใดก็ได้ */
export function isForeignKeyViolation(err, constraintName) {
  if (err?.errno !== ER_NO_REFERENCED_ROW_2) return false;
  if (constraintName === undefined) return true;
  return /CONSTRAINT `([^`]+)`/.exec(err.sqlMessage ?? '')?.[1] === constraintName;
}
