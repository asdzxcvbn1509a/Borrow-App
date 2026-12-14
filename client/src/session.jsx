// session ของนักศึกษาฝั่งหน้าเว็บ (contracts/ui-routes.md "session ของนักศึกษา", research R9, FR-009, FR-010, FR-014)
// - StudentSessionProvider เรียก GET /api/auth/session ครั้งเดียวตอนเปิดเว็บ และเก็บสถานะใน memory เท่านั้น
// - เมื่อ apiFetch ประกาศ student-login-required ให้ล้างข้อมูลบัญชีแล้วพาไปหน้าเข้าสู่ระบบพร้อม reason=expired
// - RequireStudent เป็นด่านของหน้าที่ต้องเข้าสู่ระบบ
// context, useStudentSession และ safeNext อยู่ใน sessionContext.js (กฎ lint react-refresh/only-export-components)

import { useCallback, useEffect, useMemo, useState } from 'react';

import { apiFetch, LOGIN_REQUIRED_EVENT } from './api.js';
import Alert from './components/Alert.jsx';
import Button from './components/Button.jsx';
import Card from './components/Card.jsx';
import { currentHashPath, isAuthPath, StudentSessionContext, useStudentSession } from './sessionContext.js';

const LOADING = { status: 'loading', account: null, expiresAt: null, error: null };
const ANONYMOUS = { status: 'anonymous', account: null, expiresAt: null, error: null };

/** สถานะจากคำตอบรูป "ข้อมูล session" ของ contracts/rest-api.md */
function fromResponse(data) {
  if (data?.authenticated && data.account) {
    return { status: 'authenticated', account: data.account, expiresAt: data.expiresAt ?? null, error: null };
  }
  return ANONYMOUS;
}

/** ไปหน้าเข้าสู่ระบบแบบแทนที่ประวัติ (กดย้อนกลับแล้วไม่วนกลับมาหน้าที่ต้องเข้าสู่ระบบ) เว้นแต่อยู่หน้านั้นแล้ว */
function replaceWithLogin(next, { expired = false } = {}) {
  if (isAuthPath(currentHashPath())) return;
  const params = [`next=${encodeURIComponent(next)}`, expired ? 'reason=expired' : ''].filter(Boolean).join('&');
  window.location.replace(`#/login?${params}`);
}

export function StudentSessionProvider({ children }) {
  const [state, setState] = useState(LOADING);
  const [checkNonce, setCheckNonce] = useState(0);
  const [epoch, setEpoch] = useState(0);
  // notice.pending: ยังไม่ได้เปลี่ยนหน้าหลัง notify() ส่วนการเปลี่ยนหน้าครั้งถัดไปล้าง notice
  const [notice, setNotice] = useState(null);

  useEffect(() => {
    let cancelled = false;
    apiFetch('/api/auth/session').then(
      (data) => {
        if (!cancelled) setState(fromResponse(data));
      },
      (error) => {
        if (!cancelled) setState({ ...LOADING, status: 'error', error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [checkNonce]);

  useEffect(() => {
    // session หมดอายุหรือถูกยกเลิกระหว่างใช้งาน (FR-009)
    const onLoginRequired = () => {
      setState(ANONYMOUS);
      replaceWithLogin(currentHashPath(), { expired: true });
    };
    const onHashChange = () => {
      setNotice((current) => (current?.pending ? { ...current, pending: false } : null));
    };
    window.addEventListener(LOGIN_REQUIRED_EVENT, onLoginRequired);
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener(LOGIN_REQUIRED_EVENT, onLoginRequired);
      window.removeEventListener('hashchange', onHashChange);
    };
  }, []);

  const refresh = useCallback(() => {
    setState(LOADING);
    setCheckNonce((n) => n + 1);
  }, []);
  const setSession = useCallback((response) => setState(fromResponse(response)), []);
  const clearSession = useCallback(() => {
    setState(ANONYMOUS);
    setEpoch((n) => n + 1);
  }, []);
  const notify = useCallback((text) => setNotice({ text, pending: true }), []);
  const dismissNotice = useCallback(() => setNotice(null), []);

  const value = useMemo(
    () => ({
      ...state,
      epoch,
      notice: notice?.text ?? null,
      refresh,
      setSession,
      clearSession,
      notify,
      dismissNotice,
    }),
    [state, epoch, notice, refresh, setSession, clearSession, notify, dismissNotice],
  );

  return <StudentSessionContext.Provider value={value}>{children}</StudentSessionContext.Provider>;
}

/**
 * ด่านของหน้าที่ต้องเข้าสู่ระบบนักศึกษา (contracts/ui-routes.md "หน้าที่ต้องเข้าสู่ระบบนักศึกษา")
 * loading แสดงสถานะกำลังโหลด, anonymous พาไปหน้าเข้าสู่ระบบโดยไม่แสดงข้อมูลใด,
 * error แสดง Alert พร้อมปุ่มลองใหม่ (ไม่พาไปหน้าเข้าสู่ระบบ) และ authenticated แสดง children
 */
export function RequireStudent({ children }) {
  const { status, refresh } = useStudentSession();

  useEffect(() => {
    if (status === 'anonymous') replaceWithLogin(currentHashPath());
  }, [status]);

  if (status === 'authenticated') return children;

  if (status === 'error') {
    return (
      <Card className="flex flex-col gap-3">
        <Alert>ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ</Alert>
        <Button variant="secondary" onClick={refresh}>
          ลองใหม่
        </Button>
      </Card>
    );
  }

  return (
    <Card>
      <p role="status" className="text-muted">
        {status === 'loading' ? 'กำลังตรวจสอบการเข้าสู่ระบบ…' : 'กำลังไปหน้าเข้าสู่ระบบ…'}
      </p>
    </Card>
  );
}
