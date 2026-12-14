// แถบบัญชีใต้แถบบนของทุกหน้านักศึกษา (002 contracts/ui-routes.md "แถบบัญชี", FR-010, FR-011)
// - loading: ที่ว่างสูงเท่าแถบ หน้าจึงไม่กระโดด
// - anonymous: ลิงก์เข้าสู่ระบบและสมัครสมาชิกที่ส่งหน้าปัจจุบันเป็น next
// - authenticated: ชื่อของบัญชี (ตัดด้วย "…") ลิงก์ "การยืมของฉัน" และปุ่มออกจากระบบที่ไม่ต้องยืนยัน
// - error: แจ้งว่าตรวจสอบไม่สำเร็จ พร้อมปุ่มลองใหม่
// ทุกอย่างอยู่ในแถวเดียวที่ 360px และพื้นที่กดอย่างน้อย 44×44px

import { useState } from 'react';

import { apiFetch } from '../api.js';
import { authHref, currentHashPath, isAuthPath, safeNext, useStudentSession } from '../sessionContext.js';
import Alert from './Alert.jsx';
import Icon from './Icon.jsx';

const ACTION_CLASS =
  'inline-flex min-h-11 min-w-11 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-semibold text-primary hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary disabled:cursor-not-allowed disabled:opacity-50';

/**
 * next ของลิงก์ในแถบ: หน้าปัจจุบันพร้อม query
 * ถ้าอยู่หน้าเข้าสู่ระบบ สมัคร หรือตั้งรหัสผ่านใหม่ ให้ส่ง next เดิมของหน้านั้นต่อ
 */
function barNext() {
  const current = currentHashPath();
  if (!isAuthPath(current)) return current;
  const index = current.indexOf('?');
  const query = new URLSearchParams(index === -1 ? '' : current.slice(index + 1));
  return safeNext(query.get('next'));
}

/**
 * ลิงก์ไปหน้าเข้าสู่ระบบหรือสมัคร ค่า next คิดใหม่ตอนกด เพราะหน้าจองเปลี่ยน query ด้วย history.replaceState
 * ซึ่งไม่ทำให้แถบนี้ render ใหม่
 */
function AuthLink({ page, children }) {
  const active = currentHashPath().split('?')[0] === page;

  function handleClick(event) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    window.location.hash = authHref(page, barNext());
  }

  return (
    <a
      href={authHref(page, barNext())}
      onClick={handleClick}
      aria-current={active ? 'page' : undefined}
      className={`${ACTION_CLASS} ${active ? 'bg-primary/10' : ''}`}
    >
      {children}
    </a>
  );
}

export default function AccountBar() {
  const { status, account, refresh, clearSession } = useStudentSession();
  const [loggingOut, setLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(null);

  async function logout() {
    if (loggingOut) return;
    setLoggingOut(true);
    setLogoutError(null);
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
      // ล้าง session แล้วไปหน้าจอง หน้าเริ่มใหม่ (epoch เปลี่ยน) ข้อมูลของหน้าก่อนจึงไม่ค้าง
      clearSession();
      window.location.hash = '#/';
    } catch {
      // หน้าเว็บลบ cookie แบบ HttpOnly เองไม่ได้ จึงคงสถานะเดิมแทนการแสดงว่าออกแล้ว
      setLogoutError('ออกจากระบบไม่สำเร็จ กรุณาลองใหม่อีกครั้ง');
    } finally {
      setLoggingOut(false);
    }
  }

  let content;
  if (status === 'authenticated') {
    const onMyLoans = currentHashPath().split('?')[0] === '/my-loans';
    content = (
      <>
        <p className="min-w-0 flex-1 truncate font-semibold" title={account.fullName}>
          {account.fullName}
        </p>
        <a
          href="#/my-loans"
          aria-current={onMyLoans ? 'page' : undefined}
          className={`${ACTION_CLASS} ${onMyLoans ? 'bg-primary/10' : ''}`}
        >
          การยืมของฉัน
        </a>
        <button type="button" onClick={logout} disabled={loggingOut} aria-busy={loggingOut || undefined} className={ACTION_CLASS}>
          <Icon name="logout" className="size-4" />
          ออกจากระบบ
        </button>
      </>
    );
  } else if (status === 'anonymous') {
    content = (
      <>
        <span className="flex-1" />
        <AuthLink page="/login">เข้าสู่ระบบ</AuthLink>
        <AuthLink page="/register">สมัครสมาชิก</AuthLink>
      </>
    );
  } else if (status === 'error') {
    content = (
      <>
        <p className="min-w-0 flex-1 truncate text-sm text-danger">ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ</p>
        <button type="button" onClick={refresh} className={ACTION_CLASS}>
          ลองใหม่
        </button>
      </>
    );
  } else {
    content = <div aria-hidden="true" className="min-h-11 flex-1" />;
  }

  return (
    <div className="border-b border-border bg-surface">
      <div className="mx-auto flex w-full max-w-md flex-col gap-1 px-4 py-1">
        <div className="flex min-h-11 items-center gap-1">{content}</div>
        {logoutError && status === 'authenticated' ? <Alert>{logoutError}</Alert> : null}
      </div>
    </div>
  );
}
