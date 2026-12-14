// hash router และ layout ของทุกหน้า (contracts/ui-routes.md, research R13, FR-032)
// หน้านักศึกษากว้างสุด max-w-md (28rem) หน้าเจ้าหน้าที่ max-w-4xl (56rem) และใช้งานได้ที่ 360px
// 002: router อ่าน query ด้วย (หน้าได้ query เพิ่มจาก params) และทั้งแอปอยู่ใน StudentSessionProvider
// หน้านักศึกษามีแถบบัญชีใต้แถบบน และหน้าที่ตั้งรหัสผ่านโหลดด้วย React.lazy
// (specs/002-student-accounts/contracts/ui-routes.md "router", "route ใหม่", "หน้าที่ตั้งรหัสผ่าน", research R5, R9)

import { Component, lazy, Suspense, useEffect, useState } from 'react';
import AccountBar from './components/AccountBar.jsx';
import Alert from './components/Alert.jsx';
import Button from './components/Button.jsx';
import Card from './components/Card.jsx';
import Icon from './components/Icon.jsx';
import Toast from './components/Toast.jsx';
import AdminAccountsPage from './pages/AdminAccountsPage.jsx';
import AdminClosedDatesPage from './pages/AdminClosedDatesPage.jsx';
import AdminDayPage from './pages/AdminDayPage.jsx';
import BookingPage from './pages/BookingPage.jsx';
import CheckPage from './pages/CheckPage.jsx';
import LoginPage from './pages/LoginPage.jsx';
import MyLoansPage from './pages/MyLoansPage.jsx';
import { StudentSessionProvider } from './session.jsx';
import { useStudentSession } from './sessionContext.js';

// หน้าที่ใช้รายการรหัสผ่านที่ใช้บ่อย แยกเป็น chunk ของตัวเอง bundle ของหน้าจองจึงไม่มีรายการนี้ (research R5)
const RegisterPage = lazy(() => import('./pages/RegisterPage.jsx'));
const ChangePasswordPage = lazy(() => import('./pages/ChangePasswordPage.jsx'));
const ResetPasswordPage = lazy(() => import('./pages/ResetPasswordPage.jsx'));

/** ตาราง route ของทุกหน้า: area กำหนดความกว้างของ layout และแถบบัญชีแสดงเฉพาะ area student */
const ROUTES = [
  { pattern: /^\/$/, area: 'student', page: BookingPage },
  { pattern: /^\/check(?:\/([^/]+))?$/, area: 'student', page: CheckPage },
  { pattern: /^\/login$/, area: 'student', page: LoginPage },
  { pattern: /^\/register$/, area: 'student', page: RegisterPage },
  { pattern: /^\/reset-password$/, area: 'student', page: ResetPasswordPage },
  { pattern: /^\/my-loans$/, area: 'student', page: MyLoansPage },
  { pattern: /^\/password$/, area: 'student', page: ChangePasswordPage },
  { pattern: /^\/admin$/, area: 'admin', page: AdminDayPage },
  { pattern: /^\/admin\/closed-dates$/, area: 'admin', page: AdminClosedDatesPage },
  { pattern: /^\/admin\/accounts$/, area: 'admin', page: AdminAccountsPage },
];

const NAV = [
  { href: '#/', label: 'จองอุปกรณ์', isActive: (path) => path === '/' },
  { href: '#/check', label: 'ตรวจสอบการยืม', isActive: (path) => path.startsWith('/check') },
  { href: '#/admin', label: 'เจ้าหน้าที่', isActive: (path) => path.startsWith('/admin') },
];

/**
 * { path, query } จาก location.hash: แยกส่วนหลัง ? ออกก่อน แล้ว decode เฉพาะ path
 * ส่วน query อ่านด้วย URLSearchParams ค่า next ที่ encode ไว้จึงไม่ถูก decode ซ้ำ
 */
function readHash() {
  const raw = window.location.hash.replace(/^#/, '');
  const index = raw.indexOf('?');
  const rawPath = index === -1 ? raw : raw.slice(0, index);
  const query = new URLSearchParams(index === -1 ? '' : raw.slice(index + 1));
  let path;
  try {
    path = decodeURIComponent(rawPath);
  } catch {
    path = rawPath;
  }
  return { path: path === '' ? '/' : path, query };
}

/** path และ query ปัจจุบันจาก location.hash ที่อัปเดตเมื่อเกิด hashchange */
function useHashRoute() {
  const [route, setRoute] = useState(readHash);
  useEffect(() => {
    const onChange = () => setRoute(readHash());
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

function matchRoute(path) {
  for (const route of ROUTES) {
    const match = path.match(route.pattern);
    if (match) return { route, params: match.slice(1) };
  }
  return null;
}

function PageLoading() {
  return (
    <Card>
      <p role="status" className="text-muted">
        กำลังโหลดหน้า…
      </p>
    </Card>
  );
}

/**
 * แสดง "โหลดหน้าไม่สำเร็จ" เมื่อหน้า (เช่น chunk ของ React.lazy) โหลดหรือแสดงไม่ได้
 * ปุ่มลองใหม่โหลดหน้าเว็บใหม่ เพราะ React.lazy จำผลที่ล้มเหลวไว้ ส่วนผู้เรียกใช้ path เป็น key จึงเริ่มใหม่เมื่อเปลี่ยนหน้า
 */
class PageErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { failed: false };
  }

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <Card className="flex flex-col gap-3">
        <Alert>โหลดหน้าไม่สำเร็จ</Alert>
        <Button variant="secondary" onClick={() => window.location.reload()}>
          ลองใหม่
        </Button>
      </Card>
    );
  }
}

function Notice({ title, children }) {
  return (
    <Card className="flex flex-col items-start gap-3">
      <h1 className="text-xl font-bold">{title}</h1>
      <p className="text-muted">{children}</p>
      <a href="#/" className="inline-flex min-h-11 items-center font-semibold text-primary underline underline-offset-4">
        กลับไปหน้าจองอุปกรณ์
      </a>
    </Card>
  );
}

export default function App() {
  return (
    <StudentSessionProvider>
      <Layout />
    </StudentSessionProvider>
  );
}

function Layout() {
  const { path, query } = useHashRoute();
  const { epoch, notice, dismissNotice } = useStudentSession();
  const matched = matchRoute(path);
  const area = matched?.route.area ?? (path.startsWith('/admin') ? 'admin' : 'student');

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [path]);

  let content;
  if (!matched) content = <Notice title="ไม่พบหน้านี้">ที่อยู่ที่เปิดไม่มีในระบบ</Notice>;
  else {
    const Page = matched.route.page;
    // key ตาม path และ query: เปลี่ยนรหัสใน #/check/:code หรือกดลิงก์ #/ ขณะอยู่หน้าจองที่มี query
    // แล้วหน้าเริ่มใหม่พร้อมค่าจาก URL (หน้าจองเขียน query เองด้วย history.replaceState ซึ่งไม่เกิด hashchange)
    // และตาม epoch: หลังออกจากระบบทุกหน้าเริ่มใหม่ ข้อมูลของบัญชีเดิมจึงไม่ค้าง (FR-010)
    content = (
      <PageErrorBoundary key={path}>
        <Suspense fallback={<PageLoading />}>
          <Page key={`${epoch}:${path}?${query}`} params={matched.params} query={query} />
        </Suspense>
      </PageErrorBoundary>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="border-b border-border bg-surface">
        <div className="mx-auto flex w-full max-w-4xl flex-col gap-1 px-4 py-2 sm:flex-row sm:items-center sm:justify-between">
          <a href="#/" className="flex min-h-11 items-center gap-2 text-lg font-bold text-primary">
            <Icon name="flask" className="size-6" />
            ยืมอุปกรณ์ห้องปฏิบัติการ
          </a>
          <nav aria-label="เมนูหลัก">
            <ul className="flex flex-wrap gap-1">
              {NAV.map((item) => {
                const active = item.isActive(path);
                return (
                  <li key={item.href}>
                    <a
                      href={item.href}
                      aria-current={active ? 'page' : undefined}
                      className={`flex min-h-11 items-center rounded-xl px-3 text-sm font-semibold ${active ? 'bg-primary/10 text-primary' : 'text-muted hover:text-foreground'}`}
                    >
                      {item.label}
                    </a>
                  </li>
                );
              })}
            </ul>
          </nav>
        </div>
      </header>
      {area === 'student' ? <AccountBar /> : null}
      <main className={`mx-auto w-full flex-1 px-4 py-6 ${area === 'admin' ? 'max-w-4xl' : 'max-w-md'}`}>
        {content}
        {notice ? (
          <>
            {/* เว้นระยะด้วย div แยก เพราะ Toast เป็น sticky ที่ต้องอยู่ใน main โดยตรงจึงติดขอบล่างได้ */}
            <div aria-hidden="true" className="h-4" />
            <Toast onClose={dismissNotice}>{notice}</Toast>
          </>
        ) : null}
      </main>
    </div>
  );
}
