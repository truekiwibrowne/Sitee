// Shop items (docs/PLAN.md item 16, mocked up in docs/mockups/website.html). Nothing is on sale yet:
// no checkout, prices or shop terms until the payment provider is decided.
import { ART as CHAR, FACE, type CharacterKey } from './characters';

const cg = (k: CharacterKey, x: number, y: number, s: number) => `<g transform="translate(${x} ${y}) scale(${s})">${CHAR[k]}${FACE}</g>`;
export const CATS: [string, string][] = [['all', 'All'], ['stickers', 'Stickers'], ['desk', 'Desk'], ['signs', 'Signs'], ['tools', 'Tools'], ['company', 'For companies']];
export const CATNAME: Record<string, string> = Object.fromEntries(CATS);
const sticker = (k: CharacterKey, x: number, y: number, r: number, s = 0.42) => `<g transform="rotate(${r} ${x + 25} ${y + 25})"><circle cx="${x + 25}" cy="${y + 25}" r="30" fill="#fff" stroke="#E2D9C6" stroke-width="3"/>${cg(k, x, y, s)}</g>`;
const phone = (x: number, y: number, w = 34, h = 62, r = 0) => `<g transform="rotate(${r} ${x + w / 2} ${y + h / 2})"><rect x="${x}" y="${y}" width="${w}" height="${h}" rx="7" fill="#24324A"/><rect x="${x + 3}" y="${y + 5}" width="${w - 6}" height="${h - 12}" rx="3" fill="#8EC9F2"/><path d="M${x + 8} ${y + 20}h${w - 16}M${x + 8} ${y + 28}h${w - 22}" stroke="#fff" stroke-width="3" stroke-linecap="round"/></g>`;
interface Sign { bg?: string; band?: string; bandText?: string; text: string[]; symbol?: string; k?: CharacterKey; tc?: string }
const sign = ({ bg = '#fff', band, bandText, text, symbol = '', k, tc = '#24324A' }: Sign) => `
  <rect x="22" y="10" width="116" height="100" rx="6" fill="${bg}" stroke="#24324A" stroke-width="3"/>
  ${band ? `<rect x="22" y="10" width="116" height="22" rx="6" fill="${band}"/><rect x="22" y="24" width="116" height="8" fill="${band}"/><text x="80" y="26" text-anchor="middle" font-size="12" font-weight="900" fill="#fff" font-family="Nunito">${bandText}</text>` : ''}
  ${symbol}
  ${text.map((t, i) => `<text x="${k ? 66 : 80}" y="${band ? 86 + i * 12 : 80 + i * 12}" text-anchor="middle" font-size="10.5" font-weight="900" fill="${tc}" font-family="Nunito">${t}</text>`).join('')}
  ${k ? cg(k, 104, 66, 0.3) : ''}`;
export const PRODUCT_ART: Record<string, string> = {
  hardhat: `${sticker('brix', 14, 14, -10)}${sticker('cona', 58, 8, 6)}${sticker('mixa', 100, 18, 12)}${sticker('lev', 34, 58, 4)}${sticker('tapey', 80, 60, -8)}`,
  tiers: [['#C98A55', 'B'], ['#AEB7C2', 'S'], ['#E8B21E', 'G'], ['#5CC9D9', 'D']].map(([c, l], i) => `<g transform="translate(${18 + i * 32} ${30 + (i % 2) * 14})"><path d="M14 0l14 8v16l-14 8-14-8V8z" fill="${c}" stroke="#24324A" stroke-width="3"/><text x="14" y="21" text-anchor="middle" font-size="13" font-weight="900" fill="#fff" font-family="Nunito">${l}</text></g>`).join('') + `<text x="80" y="104" text-anchor="middle" font-size="11" font-weight="900" fill="#5A6478" font-family="Nunito">Bronze to Diamond 2026</text>`,
  brixPhone: `${phone(84, 6, 36, 66, 8)}<path d="M42 30l-4-16M52 28l2-18M62 30l6-14" stroke="#24324A" stroke-width="4" stroke-linecap="round"/><path d="M38 14l-2-6M54 10l1-6M68 16l3-5" stroke="#FF7A59" stroke-width="5" stroke-linecap="round"/>${cg('brix', 12, 18, 0.82)}`,
  levStand: `${phone(62, 2, 36, 60, -6)}${cg('lev', 18, 18, 1.0)}`,
  diggaCards: `<rect x="44" y="18" width="40" height="26" rx="3" fill="#fff" stroke="#24324A" stroke-width="2.5" transform="rotate(-8 64 31)"/><rect x="60" y="16" width="40" height="26" rx="3" fill="#fff" stroke="#24324A" stroke-width="2.5" transform="rotate(6 80 29)"/><path d="M70 26h18M70 32h12" stroke="#2BB3A3" stroke-width="3" stroke-linecap="round"/>${cg('digga', 26, 22, 0.86)}`,
  conaStatus: `${cg('cona', 22, 4, 0.92)}<g transform="rotate(-6 128 50)"><rect x="104" y="34" width="50" height="30" rx="6" fill="#fff" stroke="#24324A" stroke-width="3"/><text x="129" y="47" text-anchor="middle" font-size="9" font-weight="900" fill="#24324A" font-family="Nunito">ON SITE</text><text x="129" y="58" text-anchor="middle" font-size="7" font-weight="800" fill="#5A6478" font-family="Nunito">back at 2</text></g>`,
  mixaTidy: `<path d="M64 30l-6-22M76 28l2-24M88 30l8-20" stroke="#24324A" stroke-width="4" stroke-linecap="round"/><path d="M58 8l-1-5M78 4v-4M96 10l2-5" stroke="#FFC93C" stroke-width="5" stroke-linecap="round"/>${cg('mixa', 22, 10, 0.92)}`,
  signHat: sign({ text: ['HARD HATS MUST', 'BE WORN'], k: 'brix', symbol: `<circle cx="66" cy="44" r="24" fill="#0B5CAD"/><path d="M50 50a16 13 0 0 1 32 0z" fill="#fff"/><rect x="46" y="49" width="40" height="6" rx="3" fill="#fff"/>` }),
  signOffice: `<rect x="10" y="30" width="140" height="56" rx="8" fill="#0E7A45" stroke="#24324A" stroke-width="3"/><text x="56" y="56" text-anchor="middle" font-size="13" font-weight="900" fill="#fff" font-family="Nunito">SITE OFFICE</text><text x="56" y="72" text-anchor="middle" font-size="10" font-weight="800" fill="#D9F2E3" font-family="Nunito">sign in here</text><path d="M108 58h22m-9-10l10 10-10 10" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>${cg('cona', 116, 64, 0.32)}`,
  signHold: sign({ band: '#24324A', bandText: 'HOLD POINT', text: ['WAIT FOR', 'SIGN-OFF'], k: 'lev', bg: '#FFE08A', symbol: `<rect x="44" y="40" width="44" height="26" rx="4" fill="#fff" stroke="#24324A" stroke-width="3"/><path d="M54 54l6 6 12-12" fill="none" stroke="#17766C" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>` }),
  signTalk: sign({ band: '#0E7A45', bandText: 'MEETING POINT', text: ['TOOLBOX TALK', '7:00 AM HERE'], k: 'plank', symbol: `<circle cx="56" cy="50" r="7" fill="#0E7A45"/><circle cx="76" cy="50" r="7" fill="#0E7A45"/><path d="M46 70q10-14 20 0M66 70q10-14 20 0" fill="#0E7A45"/>` }),
  tape: `<rect x="96" y="80" width="56" height="12" rx="2" fill="#FFF1B8" stroke="#24324A" stroke-width="3"/><path d="M104 80v6M112 80v4M120 80v6M128 80v4M136 80v6M144 80v4" stroke="#24324A" stroke-width="2"/>${cg('tapey', 18, 6, 0.9)}`,
  driver: `<g transform="rotate(-24 80 60)"><rect x="18" y="46" width="64" height="28" rx="12" fill="#5BA7E8" stroke="#24324A" stroke-width="3"/><path d="M30 50v20M42 50v20M54 50v20" stroke="#3C82C4" stroke-width="3"/><rect x="82" y="55" width="50" height="10" rx="3" fill="#AEB7C2" stroke="#24324A" stroke-width="3"/><path d="M132 56l12 4-12 4z" fill="#5A6478" stroke="#24324A" stroke-width="2"/></g>${cg('bolt', 4, 56, 0.46)}`,
  level: `${cg('lev', 10, 18, 1.18)}<path d="M18 94h124" stroke="#24324A" stroke-width="3" opacity=".25"/>`,
  pencil: `<g transform="rotate(-18 110 60)"><rect x="80" y="54" width="62" height="12" rx="2" fill="#FF7A59" stroke="#24324A" stroke-width="3"/><path d="M142 54l14 6-14 6z" fill="#E3B072" stroke="#24324A" stroke-width="2.5"/></g>${cg('plank', 8, 14, 0.82)}`,
  trophy: `<rect x="44" y="92" width="72" height="18" rx="4" fill="#24324A"/><rect x="54" y="96" width="52" height="9" rx="2" fill="#FFC93C"/><text x="80" y="103.5" text-anchor="middle" font-size="7" font-weight="900" fill="#24324A" font-family="Nunito">DIAMOND · MARCH</text><rect x="52" y="80" width="56" height="14" rx="3" fill="#5CC9D9" stroke="#24324A" stroke-width="3"/>${cg('brix', 44, 2, 0.62)}`,
  pack: `<rect x="26" y="46" width="108" height="62" rx="8" fill="#E3B072" stroke="#24324A" stroke-width="3"/><path d="M26 62h108" stroke="#B9824A" stroke-width="3"/><rect x="36" y="14" width="40" height="40" rx="4" fill="#fff" stroke="#24324A" stroke-width="3" transform="rotate(-8 56 34)"/><circle cx="56" cy="32" r="11" fill="#0B5CAD" transform="rotate(-8 56 34)"/><rect x="74" y="20" width="44" height="30" rx="4" fill="#0E7A45" stroke="#24324A" stroke-width="3" transform="rotate(6 96 35)"/>${sticker('brix', 82, 60, 0, 0.36)}<text x="56" y="92" text-anchor="middle" font-size="11" font-weight="900" fill="#24324A" font-family="Nunito">NEW SITE</text>`,
};
export interface Product { cat: string; art: string; bg: string; name: string; note: string; feature?: boolean; tag?: string }
export const PRODUCTS: Product[] = [
  { cat: 'stickers', art: 'hardhat', bg: '#E8F7F4', name: 'Hard-hat sticker pack', note: 'All ten characters. Reflective, weatherproof, sized for a hard hat.', feature: true },
  { cat: 'stickers', art: 'tiers', bg: '#FFF7E8', name: 'Leaderboard tier stickers', note: 'Bronze, Silver, Gold and Diamond, dated by year. Wear what you reached.', tag: 'Idea' },
  { cat: 'desk', art: 'brixPhone', bg: '#FFF1E0', name: 'Brix phone and pen holder', note: 'A perforated brick: pens in the holes, phone in the slot at the back.', feature: true, tag: 'Pre-order' },
  { cat: 'desk', art: 'levStand', bg: '#E6F1FB', name: 'Lev phone and tablet stand', note: 'Holds a phone or tablet upright, with a working bubble to level it.' },
  { cat: 'desk', art: 'diggaCards', bg: '#FFF7E8', name: 'Digga card and clip scoop', note: 'Business cards in the bucket, clips and SD cards in the tray.' },
  { cat: 'desk', art: 'conaStatus', bg: '#FFEDE6', name: 'Cona desk status cone', note: 'Write-on tag: “On site, back at 2” or “In a meeting”.' },
  { cat: 'desk', art: 'mixaTidy', bg: '#E8F7F4', name: 'Mixa spinning desk tidy', note: 'The drum turns. Pens, markers and a ruler stand in the opening.' },
  { cat: 'signs', art: 'signHat', bg: '#EEF2F6', name: 'Hard hats must be worn', note: 'Mandatory sign to the standard, with Brix beside it. Logo optional.', feature: true },
  { cat: 'signs', art: 'signOffice', bg: '#EEF2F6', name: 'Site office this way', note: 'Directional sign, left or right arrow, with Cona. Add your company logo.' },
  { cat: 'signs', art: 'signHold', bg: '#EEF2F6', name: 'Hold point: wait for sign-off', note: 'For pours and inspections, with Lev. Matches the hold points in the app.' },
  { cat: 'signs', art: 'signTalk', bg: '#EEF2F6', name: 'Toolbox talk meeting point', note: 'Write-on time. Plank keeps everyone on time.' },
  { cat: 'tools', art: 'tape', bg: '#FFF7E8', name: 'Tapey tape measure', note: '5 m or 8 m, metric, belt clip and a magnetic hook.', feature: true },
  { cat: 'tools', art: 'driver', bg: '#E6F1FB', name: 'Bolt multi-bit screwdriver', note: 'Ratchet handle with 12 bits stored inside. Nut-shaped end cap.' },
  { cat: 'tools', art: 'level', bg: '#E6F1FB', name: 'Lev 300 mm spirit level', note: 'Aluminium, magnetic base, three vials. Fits a toolbelt.' },
  { cat: 'tools', art: 'pencil', bg: '#FFF1E0', name: 'Plank pencils and rule', note: 'Carpenter’s pencils and a folding rule in Plank’s colours.' },
  { cat: 'company', art: 'trophy', bg: '#E8F8FA', name: 'Diamond final trophy', note: 'Brix on a plinth, engraved with the winner and month. One a month.' },
  { cat: 'company', art: 'pack', bg: '#FFF7E8', name: 'New site pack', note: 'Site office, hard hats and hold point signs, plus stickers for 20.' },
];
