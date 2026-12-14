// อ่านค่า env ของ server (research R6, หลักการ IV)
// ลำดับความสำคัญ: env ของเครื่อง > server/.env.local (ค่าลับ) > server/.env (ค่าที่ไม่ลับ)
// ห้ามมีค่าสำรองของค่าลับ ถ้าขาดตัวใดให้หยุดและบอกเฉพาะชื่อตัวแปร ไม่บอกค่า

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

/** โฟลเดอร์ server/ หาจากตำแหน่งของไฟล์นี้ จึงไม่ขึ้นกับ cwd */
export const DEFAULT_ENV_DIR = join(dirname(fileURLToPath(import.meta.url)), '..');

const KEYS = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_NAME', 'DB_PASSWORD', 'ADMIN_PASSWORD', 'PORT'];
const DEFAULT_PORT = 3001;
const MIN_ADMIN_PASSWORD_LENGTH = 8;

export class EnvError extends Error {
  constructor(message) {
    super(message);
    this.name = 'EnvError';
  }
}

function readEnvFile(path) {
  let text;
  try {
    text = readFileSync(path, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') return {};
    throw err;
  }
  return parseEnv(text);
}

function isMissing(env, key) {
  // DB_PASSWORD เป็นค่าว่างได้ แต่ต้องมีบรรทัดนี้ ส่วนตัวอื่นต้องมีค่า
  if (key === 'DB_PASSWORD') return env.DB_PASSWORD === undefined;
  return env[key] === undefined || env[key].trim() === '';
}

function toPort(value, name) {
  const port = Number(value);
  if (!/^[0-9]+$/.test(String(value).trim()) || port < 1 || port > 65535) {
    throw new EnvError(`${name} ต้องเป็นหมายเลขพอร์ต 1–65535 กรุณาแก้ใน server/.env หรือ server/.env.local`);
  }
  return port;
}

export function loadEnv({ dir = DEFAULT_ENV_DIR, processEnv = process.env } = {}) {
  const fromFiles = { ...readEnvFile(join(dir, '.env')), ...readEnvFile(join(dir, '.env.local')) };
  const env = {};
  for (const key of KEYS) {
    if (processEnv[key] !== undefined) env[key] = processEnv[key];
    else if (Object.hasOwn(fromFiles, key)) env[key] = fromFiles[key];
  }

  const missing = KEYS.filter((key) => key !== 'PORT' && isMissing(env, key));
  if (missing.length > 0) {
    throw new EnvError(
      `ขาดตัวแปร ${missing.join(', ')} กรุณาตั้งค่าใน server/.env (ค่าที่ไม่ลับ) หรือ server/.env.local (ค่าลับ) ` +
        'โดยดูชื่อตัวแปรได้จาก server/.env.example',
    );
  }
  if ([...env.ADMIN_PASSWORD].length < MIN_ADMIN_PASSWORD_LENGTH) {
    throw new EnvError(`ADMIN_PASSWORD ต้องยาวอย่างน้อย ${MIN_ADMIN_PASSWORD_LENGTH} ตัวอักษร กรุณาแก้ใน server/.env.local`);
  }

  return {
    DB_HOST: env.DB_HOST.trim(),
    DB_PORT: toPort(env.DB_PORT, 'DB_PORT'),
    DB_USER: env.DB_USER.trim(),
    DB_NAME: env.DB_NAME.trim(),
    DB_PASSWORD: env.DB_PASSWORD,
    ADMIN_PASSWORD: env.ADMIN_PASSWORD,
    PORT: env.PORT === undefined || env.PORT.trim() === '' ? DEFAULT_PORT : toPort(env.PORT, 'PORT'),
  };
}
