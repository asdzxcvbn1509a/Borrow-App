// ช่องเลือกวันที่ภาษาไทย: วัน, เดือน (ชื่อเดือนไทย) และปี พ.ศ. ด้วย <select> 3 ช่อง (contracts/ui-routes.md "หลักที่ใช้ทุกหน้า")
// ใช้แทน <input type="date"> ที่เบราว์เซอร์แสดงตามภาษาของเครื่อง เช่น "mm/dd/yyyy" และปฏิทินภาษาอังกฤษ (หลักการ V)
// - ค่าเป็น YYYY-MM-DD แบบ ค.ศ. ส่วนที่ยังไม่เลือกเป็นข้อความว่าง เช่น "2026--07" และเป็น "" เมื่อยังไม่เลือกเลย
//   component ไม่เก็บ state เอง หน้าเว็บจึงส่งค่านี้ให้ validateDateParam หรือ validateClosedDate ตรวจได้ตรงๆ:
//   ยังไม่เลือกได้ "กรุณาเลือกวันที่" ส่วนเลือกไม่ครบหรือเป็นวันที่ไม่มีจริง (เช่น 31 ก.พ.) ได้ "วันที่ไม่ถูกต้อง"
// - พื้นที่กดอย่างน้อย 44×44px ตัวอักษร 16px และผูก hint กับข้อความผิดด้วย aria-describedby แบบเดียวกับ Field

import { useId } from 'react';

const THAI_MONTHS = [
  'มกราคม',
  'กุมภาพันธ์',
  'มีนาคม',
  'เมษายน',
  'พฤษภาคม',
  'มิถุนายน',
  'กรกฎาคม',
  'สิงหาคม',
  'กันยายน',
  'ตุลาคม',
  'พฤศจิกายน',
  'ธันวาคม',
];
const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1).padStart(2, '0'));
/** ปี พ.ศ. = ปี ค.ศ. + 543 */
const BUDDHIST_ERA_OFFSET = 543;

function splitDate(value) {
  const [year = '', month = '', day = ''] = value ? value.split('-') : [];
  return { year, month, day };
}

/** ปี ค.ศ. ตั้งแต่ fromYear ถึง toYear รวมปีของค่าปัจจุบันถ้าอยู่นอกช่วง เพื่อให้ช่องแสดงค่าที่ได้รับมาเสมอ */
function yearOptions(fromYear, toYear, selected) {
  const years = [];
  for (let year = fromYear; year <= toYear; year += 1) years.push(String(year));
  if (/^\d{4}$/.test(selected) && !years.includes(selected)) years.push(selected);
  return years.sort();
}

export default function DateSelect({ id, label, value, onChange, fromYear, toYear, error, hint, className = '' }) {
  const autoId = useId();
  const baseId = id ?? autoId;
  const hintId = `${baseId}-hint`;
  const errorId = `${baseId}-error`;
  const describedBy = [hint ? hintId : null, error ? errorId : null].filter(Boolean).join(' ') || undefined;
  const parts = splitDate(value);

  function change(name, next) {
    const { year, month, day } = { ...parts, [name]: next };
    onChange(year || month || day ? `${year}-${month}-${day}` : '');
  }

  const selectProps = (name, ariaLabel) => ({
    id: `${baseId}-${name}`,
    'aria-label': ariaLabel,
    'aria-invalid': error ? true : undefined,
    'aria-describedby': describedBy,
    value: parts[name],
    onChange: (event) => change(name, event.target.value),
    className: `min-h-11 w-full min-w-0 rounded-xl border bg-surface px-2 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-primary ${error ? 'border-danger' : 'border-border'}`,
  });

  return (
    <fieldset id={baseId} className={`flex min-w-0 flex-col gap-1.5 ${className}`}>
      <legend className="mb-1.5 text-sm font-medium text-foreground">{label}</legend>
      <div className="grid max-w-md grid-cols-[4fr_7fr_5fr] gap-2">
        <select {...selectProps('day', 'วัน')}>
          <option value="" disabled>
            วัน
          </option>
          {DAYS.map((day) => (
            <option key={day} value={day}>
              {Number(day)}
            </option>
          ))}
        </select>
        <select {...selectProps('month', 'เดือน')}>
          <option value="" disabled>
            เดือน
          </option>
          {THAI_MONTHS.map((name, index) => (
            <option key={name} value={String(index + 1).padStart(2, '0')}>
              {name}
            </option>
          ))}
        </select>
        <select {...selectProps('year', 'ปี พ.ศ.')}>
          <option value="" disabled>
            ปี
          </option>
          {yearOptions(fromYear, toYear, parts.year).map((year) => (
            <option key={year} value={year}>
              {Number(year) + BUDDHIST_ERA_OFFSET}
            </option>
          ))}
        </select>
      </div>
      {hint ? (
        <p id={hintId} className="text-sm text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-sm text-danger">
          {error}
        </p>
      ) : null}
    </fieldset>
  );
}
