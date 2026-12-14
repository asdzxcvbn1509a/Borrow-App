// จุดเริ่มของ server: loadEnv → createPool → SELECT 1 → sweepNoShows(today) → createApp → listen(PORT)
// ข้อความแจ้งปัญหาเป็นภาษาไทย และไม่พิมพ์ค่าลับใดๆ (หลักการ IV)

import { loadEnv, EnvError } from './env.js';
import { connectionHint, createPool, describeDbTarget } from './db.js';
import { clock } from './clock.js';
import { sweepNoShows } from './middleware/sweep.js';
import { createApp } from './app.js';

async function main() {
  let config;
  try {
    config = loadEnv();
  } catch (err) {
    if (err instanceof EnvError) {
      console.error(`เริ่ม server ไม่ได้: ${err.message}`);
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  const pool = createPool(config);
  try {
    await pool.query('SELECT 1');
  } catch (err) {
    const code = err.code ?? 'ไม่ทราบรหัส';
    console.error(`เชื่อมต่อฐานข้อมูล ${describeDbTarget(config)} ไม่ได้ (${code}): ${connectionHint(err)}`);
    await pool.end().catch(() => {});
    process.exitCode = 1;
    return;
  }

  try {
    await sweepNoShows(pool, clock.today());
  } catch (err) {
    if (err.code === 'ER_NO_SUCH_TABLE') {
      console.error('ยังไม่มีตารางในฐานข้อมูล กรุณารัน npm run db:setup ในโฟลเดอร์ server ก่อน (ขั้น 2 ใน quickstart.md)');
      await pool.end().catch(() => {});
      process.exitCode = 1;
      return;
    }
    throw err;
  }

  const app = createApp({ pool, clock, config });
  const server = app.listen(config.PORT, () => {
    console.log(`server พร้อมใช้งานที่ http://localhost:${config.PORT}`);
  });
  server.on('error', async (err) => {
    if (err.code === 'EADDRINUSE') {
      console.error(`พอร์ต ${config.PORT} ถูกใช้อยู่ กรุณาปิดโปรแกรมที่ใช้พอร์ตนี้ หรือเปลี่ยน PORT ใน server/.env`);
    } else {
      console.error(err.stack ?? String(err));
    }
    await pool.end().catch(() => {});
    process.exitCode = 1;
  });

  const shutdown = () => {
    server.close(() => pool.end().catch(() => {}));
    server.closeAllConnections();
  };
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error(err?.stack ?? String(err));
  process.exitCode = 1;
});
