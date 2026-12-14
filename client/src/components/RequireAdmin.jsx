// ด่านของหน้าเจ้าหน้าที่ทุกหน้า (contracts/ui-routes.md `#/admin`, FR-020)
// ตรวจ GET /api/admin/session ก่อน ถ้าได้ 401 แสดงฟอร์มรหัสผ่าน
// หน้าข้างในเรียก onUnauthorized เมื่อได้ 401 ระหว่างใช้งาน (session หมดอายุ) เพื่อกลับไปที่ฟอร์มรหัสผ่าน

import { useCallback, useEffect, useState } from 'react';

import { apiFetch, errorMessage } from '../api.js';
import AdminLoginPage from '../pages/AdminLoginPage.jsx';
import Alert from './Alert.jsx';
import Button from './Button.jsx';
import Card from './Card.jsx';

const EXPIRED_NOTICE = 'หมดเวลาการใช้งานหรือออกจากระบบแล้ว กรุณาเข้าสู่ระบบใหม่';

export default function RequireAdmin({ children }) {
  const [checkNonce, setCheckNonce] = useState(0);
  const [session, setSession] = useState({ nonce: -1 });
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/admin/session').then(
      (data) => {
        if (!cancelled) setSession({ nonce: checkNonce, data });
      },
      (error) => {
        if (!cancelled) setSession({ nonce: checkNonce, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [checkNonce]);

  const recheck = useCallback(() => setCheckNonce((n) => n + 1), []);
  /** ได้ 401 ระหว่างใช้งาน: ตรวจ session ใหม่แล้วบอกว่าต้องเข้าสู่ระบบอีกครั้ง */
  const onUnauthorized = useCallback(() => {
    setExpired(true);
    setCheckNonce((n) => n + 1);
  }, []);
  /** เข้าสู่ระบบหรือออกจากระบบสำเร็จ: ตรวจ session ใหม่ */
  const restart = useCallback(() => {
    setExpired(false);
    setCheckNonce((n) => n + 1);
  }, []);

  if (session.nonce !== checkNonce) {
    return (
      <Card>
        <p role="status" className="text-muted">
          กำลังตรวจสอบการเข้าสู่ระบบ…
        </p>
      </Card>
    );
  }

  if (session.error?.status === 401) {
    return <AdminLoginPage notice={expired ? EXPIRED_NOTICE : null} onLoggedIn={restart} />;
  }

  if (session.error) {
    return (
      <Card className="flex flex-col gap-3">
        <Alert>{errorMessage(session.error)}</Alert>
        <Button variant="secondary" onClick={recheck}>
          ลองใหม่
        </Button>
      </Card>
    );
  }

  return children({ onUnauthorized, onLoggedOut: restart });
}
