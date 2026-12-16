import { useEffect, useState, type ReactNode } from 'react';
import { collection, doc, onSnapshot, orderBy, query, type Timestamp } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import {
  budgetFieldsSchema,
  budgetSummary,
  COST_BUDGET_PATH,
  COST_CATEGORIES,
  COST_CATEGORY_LABEL,
  COST_EVERY,
  COST_FIELD_LABEL,
  costFieldsSchema,
  COSTS_PATH,
  CURRENCIES,
  CURRENCY_SIGN,
  DEFAULT_BUDGET,
  moneySecretInFields,
  SERVICES_PATH,
  STARTER_SERVICES,
  STARTER_COSTS,
  upcomingPayments,
  type BudgetFields,
  type CostCategory,
  type CostFields,
  type Currency,
  type PeriodTotals,
  type StaffCostInput,
} from '@site-streak/shared';
import { db, functions } from './firebase';
import { field, ghost, link, primary, when } from './ui';

// Costs (docs/BACK_OF_HOUSE.md section 7): what Site Streak costs to run, against the launch and
// first-year budgets, in NZ$. Read live from ops/costs and ops/costs/list; changes go through
// the staffCost Cloud Function. Never card numbers or bank details.

type Cost = { id: string; fields: CostFields; updatedAt: Timestamp | null };

const call = (input: StaffCostInput) => httpsCallable<StaffCostInput, unknown>(functions, 'staffCost')(input);

const EVERY_LABEL: Record<CostFields['every'], string> = { once: 'Once', monthly: 'Monthly', yearly: 'Yearly' };

const nzd = (n: number) => `NZ$${n.toLocaleString('en-NZ', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const money = (n: number, c: Currency) => `${CURRENCY_SIGN[c]}${n.toLocaleString('en-NZ', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 })}`;
/** "22 Dec 2026". */
const day = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
/** Today here, "YYYY-MM-DD". */
const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

function useCosts() {
  const [costs, setCosts] = useState<Cost[] | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [budget, setBudget] = useState<BudgetFields>(DEFAULT_BUDGET);
  const [services, setServices] = useState<{ id: string; service: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const off = [
      onSnapshot(
        query(collection(db, COSTS_PATH), orderBy('date')),
        (snap) => {
          const rows: Cost[] = [];
          let bad = 0;
          for (const d of snap.docs) {
            const parsed = costFieldsSchema.safeParse(d.data());
            if (parsed.success) rows.push({ id: d.id, fields: parsed.data, updatedAt: (d.get('updatedAt') as Timestamp | undefined) ?? null });
            else bad++;
          }
          setCosts(rows);
          setSkipped(bad);
        },
        (err) => setError(err.message),
      ),
      onSnapshot(
        doc(db, COST_BUDGET_PATH),
        (snap) => {
          const parsed = budgetFieldsSchema.safeParse(snap.data() ?? {});
          setBudget(parsed.success ? parsed.data : DEFAULT_BUDGET);
        },
        (err) => setError(err.message),
      ),
      onSnapshot(
        query(collection(db, SERVICES_PATH), orderBy('service')),
        (snap) => setServices(snap.docs.map((d) => ({ id: d.id, service: String(d.get('service') ?? d.id) }))),
        () => setServices([]),
      ),
    ];
    return () => off.forEach((f) => f());
  }, []);
  return { costs, skipped, budget, services, error };
}

/** A form's busy and error state around a staffCost call. */
function useRun(onDone: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (input: StaffCostInput) => {
    setBusy(true);
    setError(null);
    try {
      await call(input);
      onDone();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Couldn’t save.');
      setBusy(false);
    }
  };
  return { busy, error, setError, run };
}

/** "" for blank, else the number typed (NaN when it isn't one, which the schema turns away). */
const numberOrNull = (v: string) => (v.trim() === '' ? null : Number(v.replace(/,/g, '')));
const shown = (n: number | null) => (n === null ? '' : String(n));

type CostForm = Omit<CostFields, 'amount' | 'chargedNzd'> & { amount: string; chargedNzd: string };

const NEW_COST: CostForm = { what: '', serviceId: '', category: 'other', amount: '', currency: 'NZD', every: 'once', date: '', ends: '', paidThrough: '', chargedNzd: '', notes: '' };

function Label({ name, hint, children }: { name: string; hint?: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-0.5">
      <span className="text-muted">{name}</span>
      {children}
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

function CostEditor({ cost, paidTo, services, onDone }: { cost: Cost | null; paidTo?: string; services: { id: string; service: string }[]; onDone: () => void }) {
  const start: CostForm = cost ? { ...cost.fields, amount: shown(cost.fields.amount), chargedNzd: shown(cost.fields.chargedNzd) } : { ...NEW_COST, date: today() };
  const [form, setForm] = useState<CostForm>(paidTo ? { ...start, paidThrough: paidTo } : start);
  const { busy, error, setError, run } = useRun(onDone);
  const set = <K extends keyof CostForm>(k: K, v: CostForm[K]) => setForm({ ...form, [k]: v });

  const save = () => {
    const parsed = costFieldsSchema.safeParse({ ...form, amount: numberOrNull(form.amount), chargedNzd: numberOrNull(form.chargedNzd), ends: form.every === 'once' ? '' : form.ends });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return setError(`${COST_FIELD_LABEL[issue?.path[0] as keyof CostFields] ?? 'A field'}: ${issue?.message ?? 'not right'}.`);
    }
    // The function checks this too; asking here first saves a round trip.
    const secret = moneySecretInFields(parsed.data);
    if (secret) return setError(`“${COST_FIELD_LABEL[secret.field]}” looks like it holds ${secret.what}. Don’t store card, bank or login details here.`);
    void run({ action: 'save', id: cost?.id, fields: parsed.data });
  };

  return (
    <form
      className="mt-4 flex max-w-2xl flex-col gap-2 border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3 className="font-semibold">{cost ? `Edit ${cost.fields.what}` : 'Add a cost'}</h3>
      <Label name="What">
        <input className={field} value={form.what} onChange={(e) => set('what', e.target.value)} autoComplete="off" />
      </Label>
      <div className="grid grid-cols-2 gap-2">
        <Label name="Account" hint="The service on the Accounts page, if any.">
          <select className={field} value={form.serviceId} onChange={(e) => set('serviceId', e.target.value)}>
            <option value="">None</option>
            {services.map((s) => (
              <option key={s.id} value={s.id}>
                {s.service}
              </option>
            ))}
            {form.serviceId && !services.some((s) => s.id === form.serviceId) && <option value={form.serviceId}>{STARTER_SERVICES.find((x) => x.id === form.serviceId)?.fields.service ?? form.serviceId} (not on Accounts yet)</option>}
          </select>
        </Label>
        <Label name="Category">
          <select className={field} value={form.category} onChange={(e) => set('category', e.target.value as CostCategory)}>
            {COST_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {COST_CATEGORY_LABEL[c]}
              </option>
            ))}
          </select>
        </Label>
        <Label name="Amount each time" hint="Blank while it’s still to check.">
          <input className={field} inputMode="decimal" value={form.amount} onChange={(e) => set('amount', e.target.value)} autoComplete="off" />
        </Label>
        <Label name="Currency">
          <select className={field} value={form.currency} onChange={(e) => set('currency', e.target.value as Currency)}>
            {CURRENCIES.map((c) => (
              <option key={c} value={c}>
                {c} ({CURRENCY_SIGN[c]})
              </option>
            ))}
          </select>
        </Label>
        <Label name="How often">
          <select className={field} value={form.every} onChange={(e) => set('every', e.target.value as CostFields['every'])}>
            {COST_EVERY.map((e) => (
              <option key={e} value={e}>
                {EVERY_LABEL[e]}
              </option>
            ))}
          </select>
        </Label>
        <Label name={form.every === 'once' ? 'Date' : 'First payment'} hint={form.every === 'once' ? undefined : 'Repeats on the same day.'}>
          <input type="date" className={field} value={form.date} onChange={(e) => set('date', e.target.value)} />
        </Label>
        {form.every !== 'once' && (
          <Label name="Ends" hint="The last payment, e.g. when cancelled. Blank: carries on.">
            <input type="date" className={field} value={form.ends} onChange={(e) => set('ends', e.target.value)} />
          </Label>
        )}
        <Label name="Paid up to" hint="Payments on or before this date are paid.">
          <input type="date" className={field} value={form.paidThrough} onChange={(e) => set('paidThrough', e.target.value)} />
        </Label>
        <Label name="NZ$ charged each time" hint="From the card or bank statement, once paid.">
          <input className={field} inputMode="decimal" value={form.chargedNzd} onChange={(e) => set('chargedNzd', e.target.value)} autoComplete="off" />
        </Label>
      </div>
      <Label name="Notes" hint="Never card numbers or bank details.">
        <textarea rows={2} className="border border-line bg-white px-1.5 py-1" value={form.notes} onChange={(e) => set('notes', e.target.value)} />
      </Label>
      {error && <p className="text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={ghost} disabled={busy} onClick={onDone}>
          Cancel
        </button>
        {cost && (
          <button
            type="button"
            className={`${ghost} ml-auto text-bad`}
            disabled={busy}
            onClick={() => window.confirm(`Remove ${cost.fields.what}?`) && void run({ action: 'delete', id: cost.id })}
          >
            Remove
          </button>
        )}
      </div>
    </form>
  );
}

const OTHER_CURRENCIES = CURRENCIES.filter((c) => c !== 'NZD') as Exclude<Currency, 'NZD'>[];

function BudgetEditor({ budget, onDone }: { budget: BudgetFields; onDone: () => void }) {
  const [launch, setLaunch] = useState(shown(budget.launchBudgetNzd));
  const [year, setYear] = useState(shown(budget.yearBudgetNzd));
  const [launchDate, setLaunchDate] = useState(budget.launchDate);
  const [rates, setRates] = useState<Record<string, string>>(Object.fromEntries(OTHER_CURRENCIES.map((c) => [c, shown(budget.rates[c] ?? null)])));
  const { busy, error, setError, run } = useRun(onDone);

  const save = () => {
    const parsed = budgetFieldsSchema.safeParse({
      launchBudgetNzd: numberOrNull(launch),
      yearBudgetNzd: numberOrNull(year),
      launchDate,
      rates: Object.fromEntries(OTHER_CURRENCIES.filter((c) => rates[c]?.trim()).map((c) => [c, numberOrNull(rates[c]!)])),
    });
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const names: Record<string, string> = { launchBudgetNzd: 'Launch budget', yearBudgetNzd: 'First-year budget', launchDate: 'Launch date', rates: 'Exchange rate' };
      return setError(`${names[String(issue?.path[0])] ?? 'A field'}: ${issue?.message ?? 'not right'}.`);
    }
    void run({ action: 'saveBudget', fields: parsed.data });
  };

  return (
    <form
      className="mt-4 flex max-w-2xl flex-col gap-2 border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3 className="font-semibold">Budget</h3>
      <div className="grid grid-cols-3 gap-2">
        <Label name="Launch budget (NZ$)" hint="Everything up to and including launch.">
          <input className={field} inputMode="decimal" value={launch} onChange={(e) => setLaunch(e.target.value)} autoComplete="off" />
        </Label>
        <Label name="First-year budget (NZ$)" hint="The 12 months after launch.">
          <input className={field} inputMode="decimal" value={year} onChange={(e) => setYear(e.target.value)} autoComplete="off" />
        </Label>
        <Label name="Launch date">
          <input type="date" className={field} value={launchDate} onChange={(e) => setLaunchDate(e.target.value)} />
        </Label>
      </div>
      <p className="text-muted">Exchange rates, for costs not charged yet: NZ$ for one of each. Blank: those costs can’t be counted yet.</p>
      <div className="grid grid-cols-4 gap-2">
        {OTHER_CURRENCIES.map((c) => (
          <Label key={c} name={`1 ${CURRENCY_SIGN[c]} =`}>
            <input className={field} inputMode="decimal" value={rates[c] ?? ''} placeholder="NZ$" onChange={(e) => setRates({ ...rates, [c]: e.target.value })} autoComplete="off" />
          </Label>
        ))}
      </div>
      {error && <p className="text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={ghost} disabled={busy} onClick={onDone}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function Totals({ name, period }: { name: string; period: PeriodTotals }) {
  const over = period.leftNzd !== null && period.leftNzd < 0;
  return (
    <div className="border border-line p-3">
      <h3 className="font-semibold">{name}</h3>
      <p className="text-xs text-muted">{period.from === '2000-01-01' ? `Up to ${day(period.to)}` : `${day(period.from)} to ${day(period.to)}`}</p>
      <table className="mt-2">
        <tbody>
          <tr>
            <td className="pr-6 text-muted">Budget</td>
            <td className="text-right">{period.budgetNzd === null ? <span className="text-muted">Not set</span> : nzd(period.budgetNzd)}</td>
          </tr>
          <tr>
            <td className="pr-6 text-muted">Paid</td>
            <td className="text-right">{nzd(period.paidNzd)}</td>
          </tr>
          <tr>
            <td className="pr-6 text-muted">Planned</td>
            <td className="text-right">{nzd(period.plannedNzd)}</td>
          </tr>
          <tr className="border-t border-line">
            <td className="pr-6 font-semibold">{over ? 'Over by' : 'Left'}</td>
            <td className={`text-right font-semibold ${over ? 'text-bad' : ''}`}>{period.leftNzd === null ? '–' : nzd(Math.abs(period.leftNzd))}</td>
          </tr>
        </tbody>
      </table>
      {period.unknown > 0 && (
        <p className="mt-2 text-bad">
          {period.unknown} {period.unknown === 1 ? 'payment isn’t' : 'payments aren’t'} counted yet: no amount, or no exchange rate.
        </p>
      )}
    </div>
  );
}

type Editing = { kind: 'cost'; cost: Cost | null; paidTo?: string } | { kind: 'budget' } | null;

export function CostsPage() {
  const { costs, skipped, budget, services, error } = useCosts();
  const [editing, setEditing] = useState<Editing>(null);
  const [category, setCategory] = useState<CostCategory | ''>('');
  const [adding, setAdding] = useState<string | null>(null);

  // An Accounts entry by id; a starter's name when it isn't on Accounts yet.
  const serviceName = (id: string) => services.find((s) => s.id === id)?.service ?? STARTER_SERVICES.find((s) => s.id === id)?.fields.service ?? id;
  /** Why a payment can't be counted yet. */
  const notCounted = (costId: string) => {
    const c = costs?.find((x) => x.id === costId)?.fields;
    return !c || c.amount === null ? 'Amount to check' : `No ${CURRENCY_SIGN[c.currency]} rate set`;
  };
  const missing = costs ? STARTER_COSTS.filter((s) => !costs.some((c) => c.id === s.id)) : [];
  const addStarters = () => {
    setAdding('Adding…');
    call({ action: 'addStarters' }).then(
      () => setAdding(null),
      (err: Error) => setAdding(err.message),
    );
  };

  const summary = costs ? budgetSummary(costs, budget) : null;
  const upcoming = costs ? upcomingPayments(costs, budget, today()) : [];
  const shownCosts = costs?.filter((c) => !category || c.fields.category === category) ?? [];
  const editCost = (id: string, paidTo?: string) => {
    const cost = costs?.find((c) => c.id === id);
    if (cost) setEditing({ kind: 'cost', cost, paidTo });
  };

  return (
    <div className="max-w-6xl">
      <h2 className="text-base font-semibold">Costs</h2>
      <p className="max-w-prose text-muted">What Site Streak costs to run, against the launch budget and the first year’s, in NZ$. Costs in other currencies are counted at the NZ$ actually charged once paid, and at your exchange rate until then.</p>
      <p className="mt-2 max-w-prose border border-line bg-faint p-2">
        <b>Never put card numbers or bank details here.</b> Anything that looks like one is turned away.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <button type="button" className={primary} onClick={() => setEditing({ kind: 'cost', cost: null })}>
          Add a cost
        </button>
        <button type="button" className={ghost} onClick={() => setEditing({ kind: 'budget' })}>
          Set the budget
        </button>
        {costs && missing.length > 0 && (
          <button type="button" className={ghost} onClick={addStarters} disabled={adding === 'Adding…'}>
            {costs.length === 0 ? `Add the starter costs (${STARTER_COSTS.length})` : `Add the missing starter costs (${missing.length})`}
          </button>
        )}
      </div>
      {adding && adding !== 'Adding…' && <p className="mt-2 text-bad">{adding}</p>}

      {editing?.kind === 'cost' && (
        <CostEditor key={`${editing.cost?.id ?? 'new'}-${editing.paidTo ?? ''}`} cost={editing.cost} paidTo={editing.paidTo} services={services} onDone={() => setEditing(null)} />
      )}
      {editing?.kind === 'budget' && <BudgetEditor budget={budget} onDone={() => setEditing(null)} />}

      {error ? (
        <p className="mt-4 text-bad">{error}</p>
      ) : !costs || !summary ? (
        <p className="mt-4 text-muted">Loading…</p>
      ) : (
        <>
          <div className="mt-4 grid max-w-3xl grid-cols-2 gap-3">
            <Totals name="Launch" period={summary.launch} />
            <Totals name="First year" period={summary.firstYear} />
          </div>
          {Object.keys(budget.rates).length > 0 && (
            <p className="mt-2 text-xs text-muted">
              Rates: {OTHER_CURRENCIES.filter((c) => budget.rates[c]).map((c) => `${CURRENCY_SIGN[c]}1 = ${nzd(budget.rates[c]!)}`).join(' · ')}
            </p>
          )}

          <h3 className="mt-6 font-semibold">Coming up in the next 60 days</h3>
          {upcoming.length === 0 ? (
            <p className="text-muted">Nothing to pay.</p>
          ) : (
            <table className="mt-1 border-collapse">
              <tbody>
                {upcoming.map((p) => (
                  <tr key={`${p.costId}-${p.date}`} className="border-b border-line">
                    <td className="py-1.5 pr-4 whitespace-nowrap">{day(p.date)}</td>
                    <td className="py-1.5 pr-4">{p.what}</td>
                    <td className="py-1.5 pr-4 text-right whitespace-nowrap">{p.nzd === null ? <span className="text-bad">{notCounted(p.costId)}</span> : nzd(p.nzd)}</td>
                    <td className="py-1.5">
                      <button type="button" className={link} onClick={() => editCost(p.costId, p.date)}>
                        Mark paid
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          <div className="mt-6 flex items-center gap-3">
            <h3 className="font-semibold">All costs</h3>
            <select className={field} value={category} onChange={(e) => setCategory(e.target.value as CostCategory | '')} aria-label="Category">
              <option value="">Every category</option>
              {COST_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {COST_CATEGORY_LABEL[c]}
                </option>
              ))}
            </select>
          </div>
          {skipped > 0 && <p className="mt-1 text-bad">{skipped} saved {skipped === 1 ? 'cost couldn’t' : 'costs couldn’t'} be read and {skipped === 1 ? 'is' : 'are'} left out.</p>}
          {shownCosts.length === 0 ? (
            <p className="mt-2 text-muted">No costs yet.</p>
          ) : (
            <table className="mt-2 w-full border-collapse">
              <thead>
                <tr className="border-b border-line text-left text-muted">
                  <th className="py-1.5 pr-4 font-normal">What</th>
                  <th className="py-1.5 pr-4 font-normal">Category</th>
                  <th className="py-1.5 pr-4 font-normal">Amount</th>
                  <th className="py-1.5 pr-4 font-normal">How often</th>
                  <th className="py-1.5 pr-4 font-normal">Date</th>
                  <th className="py-1.5 pr-4 font-normal">Paid up to</th>
                  <th className="py-1.5 pr-4 font-normal">NZ$ charged</th>
                  <th className="py-1.5 pr-4 font-normal">Notes</th>
                  <th className="py-1.5 font-normal" />
                </tr>
              </thead>
              <tbody>
                {shownCosts.map(({ id, fields: c, updatedAt }) => (
                  <tr key={id} className="border-b border-line align-top">
                    <td className="py-1.5 pr-4">
                      {c.what}
                      {c.serviceId && <div className="text-xs text-muted">{serviceName(c.serviceId)}</div>}
                      {updatedAt && <div className="text-xs text-muted">Changed {when(updatedAt.toMillis())}</div>}
                    </td>
                    <td className="py-1.5 pr-4">{COST_CATEGORY_LABEL[c.category]}</td>
                    <td className="py-1.5 pr-4 whitespace-nowrap">{c.amount === null ? <span className="text-bad">To check</span> : money(c.amount, c.currency)}</td>
                    <td className="py-1.5 pr-4">{EVERY_LABEL[c.every]}</td>
                    <td className="py-1.5 pr-4 whitespace-nowrap">
                      {day(c.date)}
                      {c.ends && <div className="text-xs text-muted">Ends {day(c.ends)}</div>}
                    </td>
                    <td className="py-1.5 pr-4 whitespace-nowrap">{c.paidThrough ? day(c.paidThrough) : <span className="text-muted">Not paid</span>}</td>
                    <td className="py-1.5 pr-4 whitespace-nowrap">{c.chargedNzd === null ? '' : nzd(c.chargedNzd)}</td>
                    <td className="max-w-xs py-1.5 pr-4 whitespace-pre-wrap">{c.notes}</td>
                    <td className="py-1.5">
                      <button type="button" className={link} onClick={() => setEditing({ kind: 'cost', cost: { id, fields: c, updatedAt } })}>
                        Edit
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
    </div>
  );
}
