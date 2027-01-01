import type { ClothingItem, IdType, Item, OpenLaundry, Point, Service } from './types';

export type Counts = Record<number, number>;

export const cedi = (pesewas: number) => {
  const whole = pesewas % 100 === 0;
  return `GH₵${(pesewas / 100).toFixed(whole ? 0 : 2)}`;
};
export const cediExact = (pesewas: number) => `GH₵${(pesewas / 100).toFixed(2)}`;
export const kg = (n: number) => `${Number(n).toFixed(2).replace(/0$/, '')} kg`;
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const itemCount = (items: Item[]) => items.reduce((n, i) => n + i.quantity, 0);
export const firstName = (name?: string | null) => name?.trim().split(/\s+/)[0] || 'the customer';
export const initials = (name?: string | null) =>
  (name ?? '').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';
export const time = (iso: string) => {
  const d = new Date(iso);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h < 12 ? 'am' : 'pm'}`;
};
export const day = (iso: string) => {
  const d = new Date(iso);
  const from = new Date();
  from.setHours(0, 0, 0, 0);
  const ago = Math.ceil((from.getTime() - d.getTime()) / 86400000);
  return ago <= 0 ? time(iso) : ago === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
};
/** 482, 485 and 490 */
export const listed = (words: (string | number)[]) =>
  words.length < 2 ? words.join('') : `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
export const hours = (minutes: number) => {
  if (minutes < 60) return plural(minutes, 'minute');
  return plural(Math.round((minutes / 60) * 2) / 2, 'hour');
};
/** A price with a discount taken off. The server works out its own copy. */
export const less = (price: number, percent: number) => Math.round((price * (100 - percent)) / 100);
/** When a discount ends: 6:00 pm today, 9:30 am tomorrow, midnight tonight, the end of Wednesday. */
export function untilWords(iso: string, now: number) {
  const d = new Date(iso);
  const days = Math.round((new Date(d).setHours(0, 0, 0, 0) - new Date(now).setHours(0, 0, 0, 0)) / 86400000);
  if (d.getHours() || d.getMinutes()) return `${time(iso)} ${days ? 'tomorrow' : 'today'}`;
  return days <= 1 ? 'midnight tonight' : `the end of ${new Date(d.getTime() - 43200000).toLocaleDateString('en-GB', { weekday: 'long' })}`;
}
/** 17:30 and 17:30:00 both become 5:30 pm. */
export const clock = (t: string) => time(`2000-01-01T${t.slice(0, 5)}`);

/** 020 000 0142, 200000142 and +233 20 000 0142 all become +233200000142. Null if it is not a Ghana number. */
export function ghanaPhone(input: string) {
  const digits = input.replace(/\D/g, '').replace(/^(00)?233/, '').replace(/^0/, '');
  return /^[235]\d{8}$/.test(digits) ? `+233${digits}` : null;
}
export const showPhone = (p?: string | null) =>
  p ? p.replace(/^\+?233(\d{2})(\d{3})(\d{4})$/, '0$1 $2 $3') : '';

/** gha 000000000 0 and 0000000000 both become GHA-000000000-0. Null if it is not a Ghana Card number. */
export function ghanaCard(input: string) {
  const digits = input.replace(/\D/g, '');
  return /^\s*(GHA)?[\s\d-]+$/i.test(input) && digits.length === 10 ? `GHA-${digits.slice(0, 9)}-${digits[9]}` : null;
}
export const idName = (type?: IdType) => (type === 'ghana_card' ? 'Ghana Card' : 'student ID');
/** The number as we store it. Throws what to fix if it can't be right. */
export function idNumber(type: IdType, input: string) {
  const number = type === 'ghana_card' ? ghanaCard(input) : input.trim();
  if (!number) throw new Error(type === 'ghana_card' ? 'Enter your Ghana Card number, like GHA-000000000-0' : 'Enter your student ID number');
  return number;
}

/** Accepts 3.2 and 3,2. Null if it is not a sensible weight. */
export function parseKg(text: string) {
  const t = text.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const n = Number(t);
  return n >= 0.1 && n <= 100 ? n : null;
}

/** Reads an amount in cedi and gives pesewas. Null if it is not an amount. */
export function parseCedi(text: string) {
  const t = text.replace(/GH₵|\s/g, '').replace(',', '.');
  return /^\d+(\.\d{1,2})?$/.test(t) ? Math.round(Number(t) * 100) : null;
}

/** Everything a laundry offers, wash and fold first. */
export const services = (l: OpenLaundry): Service[] =>
  [{ id: null, name: 'Wash and fold', price_per_kg: l.price_per_kg, full_price_per_kg: l.full_price_per_kg, wash_minutes: l.wash_minutes }, ...l.packages];
/** The full price: washing plus pickup and return. The server works out its own copy. */
export const total = (weight: number, price_per_kg: number, transport_fee: number) => Math.round(weight * price_per_kg) + transport_fee;

/** What the final price should fall between, in whole cedis. The server stores its own copy with the order. */
export function priceRange(weight: number, price_per_kg: number, transport_fee: number, percent: number) {
  // Whole numbers all the way, so the rounding always matches the server's.
  const at = (p: number) => (Math.round(weight * 100) * price_per_kg * Math.max(0, 100 + p) + transport_fee * 10000) / 1000000;
  return range(Math.floor(at(-percent)) * 100, Math.ceil(at(percent)) * 100);
}
export const range = (low: number, high: number) => (low === high ? cedi(low) : `${cedi(low)} to ${cedi(high)}`);

/** The estimated weight of a clothes list. The server works out its own copy. */
export function estimateKg(counts: Counts, items: ClothingItem[]) {
  const grams = items.reduce((n, i) => n + (counts[i.id] ?? 0) * Math.round(i.estimated_kg * 1000), 0);
  return Math.round(grams / 10) / 100;
}
export const toItems = (counts: Counts) =>
  Object.entries(counts).filter(([, n]) => n > 0).map(([id, quantity]) => ({ item_id: Number(id), quantity }));

/** "350 m" or "1.2 km". */
/** "12 min", or "2 h 58 min" for a long way. */
export const duration = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`);
export const distance = (metres: number) => (metres < 995 ? `${Math.max(10, Math.round(metres / 10) * 10)} m` : `${(metres / 1000).toFixed(1)} km`);
export function distanceKm(a: Point, b: Point) {
  const rad = Math.PI / 180;
  const x = (b.lng - a.lng) * rad * Math.cos(((a.lat + b.lat) / 2) * rad);
  const y = (b.lat - a.lat) * rad;
  return Math.sqrt(x * x + y * y) * 6371;
}
