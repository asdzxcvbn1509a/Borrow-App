// `#/admin` หน้าเจ้าหน้าที่ (US2) ตาม contracts/ui-routes.md
// - ต้องเข้าสู่ระบบก่อน (RequireAdmin) และถ้าได้ 401 ระหว่างใช้งานจะกลับไปที่ฟอร์มรหัสผ่าน (FR-020)
// - รายการส่งมอบ รับคืน และเกินกำหนดคืน (เฉพาะวันนี้) ของวันที่เลือก เป็น card บนมือถือและตารางบนจอกว้าง
//   พร้อมคำเตือน "ชิ้นนี้ยังไม่ถูกคืน" (FR-022–FR-024, FR-029)
// - เลือกวันด้วย DateSelect และตรวจด้วย validateDateParam ถ้าเลือกไม่ครบหรือเป็นวันที่ไม่มีจริง
//   แสดงข้อความผิดใต้ช่องและไม่แสดงรายการของวันเดิม (หลักการ II)
// - ปุ่ม "รับแล้ว", "คืนแล้ว", "ยกเลิก" และ "เปลี่ยนชิ้น" ผ่าน ConfirmDialog แล้วโหลดรายการใหม่
//   ถ้าได้ 409 แสดงข้อความพร้อมสถานะล่าสุด (FR-025–FR-028, FR-039, SC-006)

import { useEffect, useState } from 'react';

import { todayInBangkok } from '../../../shared/dates.js';
import { validateDateParam, validateLoanCode } from '../../../shared/validation.js';
import { apiFetch, errorMessage } from '../api.js';
import Alert from '../components/Alert.jsx';
import Button from '../components/Button.jsx';
import Card from '../components/Card.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';
import DateSelect from '../components/DateSelect.jsx';
import Field from '../components/Field.jsx';
import Icon from '../components/Icon.jsx';
import RequireAdmin from '../components/RequireAdmin.jsx';
import StatusBadge from '../components/StatusBadge.jsx';
import Summary from '../components/Summary.jsx';
import Toast from '../components/Toast.jsx';
import { formatThaiDate, formatThaiDateTime } from '../format.js';

/** ปีที่เริ่มใช้ระบบ (พ.ศ. 2569) ช่องวันที่จึงเลือกปีได้ตั้งแต่ปีนี้ถึงปีหน้าของวันนี้ */
const FIRST_YEAR = 2026;

/** ข้อความของแต่ละปุ่ม เรียงตามตารางปุ่มใน contracts/ui-routes.md */
const ACTIONS = {
  pickup: {
    label: 'รับแล้ว',
    title: 'ยืนยันการส่งมอบอุปกรณ์',
    question: 'ผู้ยืมมารับอุปกรณ์ชิ้นนี้แล้วใช่ไหม',
    confirmLabel: 'ยืนยันรับแล้ว',
    confirmVariant: 'primary',
    done: 'บันทึกการส่งมอบแล้ว',
  },
  return: {
    label: 'คืนแล้ว',
    title: 'ยืนยันการรับคืนอุปกรณ์',
    question: 'ได้รับอุปกรณ์ชิ้นนี้คืนแล้วใช่ไหม วันที่เหลือหลังวันนี้จะว่างให้จองทันที',
    confirmLabel: 'ยืนยันคืนแล้ว',
    confirmVariant: 'primary',
    done: 'บันทึกการคืนแล้ว',
  },
  cancel: {
    label: 'ยกเลิก',
    title: 'ยืนยันการยกเลิกการจอง',
    question: 'ยกเลิกการจองนี้ใช่ไหม ทุกวันของการจองจะว่างให้คนอื่นจองทันที และระบบไม่ส่งอีเมล กรุณาแจ้งผู้ยืมเอง',
    confirmLabel: 'ยืนยันยกเลิกการจอง',
    confirmVariant: 'danger',
    done: 'ยกเลิกการจองแล้ว',
  },
  swap: {
    label: 'เปลี่ยนชิ้น',
    title: 'ยืนยันการเปลี่ยนชิ้น',
    question: 'ย้ายการจองนี้ไปอุปกรณ์ชิ้นอื่นประเภทเดียวกันที่ว่างครบทุกวันใช่ไหม',
    confirmLabel: 'ยืนยันเปลี่ยนชิ้น',
    confirmVariant: 'primary',
    done: 'เปลี่ยนชิ้นแล้ว',
  },
};

/** ปุ่มที่ใช้ได้ตามสถานะ (contracts/ui-routes.md ตารางปุ่ม) */
function availableActions(loan, today) {
  if (loan.status === 'booked') {
    return [...(loan.pickupDate === today ? ['pickup'] : []), 'cancel', 'swap'];
  }
  if (loan.status === 'picked_up') return ['return'];
  return [];
}

/** "เปลี่ยนชิ้น" เด่นขึ้นเมื่อชิ้นเดิมยังไม่ถูกคืน ส่วน "รับแล้ว" ถอยเป็นปุ่มรอง */
function actionVariant(name, loan) {
  if (name === 'swap') return loan.itemStillOut ? 'primary' : 'secondary';
  if (name === 'pickup') return loan.itemStillOut ? 'secondary' : 'primary';
  if (name === 'return') return 'primary';
  return 'secondary';
}

function LoanActions({ loan, today, onAction }) {
  const actions = availableActions(loan, today);
  if (actions.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((name) => (
        <Button
          key={name}
          variant={actionVariant(name, loan)}
          className="whitespace-nowrap"
          onClick={() => onAction(name, loan)}
        >
          {name === 'swap' ? <Icon name="swap" /> : null}
          {ACTIONS[name].label}
        </Button>
      ))}
    </div>
  );
}

function ItemWarning({ loan }) {
  if (!loan.itemStillOut) return null;
  return (
    <p className="flex items-start gap-1.5 text-sm font-semibold text-danger">
      <Icon name="alert" className="mt-0.5 size-4 shrink-0" />
      <span>ชิ้นนี้ยังไม่ถูกคืน กรุณาเปลี่ยนชิ้นก่อนส่งมอบ</span>
    </p>
  );
}

function LoanBadge({ loan }) {
  return <StatusBadge status={loan.status} cancelReason={loan.cancelReason} overdue={loan.isOverdue} />;
}

function LoanCard({ loan, today, onAction }) {
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-border p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-mono text-lg font-bold tracking-wider text-primary">{loan.loanCode}</span>
        <LoanBadge loan={loan} />
      </div>
      <ItemWarning loan={loan} />
      <Summary
        className="text-sm"
        items={[
          ['ผู้ยืม', loan.fullName],
          ['รหัสนักศึกษา', loan.studentId],
          ['อีเมล', loan.email],
          ['อุปกรณ์', `${loan.type.name} · ${loan.assetCode}`],
          ['วันรับ', formatThaiDate(loan.pickupDate)],
          ['วันคืน', formatThaiDate(loan.returnDate)],
        ]}
      />
      <LoanActions loan={loan} today={today} onAction={onAction} />
    </li>
  );
}

function LoanTable({ items, today, onAction }) {
  const head = 'py-2 pr-3 font-medium';
  const cell = 'py-3 pr-3';
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-muted">
        <tr className="border-b border-border">
          <th scope="col" className={head}>รหัสการยืม</th>
          <th scope="col" className={head}>ผู้ยืม</th>
          <th scope="col" className={head}>อุปกรณ์</th>
          <th scope="col" className={head}>วันรับ–วันคืน</th>
          <th scope="col" className={head}>สถานะ</th>
          <th scope="col" className="py-2 font-medium">การดำเนินการ</th>
        </tr>
      </thead>
      <tbody>
        {items.map((loan) => (
          <tr key={loan.loanCode} className="border-b border-border align-top last:border-b-0">
            <td className={`${cell} font-mono font-bold whitespace-nowrap text-primary`}>{loan.loanCode}</td>
            <td className={cell}>
              <div className="font-medium">{loan.fullName}</div>
              <div className="text-muted">{loan.studentId}</div>
              <div className="break-all text-muted">{loan.email}</div>
            </td>
            <td className={cell}>
              <div>{loan.type.name}</div>
              <div className="text-muted">{loan.assetCode}</div>
              <ItemWarning loan={loan} />
            </td>
            <td className={`${cell} whitespace-nowrap`}>
              <div>{formatThaiDate(loan.pickupDate)}</div>
              <div className="text-muted">ถึง {formatThaiDate(loan.returnDate)}</div>
            </td>
            <td className={cell}>
              <LoanBadge loan={loan} />
            </td>
            <td className="py-3">
              <LoanActions loan={loan} today={today} onAction={onAction} />
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function LoanSection({ id, title, description, emptyText, items, today, onAction }) {
  return (
    <Card aria-labelledby={id} className="flex flex-col gap-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <h2 id={id} className="text-lg font-bold">
          {title}
        </h2>
        <span className="text-sm text-muted">{items.length} รายการ</span>
      </div>
      <p className="text-sm text-muted">{description}</p>
      {items.length === 0 ? (
        <p className="rounded-xl bg-muted/10 p-3 text-muted">{emptyText}</p>
      ) : (
        <>
          <ul className="flex flex-col gap-3 lg:hidden">
            {items.map((loan) => (
              <LoanCard key={loan.loanCode} loan={loan} today={today} onAction={onAction} />
            ))}
          </ul>
          <div className="hidden lg:block">
            <LoanTable items={items} today={today} onAction={onAction} />
          </div>
        </>
      )}
    </Card>
  );
}

function LoanDetail({ loan, today, onAction, onClose }) {
  const times = [
    ['จองเมื่อ', loan.createdAt],
    ['ส่งมอบเมื่อ', loan.pickedUpAt],
    ['คืนเมื่อ', loan.returnedAt],
    ['ยกเลิกเมื่อ', loan.cancelledAt],
  ].filter(([, value]) => value);

  return (
    <Card aria-labelledby="admin-loan-detail" className="flex flex-col gap-3">
      <div className="flex items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id="admin-loan-detail" className="text-lg font-bold">
            รายละเอียดการยืม
          </h2>
          <span className="font-mono text-xl font-bold tracking-wider text-primary">{loan.loanCode}</span>
        </div>
        <Button variant="ghost" className="px-0" aria-label="ปิดรายละเอียด" onClick={onClose}>
          <Icon name="close" />
        </Button>
      </div>
      <div>
        <LoanBadge loan={loan} />
      </div>
      <ItemWarning loan={loan} />
      <Summary
        items={[
          ['ผู้ยืม', loan.fullName],
          ['รหัสนักศึกษา', loan.studentId],
          ['อีเมล', loan.email],
          ['อุปกรณ์', `${loan.type.name} · ${loan.assetCode}`],
          ['วันรับ', formatThaiDate(loan.pickupDate)],
          ['วันคืน', formatThaiDate(loan.returnDate)],
          ...(loan.returnedOn ? [['วันที่คืนจริง', formatThaiDate(loan.returnedOn)]] : []),
          ...times.map(([term, value]) => [term, formatThaiDateTime(value)]),
        ]}
      />
      {loan.swaps.length > 0 ? (
        <div className="flex flex-col gap-1">
          <h3 className="font-semibold">ประวัติการเปลี่ยนชิ้น</h3>
          <ul className="flex flex-col gap-1 text-sm">
            {loan.swaps.map((swap) => (
              <li key={swap.swappedAt} className="wrap-break-word">
                {swap.fromAssetCode} → {swap.toAssetCode}
                <span className="text-muted"> · {formatThaiDateTime(swap.swappedAt)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <LoanActions loan={loan} today={today} onAction={onAction} />
    </Card>
  );
}

function DayView({ onUnauthorized, onLoggedOut }) {
  /** null = วันนี้ตามเวลาของ server */
  const [date, setDate] = useState(null);
  const [dateInput, setDateInput] = useState('');
  const [today, setToday] = useState(null);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [dayResult, setDayResult] = useState({ key: null });

  const [codeInput, setCodeInput] = useState('');
  const [codeError, setCodeError] = useState(null);
  const [searchCode, setSearchCode] = useState(null);
  const [detailResult, setDetailResult] = useState({ key: null });

  const [pending, setPending] = useState(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [loggingOut, setLoggingOut] = useState(false);

  const dayKey = `${date ?? ''}|${refreshNonce}`;
  useEffect(() => {
    let cancelled = false;
    const [selected] = dayKey.split('|');
    apiFetch(selected ? `/api/admin/day?date=${selected}` : '/api/admin/day').then(
      (data) => {
        if (cancelled) return;
        if (data.isToday) setToday(data.date);
        // คำขอของวันนี้ (ไม่ระบุวัน) ใส่วันที่กลับในช่องเสมอ ส่วนวันอื่นใส่เฉพาะเมื่อช่องยังว่าง
        setDateInput((current) => (selected ? current || data.date : data.date));
        setDayResult({ key: dayKey, data });
      },
      (error) => {
        if (cancelled) return;
        if (error.status === 401) onUnauthorized();
        else setDayResult({ key: dayKey, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [dayKey, onUnauthorized]);

  const detailKey = searchCode ? `${searchCode}|${refreshNonce}` : null;
  useEffect(() => {
    if (!detailKey) return undefined;
    let cancelled = false;
    const [code] = detailKey.split('|');
    apiFetch(`/api/admin/loans/${code}`).then(
      (data) => {
        if (!cancelled) setDetailResult({ key: detailKey, data });
      },
      (error) => {
        if (cancelled) return;
        if (error.status === 401) onUnauthorized();
        else setDetailResult({ key: detailKey, error });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [detailKey, onUnauthorized]);

  // หลังกดปุ่มให้แสดงรายการเดิมระหว่างโหลดใหม่ ส่วนเปลี่ยนวันแสดงสถานะกำลังโหลด
  const sameDate = (key) => key !== null && key.split('|')[0] === (date ?? '');
  const day = sameDate(dayResult.key) ? dayResult : null;
  const sameCode = (key) => key !== null && key.split('|')[0] === searchCode;
  const detail = searchCode && sameCode(detailResult.key) ? detailResult : null;

  // ช่องวันที่ว่างได้เฉพาะก่อนโหลดครั้งแรก จึงยังไม่ถือว่าผิด
  const dateError = dateInput === '' ? null : (validateDateParam(dateInput).fields.date ?? null);

  /** ตรวจด้วยกฎเดียวกับ API และโหลดรายการใหม่เฉพาะเมื่อวันที่ถูกต้อง */
  function changeDate(value) {
    setDateInput(value);
    const result = validateDateParam(value);
    if (result.ok) setDate(result.value);
  }

  function showToday() {
    setDate(null);
    if (today) setDateInput(today);
    setRefreshNonce((n) => n + 1);
  }

  function submitSearch(event) {
    event.preventDefault();
    const result = validateLoanCode(codeInput);
    if (!result.ok) {
      setCodeError(result.fields.code);
      return;
    }
    setCodeError(null);
    setSearchCode(result.value);
    setRefreshNonce((n) => n + 1);
  }

  function closeDetail() {
    setSearchCode(null);
    setCodeInput('');
  }

  async function confirmAction() {
    const { name, loan } = pending;
    setBusy(true);
    try {
      const updated = await apiFetch(`/api/admin/loans/${loan.loanCode}/${name}`, { method: 'POST' });
      const swapped = name === 'swap' ? ` ชิ้นใหม่คือ ${updated.assetCode}` : '';
      setFeedback({ tone: 'success', message: `${ACTIONS[name].done} ${updated.loanCode}${swapped}` });
    } catch (err) {
      if (err.status === 401) {
        onUnauthorized();
        return;
      }
      setFeedback({ tone: 'error', message: `${loan.loanCode}: ${errorMessage(err)}` });
    }
    setBusy(false);
    setPending(null);
    setRefreshNonce((n) => n + 1);
  }

  async function logout() {
    setLoggingOut(true);
    try {
      await apiFetch('/api/admin/logout', { method: 'POST' });
      onLoggedOut();
    } catch (err) {
      if (err.status === 401) {
        onLoggedOut();
        return;
      }
      setFeedback({ tone: 'error', message: errorMessage(err) });
      setLoggingOut(false);
    }
  }

  const openAction = (name, loan) => setPending({ name, loan });
  const action = pending ? ACTIONS[pending.name] : null;

  let lists;
  if (dateError) {
    // ข้อความผิดอยู่ใต้ช่องวันที่แล้ว และไม่แสดงรายการของวันเดิมต่อ
    lists = null;
  } else if (!day) {
    lists = (
      <Card>
        <p role="status" className="text-muted">
          กำลังโหลดรายการ…
        </p>
      </Card>
    );
  } else if (day.error) {
    lists = (
      <Card className="flex flex-col gap-3">
        <Alert>{errorMessage(day.error)}</Alert>
        <Button variant="secondary" onClick={() => setRefreshNonce((n) => n + 1)}>
          ลองใหม่
        </Button>
      </Card>
    );
  } else {
    const { data } = day;
    const when = data.isToday ? 'วันนี้' : 'วันที่เลือก';
    lists = (
      <>
        <LoanSection
          id="admin-handovers"
          title="ส่งมอบ"
          description={`การยืมที่วันรับตรงกับ${when}`}
          emptyText={`ไม่มีรายการส่งมอบใน${when}`}
          items={data.handovers}
          today={today}
          onAction={openAction}
        />
        <LoanSection
          id="admin-returns"
          title="รับคืน"
          description={`การยืมที่วันคืนตรงกับ${when}`}
          emptyText={`ไม่มีรายการรับคืนใน${when}`}
          items={data.returns}
          today={today}
          onAction={openAction}
        />
        {data.overdue ? (
          <LoanSection
            id="admin-overdue"
            title="เกินกำหนดคืน"
            description="รับอุปกรณ์ไปแล้วแต่เลยวันคืนมาแล้ว"
            emptyText="ไม่มีรายการเกินกำหนดคืน"
            items={data.overdue}
            today={today}
            onAction={openAction}
          />
        ) : null}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Card className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h1 className="text-xl font-bold">รายการยืมและคืน</h1>
          <div className="flex flex-wrap gap-2">
            <a
              href="#/admin/closed-dates"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold text-primary hover:bg-primary/10"
            >
              <Icon name="calendar" />
              วันปิดทำการ
            </a>
            <a
              href="#/admin/accounts"
              className="inline-flex min-h-11 items-center gap-2 rounded-xl px-3 font-semibold text-primary hover:bg-primary/10"
            >
              <Icon name="user" />
              บัญชีนักศึกษา
            </a>
            <Button variant="secondary" busy={loggingOut} onClick={logout}>
              <Icon name="logout" />
              ออกจากระบบ
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <DateSelect
            id="admin-day-date"
            label="วันที่"
            className="sm:w-md"
            fromYear={FIRST_YEAR}
            toYear={Number((today ?? todayInBangkok()).slice(0, 4)) + 1}
            value={dateInput}
            error={dateError}
            onChange={changeDate}
          />
          {/* เว้นเท่าความสูงของ legend (20px) + mb-1.5 ปุ่มจึงตรงกับแถว select */}
          <Button variant="secondary" className="sm:mt-6.5" onClick={showToday}>
            วันนี้
          </Button>
        </div>
        {!dateError && day?.data ? (
          <p className="font-semibold">
            {formatThaiDate(day.data.date)}
            {day.data.isToday ? ' (วันนี้)' : ''}
          </p>
        ) : null}
        <form noValidate onSubmit={submitSearch} className="flex flex-col gap-2 sm:flex-row sm:items-start">
          <Field
            id="admin-search-code"
            label="ค้นด้วยรหัสการยืม"
            placeholder="เช่น K7QX-3MPA"
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            className="sm:flex-1"
            value={codeInput}
            error={codeError}
            onChange={(event) => {
              setCodeInput(event.target.value);
              setCodeError(null);
            }}
          />
          <Button type="submit" variant="secondary" className="sm:mt-7">
            <Icon name="search" />
            ค้นหา
          </Button>
        </form>
      </Card>

      {searchCode && !detail ? (
        <Card>
          <p role="status" className="text-muted">
            กำลังค้นหา…
          </p>
        </Card>
      ) : null}
      {detail?.error ? (
        <Card className="flex flex-col gap-3">
          <Alert>{errorMessage(detail.error)}</Alert>
          <Button variant="secondary" onClick={closeDetail}>
            ปิด
          </Button>
        </Card>
      ) : null}
      {detail?.data ? <LoanDetail loan={detail.data} today={today} onAction={openAction} onClose={closeDetail} /> : null}

      {lists}

      {feedback ? (
        <Toast tone={feedback.tone} onClose={() => setFeedback(null)}>
          {feedback.message}
        </Toast>
      ) : null}

      <ConfirmDialog
        open={pending !== null}
        title={action?.title}
        confirmLabel={action?.confirmLabel}
        confirmVariant={action?.confirmVariant}
        cancelLabel="ปิด"
        busy={busy}
        onConfirm={confirmAction}
        onCancel={() => setPending(null)}
      >
        {pending ? (
          <>
            <p>{action.question}</p>
            <Summary
              items={[
                ['รหัสการยืม', pending.loan.loanCode],
                ['ผู้ยืม', pending.loan.fullName],
                ['อุปกรณ์', `${pending.loan.type.name} · ${pending.loan.assetCode}`],
                ['วันรับ', formatThaiDate(pending.loan.pickupDate)],
                ['วันคืน', formatThaiDate(pending.loan.returnDate)],
              ]}
            />
          </>
        ) : null}
      </ConfirmDialog>
    </div>
  );
}

export default function AdminDayPage() {
  return (
    <RequireAdmin>
      {({ onUnauthorized, onLoggedOut }) => <DayView onUnauthorized={onUnauthorized} onLoggedOut={onLoggedOut} />}
    </RequireAdmin>
  );
}
