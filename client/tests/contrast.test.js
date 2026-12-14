// ตรวจ contrast ของ theme token ใน client/src/globals.css ทั้ง light และ dark (SC-008, หลักการ VI)
// คู่สีตามตาราง contrast ใน research R12 ข้อความต้องได้อย่างน้อย 4.5:1 และขอบช่องกรอกอย่างน้อย 3:1
// เพิ่มคู่ของพื้นโปร่งที่ใช้จริงใน component (เช่น ป้ายสถานะ bg-primary/10 + text-primary) ซึ่งผสมกับพื้น surface หรือ background ที่อยู่ข้างใต้
// และตรวจตัวอักษรของปุ่มแบบทึบ (primary, danger) ตอน hover ตาม class ใน client/src/components/Button.jsx

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const CSS_PATH = new URL('../src/globals.css', import.meta.url);
const TOKENS = ['background', 'surface', 'foreground', 'muted', 'border', 'primary', 'success', 'danger'];
const TEXT_MIN = 4.5;
const BORDER_MIN = 3;

/** คู่ (สีหน้า, สีพื้น, เกณฑ์) ตามตาราง contrast ของ research R12 */
const PAIRS = [
  ['foreground', 'background', TEXT_MIN],
  ['foreground', 'surface', TEXT_MIN],
  ['muted', 'background', TEXT_MIN],
  ['muted', 'surface', TEXT_MIN],
  ['primary', 'background', TEXT_MIN],
  ['primary', 'surface', TEXT_MIN],
  ['success', 'surface', TEXT_MIN],
  ['danger', 'surface', TEXT_MIN],
  ['surface', 'primary', TEXT_MIN],
  ['surface', 'success', TEXT_MIN],
  ['surface', 'danger', TEXT_MIN],
  ['border', 'surface', BORDER_MIN],
  ['border', 'background', BORDER_MIN],
];

/**
 * ตัวอักษรสี X บนพื้นสี X ที่ทึบ 10% แยกตามพื้นที่อยู่ข้างใต้ ซึ่งหน้าเว็บใช้จริง
 * - surface (ใน card, header และ dialog): ป้ายสถานะ แถบเมนูที่เลือก และกล่องข้อความใน card
 * - background (วางบนพื้นหน้าโดยตรง นอก card): Alert แบบ error ใน BookingPage.jsx และ CheckPage.jsx
 * ไม่มี success เพราะบน surface โหมด light ได้แค่ 4.38:1 จึงห้ามใช้ bg-success/10 คู่กับ text-success
 * (ป้าย "คืนแล้ว" ใช้ bg-success + text-surface ซึ่งได้ 5.02:1 แทน)
 * text-primary บน bg-primary/10 ใช้ได้เฉพาะบนพื้น surface เพราะบน background โหมด light ได้แค่ 4.43:1
 * (ข้อความแจ้งข้อมูลที่กรอกไว้จากการจองก่อนหน้าในหน้าจองจึงอยู่ใน card)
 */
const TINTED = {
  surface: ['primary', 'muted', 'danger'],
  background: ['danger'],
};
const TINT_ALPHA = 0.1;

const BUTTON_PATH = new URL('../src/components/Button.jsx', import.meta.url);

/**
 * ปุ่มแบบทึบใน Button.jsx (ตัวอักษรสี token บนพื้นสี token) ตอน hover ทั้งปุ่มทั้งพื้นและตัวอักษร
 * โปร่งลงตาม hover:opacity-N แล้วผสมกับพื้นที่อยู่ข้างใต้
 * ตอนนี้ปุ่มเหล่านี้อยู่ใน card และ dialog (surface) ทั้งหมด แต่ตรวจบน background ด้วยเผื่อมีปุ่มวางนอก card
 * (ปุ่ม primary ที่ทึบ 90% บน surface โหมด light ได้แค่ 4.48:1 จึงใช้ hover:opacity-95)
 */
const FILLED_BUTTONS = ['primary', 'danger'];
const BUTTON_BASES = ['surface', 'background'];

/** คืนเนื้อหาใน {} ที่เริ่มหลังตำแหน่ง start และตำแหน่งปิดวงเล็บ */
function block(text, start) {
  const open = text.indexOf('{', start);
  assert.ok(open >= 0, 'หา { ไม่พบ');
  let depth = 0;
  for (let i = open; i < text.length; i += 1) {
    if (text[i] === '{') depth += 1;
    else if (text[i] === '}') {
      depth -= 1;
      if (depth === 0) return { body: text.slice(open + 1, i), end: i + 1 };
    }
  }
  throw new Error('วงเล็บ {} ไม่ครบคู่');
}

function readTokens(rootBody, mode) {
  const values = {};
  for (const match of rootBody.matchAll(/--([a-z-]+)\s*:\s*([^;]+);/g)) values[match[1]] = match[2].trim();
  const tokens = {};
  for (const name of TOKENS) {
    assert.match(values[name] ?? '', /^#[0-9a-fA-F]{6}$/, `${mode}: --${name} ต้องเป็นสีแบบ #rrggbb`);
    tokens[name] = values[name];
  }
  return tokens;
}

function loadThemes() {
  const css = readFileSync(CSS_PATH, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const darkStart = css.search(/@media\s*\(\s*prefers-color-scheme\s*:\s*dark\s*\)/);
  assert.ok(darkStart >= 0, 'ต้องมี @media (prefers-color-scheme: dark)');
  const dark = block(css, darkStart);
  const darkRoot = dark.body.search(/:root\s*\{/);
  assert.ok(darkRoot >= 0, 'ใน @media dark ต้องมี :root');

  const outside = css.slice(0, darkStart) + css.slice(dark.end);
  const lightRoot = outside.search(/:root\s*\{/);
  assert.ok(lightRoot >= 0, 'ต้องมี :root ของโหมด light');

  return {
    light: readTokens(block(outside, lightRoot).body, 'light'),
    dark: readTokens(block(dark.body, darkRoot).body, 'dark'),
  };
}

/** class ของปุ่มแต่ละแบบใน VARIANTS ของ Button.jsx เช่น { primary: ['bg-primary', 'text-surface', 'hover:opacity-95'] } */
function loadButtonVariants() {
  const source = readFileSync(BUTTON_PATH, 'utf8');
  const start = source.search(/const VARIANTS\s*=\s*\{/);
  assert.ok(start >= 0, 'Button.jsx ต้องมี const VARIANTS = { … }');
  const variants = {};
  for (const match of block(source, start).body.matchAll(/(\w+)\s*:\s*'([^']*)'/g)) variants[match[1]] = match[2].split(/\s+/);
  return variants;
}

function rgb(hex) {
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
}

/** relative luminance ตาม WCAG 2.x */
function luminance([r, g, b]) {
  const linear = (c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** สีหน้าทึบ alpha วางบนพื้น (การผสมแบบเดียวกับเบราว์เซอร์) */
function over(front, alpha, back) {
  return front.map((c, i) => Math.round(c * alpha + back[i] * (1 - alpha)));
}

/**
 * สีตัวอักษรและพื้นของปุ่มแบบทึบตอน hover เมื่อวางบนพื้น base
 * hover:opacity-N มีผลกับทั้งปุ่ม จึงผสมทั้งพื้นและตัวอักษรของปุ่มกับพื้นข้างใต้
 */
function hoverColors(classes, tokens, base) {
  const token = (prefix) =>
    classes.map((c) => c.match(new RegExp(`^${prefix}-([a-z]+)$`))?.[1]).find((name) => TOKENS.includes(name));
  const bg = token('bg');
  const text = token('text');
  assert.ok(bg && text, `ปุ่มต้องมี bg-<token> และ text-<token>: ${classes.join(' ')}`);
  const hover = classes.filter((c) => c.startsWith('hover:'));
  assert.ok(
    hover.length <= 1 && hover.every((c) => /^hover:opacity-\d+$/.test(c)),
    `test นี้คำนวณได้เฉพาะ hover:opacity-N ตัวเดียว แต่พบ "${hover.join(' ')}" ถ้าเปลี่ยนวิธี hover ให้แก้การคำนวณใน test นี้ด้วย`,
  );
  const alpha = hover.length ? Number(hover[0].slice('hover:opacity-'.length)) / 100 : 1;
  const back = rgb(tokens[base]);
  return { alpha, fg: over(rgb(tokens[text]), alpha, back), bg: over(rgb(tokens[bg]), alpha, back) };
}

const themes = loadThemes();
const buttons = loadButtonVariants();

for (const [mode, tokens] of Object.entries(themes)) {
  test(`${mode}: ทุกคู่สีใน research R12 ผ่านเกณฑ์ contrast`, (t) => {
    const failures = [];
    for (const [front, back, min] of PAIRS) {
      const ratio = contrast(rgb(tokens[front]), rgb(tokens[back]));
      t.diagnostic(`${front} / ${back} = ${ratio.toFixed(2)} (ต้อง ≥ ${min})`);
      if (ratio < min) failures.push(`${front} / ${back} = ${ratio.toFixed(2)} < ${min}`);
    }
    assert.deepEqual(failures, []);
  });

  for (const [base, names] of Object.entries(TINTED)) {
    test(`${mode}: ตัวอักษรบนพื้นโปร่ง 10% ของสีเดียวกันบน ${base} อ่านได้อย่างน้อย 4.5:1`, (t) => {
      const failures = [];
      const back = rgb(tokens[base]);
      for (const name of names) {
        const color = rgb(tokens[name]);
        const ratio = contrast(color, over(color, TINT_ALPHA, back));
        t.diagnostic(`${name} บน ${name}/10 บน ${base} = ${ratio.toFixed(2)}`);
        if (ratio < TEXT_MIN) failures.push(`${name} บน ${name}/10 บน ${base} = ${ratio.toFixed(2)} < ${TEXT_MIN}`);
      }
      assert.deepEqual(failures, []);
    });
  }

  test(`${mode}: ตัวอักษรของปุ่ม ${FILLED_BUTTONS.join(' และ ')} ตอน hover อ่านได้อย่างน้อย 4.5:1`, (t) => {
    const failures = [];
    for (const name of FILLED_BUTTONS) {
      assert.ok(buttons[name], `Button.jsx ไม่มีปุ่มแบบ ${name}`);
      for (const base of BUTTON_BASES) {
        const { alpha, fg, bg } = hoverColors(buttons[name], tokens, base);
        const label = `ปุ่ม ${name} ตอน hover (ทึบ ${Math.round(alpha * 100)}%) บน ${base}`;
        const ratio = contrast(fg, bg);
        t.diagnostic(`${label} = ${ratio.toFixed(2)}`);
        if (ratio < TEXT_MIN) failures.push(`${label} = ${ratio.toFixed(2)} < ${TEXT_MIN}`);
      }
    }
    assert.deepEqual(failures, []);
  });
}

test('ค่า token ของสองโหมดต่างกัน (dark ไม่ได้ลอก light มา)', () => {
  const same = TOKENS.filter((name) => themes.light[name].toLowerCase() === themes.dark[name].toLowerCase());
  assert.deepEqual(same, []);
});
