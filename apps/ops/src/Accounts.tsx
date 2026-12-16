import { useEffect, useState } from 'react';
import { collection, onSnapshot, orderBy, query } from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { SERVICE_FIELD_LABEL, SERVICES_PATH, STARTER_SERVICES, secretInFields, serviceFieldsSchema, type ServiceEntry, type ServiceFields, type StaffServiceInput } from '@site-streak/shared';
import { db, functions } from './firebase';
import { field, ghost, link, primary, when } from './ui';

// Accounts (docs/BACK_OF_HOUSE.md): every outside service Site Streak runs on, with the login
// used for each. Read live from ops/services/list; changes go through the staffService Cloud
// Function. Never passwords, keys, tokens or recovery codes.

type Row = ServiceEntry & { id: string };

/** Starters not on the list yet (by their fixed ids), e.g. ones added to the code later. */
const missing = (rows: Row[]) => STARTER_SERVICES.filter((s) => !rows.some((r) => r.id === s.id));

const EMPTY: ServiceFields = { service: '', usedFor: '', signIn: '', consoleUrl: '', plan: '', renews: '', twoFactor: '', notes: '' };

const call = (input: StaffServiceInput) => httpsCallable<StaffServiceInput, unknown>(functions, 'staffService')(input);

/** "12 Mar 2027", and whether it's within 30 days (or past). */
function renewal(iso: string) {
  if (!iso) return null;
  const at = new Date(`${iso}T00:00:00`);
  const days = (at.getTime() - Date.now()) / 86_400_000;
  return { text: at.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }), soon: days < 30 };
}

function useServices() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(
    () =>
      onSnapshot(
        query(collection(db, SERVICES_PATH), orderBy('service')),
        (snap) => setRows(snap.docs.map((d) => ({ ...(d.data() as ServiceEntry), id: d.id }))),
        (err) => setError(err.message),
      ),
    [],
  );
  return { rows, error };
}

const FIELDS: { key: keyof ServiceFields; long?: boolean; hint?: string; type?: string }[] = [
  { key: 'service' },
  { key: 'usedFor', long: true },
  { key: 'signIn', hint: 'The username or email only. Never the password.' },
  { key: 'consoleUrl', hint: 'https://…' },
  { key: 'plan', hint: 'e.g. Free, US$99 a year' },
  { key: 'renews', type: 'date' },
  { key: 'twoFactor', long: true, hint: 'e.g. authenticator app on my phone; recovery codes in the password manager. Not the codes themselves.' },
  { key: 'notes', long: true },
];

function Editor({ row, onDone }: { row: Row | null; onDone: () => void }) {
  const [form, setForm] = useState<ServiceFields>(row ? { ...EMPTY, ...Object.fromEntries(Object.keys(EMPTY).map((k) => [k, row[k as keyof ServiceFields] ?? ''])) } : EMPTY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (input: StaffServiceInput) => {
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

  const save = () => {
    const parsed = serviceFieldsSchema.safeParse(form);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      return setError(`${SERVICE_FIELD_LABEL[issue?.path[0] as keyof ServiceFields] ?? 'A field'}: ${issue?.message ?? 'not right'}.`);
    }
    // The function checks this too; asking here first saves a round trip.
    const secret = secretInFields(parsed.data);
    if (secret) return setError(`“${SERVICE_FIELD_LABEL[secret.field]}” looks like it holds ${secret.what}. Don’t store passwords, keys, tokens or recovery codes here.`);
    void run({ action: 'save', id: row?.id, fields: parsed.data });
  };

  return (
    <form
      className="mt-4 flex max-w-2xl flex-col gap-2 border border-line p-3"
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <h3 className="font-semibold">{row ? `Edit ${row.service}` : 'Add a service'}</h3>
      {FIELDS.map((f) => (
        <label key={f.key} className="flex flex-col gap-0.5">
          <span className="text-muted">{SERVICE_FIELD_LABEL[f.key]}</span>
          {f.long ? (
            <textarea rows={2} className="border border-line bg-white px-1.5 py-1" value={form[f.key]} placeholder={f.hint} onChange={(e) => setForm({ ...form, [f.key]: e.target.value })} />
          ) : (
            <input
              type={f.type ?? 'text'}
              className={field}
              value={form[f.key]}
              placeholder={f.hint}
              autoComplete="off"
              onChange={(e) => setForm({ ...form, [f.key]: e.target.value })}
            />
          )}
        </label>
      ))}
      {error && <p className="text-bad">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={busy}>
          {busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" className={ghost} disabled={busy} onClick={onDone}>
          Cancel
        </button>
        {row && (
          <button
            type="button"
            className={`${ghost} ml-auto text-bad`}
            disabled={busy}
            onClick={() => window.confirm(`Remove ${row.service} from the list?`) && void run({ action: 'delete', id: row.id })}
          >
            Remove
          </button>
        )}
      </div>
    </form>
  );
}

export function AccountsPage() {
  const { rows, error } = useServices();
  const [editing, setEditing] = useState<Row | 'new' | null>(null);
  const [adding, setAdding] = useState<string | null>(null);

  const addStarters = () => {
    setAdding('Adding…');
    call({ action: 'addStarters' }).then(
      () => setAdding(null),
      (err: Error) => setAdding(err.message),
    );
  };

  return (
    <div className="max-w-6xl">
      <h2 className="text-base font-semibold">Accounts</h2>
      <p className="max-w-prose text-muted">Every outside service Site Streak runs on, and the username or email you sign in with, so you remember which login goes where.</p>
      <p className="mt-2 max-w-prose border border-line bg-faint p-2">
        <b>Never put passwords, API keys, tokens or recovery codes here.</b> Keep them in a password manager. Anything that looks like one is turned away.
      </p>

      <div className="mt-3 flex gap-2">
        <button type="button" className={primary} onClick={() => setEditing('new')}>
          Add a service
        </button>
        {rows && missing(rows).length > 0 && (
          <button type="button" className={ghost} onClick={addStarters} disabled={adding === 'Adding…'}>
            {rows.length === 0 ? `Add the starter list (${STARTER_SERVICES.length} services)` : `Add the missing starters: ${missing(rows).map((s) => s.fields.service).join(', ')}`}
          </button>
        )}
      </div>
      {adding && adding !== 'Adding…' && <p className="mt-2 text-bad">{adding}</p>}

      {editing && <Editor key={editing === 'new' ? 'new' : editing.id} row={editing === 'new' ? null : editing} onDone={() => setEditing(null)} />}

      {error ? (
        <p className="mt-4 text-bad">{error}</p>
      ) : !rows ? (
        <p className="mt-4 text-muted">Loading…</p>
      ) : rows.length === 0 ? (
        <p className="mt-4 text-muted">No services listed yet.</p>
      ) : (
        <table className="mt-4 w-full border-collapse">
          <thead>
            <tr className="border-b border-line text-left text-muted">
              <th className="py-1.5 pr-4 font-normal">Service</th>
              <th className="py-1.5 pr-4 font-normal">Used for</th>
              <th className="py-1.5 pr-4 font-normal">Sign in with</th>
              <th className="py-1.5 pr-4 font-normal">Plan or cost</th>
              <th className="py-1.5 pr-4 font-normal">Renews</th>
              <th className="py-1.5 pr-4 font-normal">Two-factor and recovery</th>
              <th className="py-1.5 pr-4 font-normal">Notes</th>
              <th className="py-1.5 font-normal" />
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const renews = renewal(r.renews);
              return (
                <tr key={r.id} className="border-b border-line align-top">
                  <td className="py-1.5 pr-4">
                    {r.consoleUrl ? (
                      <a className={link} href={r.consoleUrl} target="_blank" rel="noreferrer noopener">
                        {r.service}
                      </a>
                    ) : (
                      r.service
                    )}
                    <div className="text-xs text-muted" title={`Changed ${when(r.updatedAt.toMillis())}`}>
                      Changed {when(r.updatedAt.toMillis())}
                    </div>
                  </td>
                  <td className="max-w-xs py-1.5 pr-4">{r.usedFor}</td>
                  <td className="py-1.5 pr-4 [overflow-wrap:anywhere]">{r.signIn || <span className="whitespace-nowrap text-bad">Not filled in</span>}</td>
                  <td className="py-1.5 pr-4">{r.plan}</td>
                  <td className={`py-1.5 pr-4 whitespace-nowrap ${renews?.soon ? 'font-semibold text-bad' : ''}`}>{renews?.text}</td>
                  <td className="max-w-xs py-1.5 pr-4">{r.twoFactor}</td>
                  <td className="max-w-xs py-1.5 pr-4 whitespace-pre-wrap">{r.notes}</td>
                  <td className="py-1.5">
                    <button type="button" className={link} onClick={() => setEditing(r)}>
                      Edit
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
