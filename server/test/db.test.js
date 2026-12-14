// ฟังก์ชันใน src/db.js ที่ไม่ต้องเชื่อมต่อฐานข้อมูล (research R15)
// ข้อความ error ด้านล่างเป็นรูปแบบจริงของ MySQL 8.4 เมื่อตั้ง lc_messages = 'en_US'

import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  connectionOptions, isForeignKeyViolation, isLoopbackHost, isUniqueViolation, placeholders,
} from '../src/db.js';

const CONFIG = { DB_HOST: '127.0.0.1', DB_PORT: 3307, DB_USER: 'root', DB_NAME: 'borrow_db', DB_PASSWORD: 'x' };

function mysqlError(errno, sqlMessage) {
  return Object.assign(new Error(sqlMessage), { errno, sqlMessage });
}

test('ขอ public key ของ MySQL ได้เฉพาะเมื่อ DB_HOST เป็นเครื่องนี้', () => {
  for (const host of ['127.0.0.1', 'localhost', '::1', '127.0.0.2']) {
    assert.equal(isLoopbackHost(host), true, host);
    assert.equal(connectionOptions({ ...CONFIG, DB_HOST: host }).allowPublicKeyRetrieval, true, host);
  }
  for (const host of ['db.example.com', '10.0.0.5', '127.0.0.1.example.com', '1270.0.0.1']) {
    assert.equal(isLoopbackHost(host), false, host);
    assert.equal(connectionOptions({ ...CONFIG, DB_HOST: host }).allowPublicKeyRetrieval, false, host);
  }
});

test('isUniqueViolation อ่านชื่อ key จากข้อความทั้ง 1062 และ 1761 (ค่าซ้ำจาก ON UPDATE CASCADE)', () => {
  const duplicate = mysqlError(1062, "Duplicate entry '3-2026-12-14' for key 'loan_days.loan_days_one_loan_per_item_per_day'");
  assert.equal(isUniqueViolation(duplicate), true);
  assert.equal(isUniqueViolation(duplicate, 'loan_days_one_loan_per_item_per_day'), true);
  assert.equal(isUniqueViolation(duplicate, 'loans_loan_code_key'), false);

  // ค่าที่ซ้ำมี ' อยู่ด้วยก็ยังอ่านชื่อ key ท้ายข้อความได้
  const quoted = mysqlError(1062, "Duplicate entry 'o'brien@example.com' for key 'student_accounts.student_accounts_email_key'");
  assert.equal(isUniqueViolation(quoted, 'student_accounts_email_key'), true);

  const primary = mysqlError(1062, "Duplicate entry '2026-12-21' for key 'closed_dates.PRIMARY'");
  assert.equal(isUniqueViolation(primary, 'PRIMARY'), true);

  const cascade = mysqlError(1761, "Foreign key constraint for table 'loans', record '63' would lead to a duplicate entry "
    + "in table 'loan_days', key 'loan_days_one_loan_per_item_per_day'");
  assert.equal(isUniqueViolation(cascade, 'loan_days_one_loan_per_item_per_day'), true);

  assert.equal(isUniqueViolation(mysqlError(1452, 'Cannot add or update a child row')), false);
  assert.equal(isUniqueViolation(new Error('อื่นๆ')), false);
  assert.equal(isUniqueViolation(undefined), false);
});

test('isForeignKeyViolation อ่านชื่อ constraint จากข้อความ 1452', () => {
  const err = mysqlError(1452, 'Cannot add or update a child row: a foreign key constraint fails (`borrow_test`.`loans`, '
    + 'CONSTRAINT `loans_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `student_accounts` (`id`) ON DELETE SET NULL)');
  assert.equal(isForeignKeyViolation(err), true);
  assert.equal(isForeignKeyViolation(err, 'loans_account_id_fkey'), true);
  assert.equal(isForeignKeyViolation(err, 'student_sessions_account_id_fkey'), false);
  assert.equal(isForeignKeyViolation(mysqlError(1062, "Duplicate entry 'x' for key 't.k'")), false);
});

test('placeholders สร้างเครื่องหมาย ? หนึ่งตัวต่อหนึ่งค่า และไม่รับรายการว่าง', () => {
  assert.equal(placeholders([7]), '?');
  assert.equal(placeholders([1, 2, 3]), '?, ?, ?');
  assert.throws(() => placeholders([]));
});
