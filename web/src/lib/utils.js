import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const KIND_STYLE = {
  'บุ๊คกิ้งใหม่': { color: '#0054A6', icon: 'package' },
  'เลื่อน ETA': { color: '#0F2A8D', icon: 'clock' },
  'ขอ D/O': { color: '#4f93d8', icon: 'file-check' },
};

const MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
export function shortDate(iso) {
  const [, m, d] = iso.split('-').map(Number);
  return `${d} ${MONTHS[m - 1]}`;
}
