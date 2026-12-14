// session ของเจ้าหน้าที่ เก็บในหน่วยความจำของ server (research R9, Assumptions)
// token สุ่ม 32 ไบต์ อายุ 8 ชั่วโมง ถ้า restart server ต้องเข้าสู่ระบบใหม่

import { randomBytes } from 'node:crypto';

export const SESSION_TTL_MS = 8 * 60 * 60 * 1000;

export function createSessionStore({ ttlMs = SESSION_TTL_MS, now = Date.now } = {}) {
  /** token → เวลาหมดอายุ (ms) */
  const sessions = new Map();

  function toSession(token, expiresAtMs) {
    return { token, expiresAt: new Date(expiresAtMs).toISOString() };
  }

  /** ลบ session ที่หมดอายุแล้ว เพื่อไม่ให้ Map โตไปเรื่อยๆ */
  function prune(time) {
    for (const [token, expiresAtMs] of sessions) {
      if (expiresAtMs <= time) sessions.delete(token);
    }
  }

  return {
    create() {
      const time = now();
      prune(time);
      const token = randomBytes(32).toString('base64url');
      const expiresAtMs = time + ttlMs;
      sessions.set(token, expiresAtMs);
      return toSession(token, expiresAtMs);
    },

    /** session ที่ยังไม่หมดอายุ หรือ null */
    get(token) {
      if (typeof token !== 'string' || token === '') return null;
      const expiresAtMs = sessions.get(token);
      if (expiresAtMs === undefined) return null;
      if (expiresAtMs <= now()) {
        sessions.delete(token);
        return null;
      }
      return toSession(token, expiresAtMs);
    },

    destroy(token) {
      if (typeof token === 'string') sessions.delete(token);
    },
  };
}
