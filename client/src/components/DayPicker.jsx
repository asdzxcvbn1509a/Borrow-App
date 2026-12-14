// ปุ่มเลือกวันเฉพาะวันทำการในช่วง from–to (contracts/ui-routes.md `#/` ขั้น 2, research R13)
// วันปิดเป็นปุ่มที่กดไม่ได้พร้อมหมายเหตุ ปุ่มกดได้อย่างน้อย 44×44px และขึ้นบรรทัดใหม่โดยไม่มีแถบเลื่อนแนวนอน

import { calendarDays, isWeekday } from '../../../shared/dates.js';
import { formatThaiDate } from '../format.js';

export default function DayPicker({ label, from, to, closedDates = [], value, onChange, today }) {
  const notes = new Map(closedDates.map((item) => [item.date, item.note]));
  const days = from && to && from <= to ? calendarDays(from, to).filter(isWeekday) : [];

  return (
    <fieldset className="flex min-w-0 flex-col gap-2">
      <legend className="mb-2 text-base font-semibold">{label}</legend>
      {days.length === 0 ? (
        <p className="text-muted">ไม่มีวันให้เลือก</p>
      ) : (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {days.map((date) => {
            const closed = notes.has(date);
            const selected = date === value;
            const [weekday, ...rest] = formatThaiDate(date).split(' ');
            let style = 'border-border bg-surface text-foreground hover:bg-primary/10';
            if (closed) style = 'cursor-not-allowed border-border bg-muted/10 text-muted';
            else if (selected) style = 'border-primary bg-primary text-surface';
            return (
              <button
                key={date}
                type="button"
                disabled={closed}
                aria-pressed={closed ? undefined : selected}
                onClick={() => onChange(date)}
                className={`flex min-h-11 min-w-11 flex-col items-center justify-center rounded-xl border px-2 py-2 text-center leading-tight focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary ${style}`}
              >
                <span className="text-sm">
                  {weekday}
                  {date === today ? ' · วันนี้' : ''}
                </span>
                <span className="font-semibold">{rest.join(' ')}</span>
                {closed ? (
                  <span className="mt-1 text-xs wrap-break-word">ห้องปิด{notes.get(date) ? `: ${notes.get(date)}` : ''}</span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </fieldset>
  );
}
