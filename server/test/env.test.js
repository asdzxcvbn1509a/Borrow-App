import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { loadEnv, EnvError, DEFAULT_ENV_DIR } from '../src/env.js';

// ทุก test ใช้ไฟล์ env ในโฟลเดอร์ชั่วคราว และส่ง processEnv เอง จึงไม่อ่านค่าจริงของเครื่อง
const PUBLIC_VALUES = ['127.0.0.1', '3307', 'root', 'borrow_db'];
const DB_SECRET = 'db-secret-value-123';
const ADMIN_SECRET = 'admin-secret-value-456';
const BASE = 'DB_HOST=127.0.0.1\nDB_PORT=3307\nDB_USER=root\nDB_NAME=borrow_db\nPORT=3001\n';
const LOCAL = `DB_PASSWORD=${DB_SECRET}\nADMIN_PASSWORD=${ADMIN_SECRET}\n`;

function withEnvDir(files, fn) {
  const dir = mkdtempSync(join(tmpdir(), 'borrow-env-'));
  try {
    for (const [name, content] of Object.entries(files)) writeFileSync(join(dir, name), content);
    return fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function load(files, processEnv = {}) {
  return withEnvDir(files, (dir) => loadEnv({ dir, processEnv }));
}

function loadError(files, processEnv = {}) {
  try {
    load(files, processEnv);
  } catch (err) {
    assert.ok(err instanceof EnvError, `ควรเป็น EnvError แต่ได้ ${err?.name}`);
    return err;
  }
  assert.fail('ควร throw EnvError');
}

function assertNoValues(message) {
  for (const value of [DB_SECRET, ADMIN_SECRET, ...PUBLIC_VALUES]) {
    assert.ok(!message.includes(value), `ข้อความ error มีค่า "${value}"`);
  }
}

test('อ่าน .env กับ .env.local แล้วคืน config ครบทุกตัว', () => {
  const config = load({ '.env': BASE, '.env.local': LOCAL });
  assert.deepEqual(config, {
    DB_HOST: '127.0.0.1',
    DB_PORT: 3307,
    DB_USER: 'root',
    DB_NAME: 'borrow_db',
    DB_PASSWORD: DB_SECRET,
    ADMIN_PASSWORD: ADMIN_SECRET,
    PORT: 3001,
  });
});

test('ขาด ADMIN_PASSWORD: error บอกชื่อตัวแปรโดยไม่มีค่าใดๆ ในข้อความ (quickstart Q14)', () => {
  const err = loadError({ '.env': BASE, '.env.local': `DB_PASSWORD=${DB_SECRET}\n` });
  assert.match(err.message, /ADMIN_PASSWORD/);
  assert.doesNotMatch(err.message, /DB_PASSWORD/);
  assertNoValues(err.message);
});

test('ADMIN_PASSWORD ว่างหรือสั้นกว่า 8 ตัวอักษร error โดยไม่บอกค่า', () => {
  const empty = loadError({ '.env': BASE, '.env.local': `DB_PASSWORD=${DB_SECRET}\nADMIN_PASSWORD=\n` });
  assert.match(empty.message, /ADMIN_PASSWORD/);
  const short = loadError({ '.env': BASE, '.env.local': `DB_PASSWORD=${DB_SECRET}\nADMIN_PASSWORD=short12\n` });
  assert.match(short.message, /ADMIN_PASSWORD/);
  assert.ok(!short.message.includes('short12'));
  assertNoValues(short.message);
  assert.equal(load({ '.env': BASE, '.env.local': `DB_PASSWORD=x\nADMIN_PASSWORD=12345678\n` }).ADMIN_PASSWORD, '12345678');
});

test('ไม่มีบรรทัด DB_PASSWORD ต้อง error แต่ค่าว่างผ่าน', () => {
  const err = loadError({ '.env': BASE, '.env.local': `ADMIN_PASSWORD=${ADMIN_SECRET}\n` });
  assert.match(err.message, /DB_PASSWORD/);
  assertNoValues(err.message);
  const config = load({ '.env': BASE, '.env.local': `DB_PASSWORD=\nADMIN_PASSWORD=${ADMIN_SECRET}\n` });
  assert.equal(config.DB_PASSWORD, '');
});

test('ขาดหลายตัวบอกครบทุกชื่อในครั้งเดียว', () => {
  const err = loadError({});
  for (const name of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_NAME', 'DB_PASSWORD', 'ADMIN_PASSWORD']) {
    assert.match(err.message, new RegExp(name));
  }
  assert.doesNotMatch(err.message, /\bPORT\b/, 'PORT ไม่บังคับ');
});

test('ลำดับความสำคัญคือ env ของเครื่อง > .env.local > .env', () => {
  const files = { '.env': BASE + 'DB_HOST=from-env\n', '.env.local': LOCAL + 'DB_HOST=from-local\nDB_PORT=6000\n' };
  assert.equal(load(files).DB_HOST, 'from-local');
  assert.equal(load(files).DB_PORT, 6000);
  const fromMachine = load(files, { DB_HOST: 'from-machine', ADMIN_PASSWORD: 'machine-password' });
  assert.equal(fromMachine.DB_HOST, 'from-machine');
  assert.equal(fromMachine.ADMIN_PASSWORD, 'machine-password');
  assert.equal(fromMachine.DB_PORT, 6000);
});

test('ใช้ค่าจาก env ของเครื่องได้แม้ไม่มีไฟล์ และไม่แก้ processEnv', () => {
  const processEnv = {
    DB_HOST: 'db', DB_PORT: '3306', DB_USER: 'u', DB_NAME: 'd', DB_PASSWORD: '', ADMIN_PASSWORD: '12345678', OTHER: 'x',
  };
  const before = { ...processEnv };
  const config = load({}, processEnv);
  assert.equal(config.DB_HOST, 'db');
  assert.equal(config.PORT, 3001, 'PORT มีค่าเริ่มต้น 3001');
  assert.deepEqual(processEnv, before);
  assert.equal('OTHER' in config, false, 'คืนเฉพาะตัวแปรที่รู้จัก');
});

test('DB_PORT และ PORT ต้องเป็นหมายเลขพอร์ต', () => {
  const badDbPort = loadError({ '.env': BASE.replace('DB_PORT=3307', 'DB_PORT=abc'), '.env.local': LOCAL });
  assert.match(badDbPort.message, /DB_PORT/);
  const badPort = loadError({ '.env': BASE.replace('PORT=3001', 'PORT=99999'), '.env.local': LOCAL });
  assert.match(badPort.message, /PORT/);
});

test('โฟลเดอร์เริ่มต้นคือ server/ ที่หาจากตำแหน่งของไฟล์ ไม่ใช่ cwd', () => {
  assert.equal(basename(DEFAULT_ENV_DIR), 'server');
});
