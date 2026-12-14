// ช่องรหัสผ่านพร้อมปุ่มแสดง/ซ่อน (contracts/ui-routes.md `PasswordField`, FR-005, research R9)
// - ใช้ Field เดิมสำหรับป้าย คำอธิบาย ข้อความผิด และ aria-describedby
// - ปุ่ม 44×44px สลับ type ระหว่าง password กับ text พร้อม aria-label และ aria-pressed
// - รับ autoComplete จากผู้เรียก ไม่ตัดช่องว่าง ไม่กันการวาง และไม่ปิดตัวจัดการรหัสผ่าน
// - ไม่ให้แป้นพิมพ์มือถือขึ้นต้นด้วยตัวใหญ่หรือแก้คำเองตอนแสดงรหัสผ่าน ค่าที่ส่งจึงเป็นค่าที่พิมพ์ทุกตัว
// - รหัสผ่านอยู่ใน state ของฟอร์มที่เรียกใช้เท่านั้น ref ที่ส่งมาผูกกับช่อง input (React 19)

import { useState } from 'react';

import Field from './Field.jsx';
import Icon from './Icon.jsx';

export default function PasswordField({ autoComplete, ...props }) {
  const [visible, setVisible] = useState(false);

  return (
    <Field
      {...props}
      type={visible ? 'text' : 'password'}
      autoComplete={autoComplete}
      autoCapitalize="none"
      autoCorrect="off"
      spellCheck={false}
      trailing={
        <button
          type="button"
          aria-label={visible ? 'ซ่อนรหัสผ่าน' : 'แสดงรหัสผ่าน'}
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
          className="inline-flex min-h-11 min-w-11 items-center justify-center rounded-xl text-muted hover:text-foreground focus-visible:outline-2 focus-visible:outline-primary"
        >
          <Icon name={visible ? 'eye-off' : 'eye'} />
        </button>
      }
    />
  );
}
