import { useDateOrder } from '../lib/dates';

// Our own date picker: day, month and year drop-downs in the person's date order (lib/dates.ts).
// The phone's own picker follows the phone's language, not the Site Streak setting.

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const pad = (n: number) => String(n).padStart(2, '0');
const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const partsOf = (day: string) => day.split('-').map(Number) as [number, number, number];
const thisYear = () => new Date().getFullYear();
const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const selectClass =
  'min-h-12 w-full min-w-0 rounded-btn border-2 border-card-line bg-white px-2 text-lg font-bold text-ink focus:border-yellow focus:outline-none';

type Props = {
  label: string;
  /** "YYYY-MM-DD", or "" when nothing is picked (only with `optional`). */
  value: string;
  onChange: (day: string) => void;
  min?: string;
  max?: string;
  /** Can be left blank: each drop-down gets a "–" that clears it. */
  optional?: boolean;
  className?: string;
};

export function DateField({ label, value, onChange, min, max, optional = false, className = '' }: Props) {
  const order = useDateOrder();
  const [y, m, d] = value ? partsOf(value) : [0, 0, 0];

  function change(part: 'y' | 'm' | 'd', raw: string) {
    if (raw === '') return onChange('');
    // Blank so far: start from the earliest allowed day (or today) and change this part.
    const base = value || (min && min > todayIso() ? min : todayIso());
    let [ny, nm, nd] = partsOf(base);
    if (part === 'y') ny = Number(raw);
    if (part === 'm') nm = Number(raw);
    if (part === 'd') nd = Number(raw);
    const build = (yr: number) => `${yr}-${pad(nm)}-${pad(Math.min(nd, daysIn(yr, nm)))}`; // 31 Feb becomes 28 (or 29) Feb.
    let next = build(ny);
    // A month or day already gone this year (before the earliest allowed day) means next year's.
    if (min && next < min && part !== 'y' && build(ny + 1) >= min) next = build(ny + 1);
    if (min && next < min) next = min;
    if (max && next > max) next = max;
    onChange(next);
  }

  const firstYear = Math.min(min ? partsOf(min)[0] : thisYear() - 2, y || Infinity);
  const lastYear = Math.max(max ? partsOf(max)[0] : thisYear() + 5, y || 0);
  const years = Array.from({ length: lastYear - firstYear + 1 }, (_, i) => firstYear + i);
  const blank = optional ? [<option key="blank" value="">–</option>] : [];

  const day = (
    <select key="d" aria-label={`${label}: day`} className={selectClass} value={d || ''} onChange={(e) => change('d', e.target.value)}>
      {blank}
      {Array.from({ length: y ? daysIn(y, m) : 31 }, (_, i) => (
        <option key={i + 1} value={i + 1}>
          {i + 1}
        </option>
      ))}
    </select>
  );
  const month = (
    <select key="m" aria-label={`${label}: month`} className={selectClass} value={m || ''} onChange={(e) => change('m', e.target.value)}>
      {blank}
      {MONTHS.map((name, i) => (
        <option key={name} value={i + 1}>
          {name}
        </option>
      ))}
    </select>
  );
  const year = (
    <select key="y" aria-label={`${label}: year`} className={selectClass} value={y || ''} onChange={(e) => change('y', e.target.value)}>
      {blank}
      {years.map((yr) => (
        <option key={yr} value={yr}>
          {yr}
        </option>
      ))}
    </select>
  );

  return (
    <fieldset className={`flex min-w-0 flex-col gap-1.5 text-sm ${className}`}>
      <legend className="mb-1.5">{label}</legend>
      <div className="grid grid-cols-[1fr_1.3fr_1.4fr] gap-1.5">{order === 'mdy' ? [month, day, year] : [day, month, year]}</div>
    </fieldset>
  );
}
