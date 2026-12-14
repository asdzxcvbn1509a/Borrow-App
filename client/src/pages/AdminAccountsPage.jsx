// `#/admin/accounts` บัญชีนักศึกษา (002 contracts/ui-routes.md `#/admin/accounts`, US4, FR-025, FR-026, FR-028)
// - ค้นด้วยรหัสนักศึกษาหรืออีเมลแบบตรงตัว (ตรวจด้วย validateAccountQuery) แล้วแสดงบัญชีและการยืมที่ยังไม่จบ
//   API ไม่ส่งรหัสผ่านในรูปใดๆ มาให้หน้านี้
// - ออกรหัสตั้งรหัสผ่านใหม่ผ่าน ConfirmDialog รหัสอยู่ใน state ของหน้าเท่านั้น
//   และหายเมื่อค้นใหม่ ลบบัญชี หรือออกจากหน้า (ไม่มี endpoint ใดอ่านรหัสซ้ำได้)
// - ลบบัญชี: ดึงบัญชีใหม่ก่อน ถ้ามีการยืม "รับแล้ว" แจ้งให้รับคืนก่อนโดยไม่เปิด dialog
//   ไม่งั้น ConfirmDialog แสดงการจองที่จะถูกยกเลิกและผลของการลบ แล้วแสดงการจองที่ถูกยกเลิกจริงจากคำตอบของ API
// - 404 หรือ 409 แสดงข้อความจาก API แล้วดึงบัญชีใหม่ ได้ 401 กลับไปที่ฟอร์มรหัสผ่านของเจ้าหน้าที่

import { useState } from 'react';

import { ERROR_MESSAGES } from '../../../shared/messages.js';
import { validateAccountQuery } from '../../../shared/validation.js';
import { ApiError, apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import Field from '../components/Field.jsx';
import Icon from '../components/Icon.jsx';
import RequireAdmin from '../components/RequireAdmin.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import Summary from '../components/Summary.jsx';
import Toast from '../components/Toast.jsx';
import { formatThaiDate, formatThaiDateTime, formatThaiTime } from '../format.js';

const QUERY_ID = 'account-query';

/** error ที่ลองใหม่แล้วอาจสำเร็จ: เครือข่ายหลุดหรือ server ผิดพลาด */
function isRetryable(err) {
  return !(err instanceof ApiError) || err.status === 0 || err.status >= 500;
}

function LoanList({ loans }) {
  return (
    <ul className="flex flex-col gap-2">
      {loans.map((loan) => (
        <li key={loan.loanCode} className="flex flex-col gap-1 rounded-xl border border-border p-3 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono font-bold tracking-wider text-primary">{loan.loanCode}</span>
            <StatusBadge status={loan.status} cancelReason={loan.cancelReason} overdue={loan.isOverdue} />
          </div>
          <span className="font-semibold">
            {loan.type.name} · {loan.assetCode}
          </span>
          <span className="text-muted">
            {formatThaiDate(loan.pickupDate)} ถึง {formatThaiDate(loan.returnDate)}
          </span>
        </li>
      ))}
    </ul>
  );
}

function IssuedCode({ issued }) {
  return (
    <div role="status" className="flex flex-col gap-1 rounded-xl border-2 border-primary p-4">
      <p className="text-sm text-muted">รหัสตั้งรหัสผ่านใหม่</p>
      <p className="font-mono text-3xl font-bold tracking-widest text-primary select-all">{issued.code}</p>
      <p className="font-semibold">ใช้ได้ถึง {formatThaiTime(issued.expiresAt)} น.</p>
      <p className="text-muted">รหัสนี้แสดงครั้งเดียว แจ้งนักศึกษาให้ไปตั้งรหัสผ่านใหม่ที่หน้าเข้าสู่ระบบ → ลืมรหัสผ่าน</p>
    </div>
  );
}

function AccountDetails({ data, issued, disabled, checking, onReset, onDelete }) {
  const { account, activeLoans } = data;
  return (
    <Card aria-labelledby="account-name" className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <h2 id="account-name" className="text-lg font-bold wrap-break-word">
          {account.fullName}
        </h2>
        <Summary
          items={[
            ['รหัสนักศึกษา', account.studentId],
            ['อีเมล', account.email],
            ['สมัครเมื่อ', formatThaiDateTime(account.createdAt)],
          ]}
        />
      </div>
      <div className="flex flex-col gap-2">
        <h3 className="font-bold">การยืมที่ยังไม่จบ</h3>
        {activeLoans.length === 0 ? (
          <p className="text-muted">ไม่มีการยืมที่ยังไม่จบ</p>
        ) : (
          <LoanList loans={activeLoans} />
        )}
      </div>
      {issued ? <IssuedCode issued={issued} /> : null}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button variant="secondary" disabled={disabled} onClick={onReset}>
          ออกรหัสตั้งรหัสผ่านใหม่
        </Button>
        <Button variant="danger" busy={checking} disabled={disabled} onClick={onDelete}>
          <Icon name="trash" />
          {checking ? 'กำลังตรวจการยืม…' : 'ลบบัญชี'}
        </Button>
      </div>
    </Card>
  );
}

function DeletedResult({ deleted, onClose }) {
  const { account, cancelledLoans } = deleted;
  return (
    <Card aria-labelledby="account-deleted" className="flex flex-col gap-3">
      <h2 id="account-deleted" className="text-lg font-bold">
        ลบบัญชีแล้ว
      </h2>
      <p className="wrap-break-word">
        {account.fullName} · รหัสนักศึกษา {account.studentId}
      </p>
      {cancelledLoans.length === 0 ? (
        <p className="text-muted">ไม่มีการจองที่ถูกยกเลิก</p>
      ) : (
        <>
          <p>การจองที่ถูกยกเลิกด้วยเหตุผล &quot;เจ้าหน้าที่ยกเลิก&quot;</p>
          <LoanList loans={cancelledLoans} />
        </>
      )}
      <p className="text-muted">ระบบไม่ส่งอีเมล กรุณาแจ้งเจ้าของบัญชีเอง</p>
      <Button variant="secondary" onClick={onClose}>
        ปิด
      </Button>
    </Card>
  );
}

function DeleteConfirmation({ account, bookings }) {
  return (
    <>
      <p className="wrap-break-word">
        ลบบัญชีของ <span className="font-bold">{account.fullName}</span> (รหัสนักศึกษา {account.studentId}) ใช่ไหม
      </p>
      {bookings.length === 0 ? (
        <p className="text-muted">บัญชีนี้ไม่มีการจองที่ต้องยกเลิก</p>
      ) : (
        <>
          <p className="font-semibold text-danger">
            การจอง {bookings.length} รายการจะถูกยกเลิกด้วยเหตุผล &quot;เจ้าหน้าที่ยกเลิก&quot;
          </p>
          <LoanList loans={bookings} />
        </>
      )}
      <ul className="flex list-disc flex-col gap-1 pl-5 text-sm">
        <li>การเข้าสู่ระบบทุกเครื่องของบัญชีนี้จะสิ้นสุด</li>
        <li>รหัสนักศึกษาและอีเมลนี้สมัครใหม่ได้ทันที</li>
        <li>ระบบไม่ส่งอีเมล เจ้าหน้าที่ต้องแจ้งเจ้าของบัญชีเอง</li>
      </ul>
    </>
  );
}

function AccountsView({ onUnauthorized }) {
  const [input, setInput] = useState('');
  const [touched, setTouched] = useState(false);
  const [serverQueryError, setServerQueryError] = useState(null);
  const [lastQuery, setLastQuery] = useState(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(null);
  const [found, setFound] = useState(null);
  const [issued, setIssued] = useState(null);
  const [deleted, setDeleted] = useState(null);
  const [pending, setPending] = useState(null);
  const [checking, setChecking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);

  const checked = validateAccountQuery(input);
  const queryError = (touched ? checked.fields.q : undefined) ?? serverQueryError ?? undefined;
  // ทำทีละอย่าง คำตอบที่มาช้าจึงไม่ทับผลของการค้นที่ใหม่กว่า
  const working = searching || checking || busy;

  async function runSearch(q) {
    setSearching(true);
    setLastQuery(q);
    // ค้นใหม่: ผลเดิม รหัสที่ออกไว้ และผลการลบหายไปทั้งหมด
    setFound(null);
    setIssued(null);
    setDeleted(null);
    setSearchError(null);
    setServerQueryError(null);
    setFeedback(null);
    try {
      setFound(await apiFetch(`/api/admin/accounts?q=${encodeURIComponent(q)}`));
    } catch (err) {
      if (err.status === 401) {
        onUnauthorized();
        return;
      }
      if (err instanceof ApiError && err.fields.q) setServerQueryError(err.fields.q);
      else setSearchError(err);
    }
    setSearching(false);
  }

  function submitSearch(event) {
    event.preventDefault();
    if (working) return;
    setTouched(true);
    if (!checked.ok) {
      document.getElementById(QUERY_ID)?.focus();
      return;
    }
    const { studentId, email } = checked.value;
    runSearch(studentId ?? email);
  }

  /** ดึงบัญชีที่แสดงอยู่ใหม่ คืนข้อมูลล่าสุด หรือ null เมื่อดึงไม่ได้ (404 คือบัญชีถูกลบไปแล้ว จึงล้างผลการค้น) */
  async function refreshAccount(id) {
    try {
      const latest = await apiFetch(`/api/admin/accounts/${id}`);
      setFound(latest);
      return latest;
    } catch (err) {
      if (err.status === 401) {
        onUnauthorized();
        return null;
      }
      if (err.status === 404) {
        setFound(null);
        setIssued(null);
      }
      setFeedback({ tone: 'error', message: errorMessage(err) });
      return null;
    }
  }

  function startReset() {
    if (working) return;
    setFeedback(null);
    setPending({ kind: 'reset', account: found.account });
  }

  async function startDelete() {
    if (working) return;
    setFeedback(null);
    setChecking(true);
    const latest = await refreshAccount(found.account.id);
    setChecking(false);
    if (!latest) return;
    // ของที่รับไปแล้วต้องรับคืนก่อน (US4 ข้อ 6) ข้อความเดียวกับ 409 ACCOUNT_HAS_PICKED_UP_LOAN ของ API
    if (latest.activeLoans.some((loan) => loan.status === 'picked_up')) {
      setFeedback({ tone: 'error', message: ERROR_MESSAGES.ACCOUNT_HAS_PICKED_UP_LOAN });
      return;
    }
    setPending({
      kind: 'delete',
      account: latest.account,
      bookings: latest.activeLoans.filter((loan) => loan.status === 'booked'),
    });
  }

  async function confirmPending() {
    const { kind, account } = pending;
    setBusy(true);
    try {
      if (kind === 'reset') {
        setIssued(await apiFetch(`/api/admin/accounts/${account.id}/reset-code`, { method: 'POST' }));
      } else {
        const outcome = await apiFetch(`/api/admin/accounts/${account.id}`, { method: 'DELETE' });
        setFound(null);
        setIssued(null);
        setInput('');
        setTouched(false);
        setDeleted({ account, cancelledLoans: outcome.cancelledLoans });
        setFeedback({ tone: 'success', message: `ลบบัญชีของ ${account.fullName} แล้ว` });
      }
    } catch (err) {
      if (err.status === 401) {
        onUnauthorized();
        return;
      }
      setFeedback({ tone: 'error', message: errorMessage(err) });
      // 404 บัญชีถูกลบไปแล้ว หรือ 409 มีการรับอุปกรณ์ระหว่างนั้น: ดึงบัญชีใหม่ให้เห็นสถานะล่าสุด
      if (err.status === 404 || err.status === 409) await refreshAccount(account.id);
    }
    setBusy(false);
    setPending(null);
  }

  let result = null;
  if (searching) {
    result = (
      <Card>
        <p role="status" className="text-muted">
          กำลังค้นหา…
        </p>
      </Card>
    );
  } else if (searchError) {
    result = (
      <Card className="flex flex-col gap-3">
        <Alert>{errorMessage(searchError)}</Alert>
        {isRetryable(searchError) && lastQuery ? (
          <Button variant="secondary" onClick={() => runSearch(lastQuery)}>
            ลองใหม่
          </Button>
        ) : null}
      </Card>
    );
  } else if (found) {
    result = (
      <AccountDetails
        data={found}
        issued={issued}
        disabled={working}
        checking={checking}
        onReset={startReset}
        onDelete={startDelete}
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-col gap-1">
          <nav aria-label="หน้าของเจ้าหน้าที่" className="flex flex-wrap items-center gap-x-1">
            <a
              href="#/admin"
              className="inline-flex min-h-11 items-center gap-1 rounded-xl pr-3 font-semibold text-primary hover:bg-primary/10"
            >
              <Icon name="back" />
              รายการยืมและคืน
            </a>
            <a
              href="#/admin/closed-dates"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold text-primary hover:bg-primary/10"
            >
              <Icon name="calendar" />
              วันปิดทำการ
            </a>
          </nav>
          <h1 className="text-xl font-bold">บัญชีนักศึกษา</h1>
          <p className="text-muted">ค้นด้วยรหัสนักศึกษาหรืออีเมล เพื่อดูการยืม ออกรหัสตั้งรหัสผ่านใหม่ หรือลบบัญชี</p>
        </div>
        <form noValidate onSubmit={submitSearch} className="flex flex-col gap-3">
          <Field
            id={QUERY_ID}
            label="รหัสนักศึกษาหรืออีเมล"
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            enterKeyHint="search"
            value={input}
            error={queryError}
            onChange={(event) => {
              setInput(event.target.value);
              setServerQueryError(null);
            }}
            onBlur={() => setTouched(true)}
          />
          <Button type="submit" busy={searching} disabled={working}>
            <Icon name="search" />
            ค้นหา
          </Button>
        </form>
      </Card>

      {deleted ? <DeletedResult deleted={deleted} onClose={() => setDeleted(null)} /> : null}
      {result}

      {feedback ? (
        <Toast tone={feedback.tone} onClose={() => setFeedback(null)}>
          {feedback.message}
        </Toast>
      ) : null}

      <ConfirmDialog
        open={pending !== null}
        title={pending?.kind === 'delete' ? 'ยืนยันการลบบัญชี' : 'ยืนยันการออกรหัสตั้งรหัสผ่านใหม่'}
        confirmLabel={pending?.kind === 'delete' ? 'ยืนยันลบบัญชี' : 'ออกรหัส'}
        confirmVariant={pending?.kind === 'delete' ? 'danger' : 'primary'}
        cancelLabel="ปิด"
        busy={busy}
        onConfirm={confirmPending}
        onCancel={() => setPending(null)}
      >
        {pending?.kind === 'reset' ? (
          <>
            <p className="wrap-break-word">
              ออกรหัสตั้งรหัสผ่านใหม่ให้ <span className="font-bold">{pending.account.fullName}</span> (รหัสนักศึกษา{' '}
              {pending.account.studentId})
            </p>
            <p>ตรวจบัตรนักศึกษาแล้วใช่ไหม รหัสเดิมของบัญชีนี้ที่ยังไม่ได้ใช้จะใช้ไม่ได้</p>
          </>
        ) : null}
        {pending?.kind === 'delete' ? <DeleteConfirmation account={pending.account} bookings={pending.bookings} /> : null}
      </ConfirmDialog>
    </div>
  );
}

export default function AdminAccountsPage() {
  return <RequireAdmin>{({ onUnauthorized }) => <AccountsView onUnauthorized={onUnauthorized} />}</RequireAdmin>;
}
