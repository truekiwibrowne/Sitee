import { useRef, useState, type FormEvent } from 'react';
import { collection, query, where } from 'firebase/firestore';
import {
  inviteSchema,
  projectSchema,
  ROLE_LABEL,
  ROLES,
  userSchema,
  zoneSchema,
  paths,
  type InviteRow,
  type PeopleLists,
  type Project,
  type Role,
  type Zone,
} from '@site-streak/shared';
import { db } from '../lib/firebase';
import { useQueryData } from '../data/useFirestore';
import { Avatar } from '../ui/Avatar';
import { Button } from '../ui/Button';
import { Check, ErrorNote, inputClass, TextField } from '../ui/Field';
import { Clip } from '../ui/Clip';
import { ShareInvite } from './ShareInvite';
import { cancelInvite, inviteBulk, inviteMember, messageOf, removeMember, updateMember, type EmailStatus } from './api';
import { downloadPeopleTemplate, readPeopleExcel } from './peopleExcel';
import { AiPromptHelp } from '../ui/AiPromptHelp';
import { ChevronIcon } from '../ui/Icons';
import { locale } from '../lib/dates';

// Admin: invite people (one at a time, or many from Excel) and set their role, projects and zones.

type Places = { projectIds: string[]; zoneIds: string[] };
type Named<T> = T & { id: string };

function RoleSelect({ value, onChange }: { value: Role; onChange: (r: Role) => void }) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      Role
      <select className={inputClass} value={value} onChange={(e) => onChange(e.target.value as Role)}>
        {ROLES.map((r) => (
          <option key={r} value={r}>
            {ROLE_LABEL[r]}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Projects with their zones as tick boxes. Ticking a zone also ticks its project. */
function PlacePicker({ projects, zones, value, onChange }: { projects: Named<Project>[]; zones: Named<Zone>[]; value: Places; onChange: (p: Places) => void }) {
  if (projects.length === 0) return <p className="text-sm text-muted">Add a project on the Company tab first.</p>;
  const toggle = (list: string[], id: string, on: boolean) => (on ? [...new Set([...list, id])] : list.filter((x) => x !== id));
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="mb-1 text-sm">Projects and zones</legend>
      {projects.map((p) => (
        <div key={p.id} className="rounded-btn border-2 border-card-line p-2">
          <Check
            checked={value.projectIds.includes(p.id)}
            onChange={(on) =>
              onChange({
                projectIds: toggle(value.projectIds, p.id, on),
                // Unticking a project unticks its zones.
                zoneIds: on ? value.zoneIds : value.zoneIds.filter((z) => zones.find((zz) => zz.id === z)?.projectId !== p.id),
              })
            }
          >
            {p.name}
          </Check>
          <div className="flex flex-col pl-7">
            {zones
              .filter((z) => z.projectId === p.id)
              .map((z) => (
                <Check
                  key={z.id}
                  checked={value.zoneIds.includes(z.id)}
                  onChange={(on) =>
                    onChange({
                      projectIds: on ? toggle(value.projectIds, p.id, true) : value.projectIds,
                      zoneIds: toggle(value.zoneIds, z.id, on),
                    })
                  }
                >
                  <span className="font-normal">{z.name}</span>
                </Check>
              ))}
          </div>
        </div>
      ))}
    </fieldset>
  );
}

/** What happened to an invite email, in words for the admin. */
function emailNote(status: EmailStatus, email: string) {
  if (status === 'sent') return `Invite emailed to ${email}. If it doesn’t turn up (check junk), use “Send invite” to share it another way.`;
  if (status === 'failed') return `We couldn’t email ${email}. Use “Send invite” to share it by WhatsApp or text instead.`;
  return `We couldn’t email the invite just now. Use “Send invite” to share it by WhatsApp or text instead.`;
}

function InviteForm({ projects, zones, onDone }: { projects: Named<Project>[]; zones: Named<Zone>[]; onDone: (note: string) => void }) {
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState<Role>('foreman');
  const [places, setPlaces] = useState<Places>({ projectIds: [], zoneIds: [] });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function send(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { data } = await inviteMember({ name: name.trim(), email: email.trim(), role, ...places });
      onDone(emailNote(data.emailed, data.email));
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void send(e)} className="flex flex-col gap-3 rounded-card border-2 border-yellow bg-white p-4">
      <TextField label="Name" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
      <TextField label="Email (they sign in with this)" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="off" />
      <RoleSelect value={role} onChange={setRole} />
      <PlacePicker projects={projects} zones={zones} value={places} onChange={setPlaces} />
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <Button type="submit" variant="ink" className="flex-1" disabled={busy || !name.trim() || !email.includes('@')}>
          {busy ? 'Sending…' : 'Send invite'}
        </Button>
        <Button variant="ghost" onClick={() => onDone('')}>
          Cancel
        </Button>
      </div>
      <p className="text-sm text-muted">We email them the invite. They sign up to Site Streak with this email, and they’re in.</p>
    </form>
  );
}

function EditMember({ uid, isMe, initial, projects, zones, onDone }: { uid: string; isMe: boolean; initial: { role: Role; admin: boolean } & Places; projects: Named<Project>[]; zones: Named<Zone>[]; onDone: () => void }) {
  const [role, setRole] = useState<Role>(initial.role);
  const [alsoAdmin, setAlsoAdmin] = useState(initial.admin);
  const [places, setPlaces] = useState<Places>({ projectIds: initial.projectIds, zoneIds: initial.zoneIds });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run(action: () => Promise<unknown>) {
    setBusy(true);
    setError('');
    try {
      await action();
      onDone();
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t-2 border-card-line pt-3">
      <RoleSelect value={role} onChange={setRole} />
      {role !== 'admin' && (
        <div>
          <Check checked={alsoAdmin} onChange={setAlsoAdmin}>
            Also company admin
          </Check>
          <p className="text-xs text-muted">
            {isMe
              ? 'You keep running the company and also get your own path, XP and streak for this role. Switch between “My work” and “Admin” at the top of the app.'
              : 'They do this role’s work and can also run the company: Company, Tasks, People and Settings.'}
          </p>
        </div>
      )}
      <PlacePicker projects={projects} zones={zones} value={places} onChange={setPlaces} />
      <ErrorNote>{error}</ErrorNote>
      <Button variant="ink" disabled={busy} onClick={() => void run(() => updateMember({ uid, role, admin: role !== 'admin' && alsoAdmin, ...places }))}>
        Save
      </Button>
      {!isMe && (
        <Button
          variant="ghost"
          disabled={busy}
          onClick={() => {
            if (window.confirm('Remove this person from your company? Their past reports stay.')) void run(() => removeMember({ uid }));
          }}
        >
          Remove from company
        </Button>
      )}
      <p className="text-xs text-muted">Role changes reach their phone within an hour, or straight away when they reopen the app.</p>
    </div>
  );
}

/** Under each invite in "Waiting to join": whether we emailed it. */
function InviteEmailStatus({ lastEmail }: { lastEmail: { status: EmailStatus; at: { toMillis(): number } } | undefined }) {
  if (!lastEmail) return <span className="block text-sm text-muted">Not emailed</span>;
  const when = new Date(lastEmail.at.toMillis()).toLocaleDateString(locale(), { day: 'numeric', month: 'short' });
  if (lastEmail.status === 'sent') return <span className="block text-sm text-muted">Emailed {when}</span>;
  return <span className="block text-sm font-bold text-coral-shadow">Email didn’t send ({when}): use Send invite</span>;
}

/** Download the People sheet, upload it filled in, check who'll be invited, invite them all. */
function BulkInvite({ lists }: { lists: PeopleLists }) {
  const fileInput = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<InviteRow[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setDone(null);
    const result = await readPeopleExcel(file, lists);
    if (fileInput.current) fileInput.current.value = '';
    setBusy(false);
    setProblems(result.problems);
    setRows(result.problems.length ? null : result.rows);
  }

  async function inviteAll() {
    if (!rows) return;
    setBusy(true);
    try {
      const { data } = await inviteBulk({ rows });
      if (data.problems.length) setProblems(data.problems);
      else {
        const notEmailed = data.invited - (data.emailed ?? 0);
        setDone(
          `Invited ${data.invited} ${data.invited === 1 ? 'person' : 'people'} and emailed ${notEmailed ? `${data.emailed ?? 0} of them` : data.invited === 1 ? 'them' : 'them all'}. They join when they sign up with the email you gave.` +
            (notEmailed ? ` ${notEmailed} couldn’t be emailed: send theirs from “Waiting to join”.` : ''),
        );
      }
      setRows(null);
    } catch (err) {
      setProblems([messageOf(err)]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
      <h2 className="text-lg font-black">Lots of people? Use Excel</h2>
      <p className="text-sm text-muted">One person per row: name, email, role, and their projects and zones. Everyone gets an invite at once.</p>
      <Button variant="ghost" caps={false} disabled={busy} onClick={() => void downloadPeopleTemplate(lists)}>
        Download the Excel template
      </Button>
      <AiPromptHelp kind="people" />
      <Button variant="ghost" caps={false} disabled={busy} onClick={() => fileInput.current?.click()}>
        {busy && !rows ? 'Reading…' : 'Upload the filled-in file'}
      </Button>
      <input
        ref={fileInput}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(e) => void read(e.target.files?.[0])}
      />
      {rows && (
        <div className="flex flex-col gap-2 rounded-btn bg-cream p-3">
          <p className="font-bold">
            Ready to invite {rows.length} {rows.length === 1 ? 'person' : 'people'}:
          </p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {rows.map((r) => (
              <li key={r.email}>
                <b>{r.name}</b> · {ROLE_LABEL[r.role]} · {r.email}
              </li>
            ))}
          </ul>
          <div className="flex gap-2">
            <Button variant="ink" className="flex-1" disabled={busy} onClick={() => void inviteAll()}>
              {busy ? 'Inviting…' : 'Invite them all'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setRows(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
      {done && (
        <p role="status" className="font-bold text-teal-shadow">
          {done}
        </p>
      )}
      {problems.length > 0 && (
        <ErrorNote>
          <span className="block font-black">Nobody was invited. Fix these in the file, then upload it again:</span>
          <span className="mt-1 flex flex-col gap-1">
            {problems.map((p) => (
              <span key={p}>• {p}</span>
            ))}
          </span>
        </ErrorNote>
      )}
    </section>
  );
}

export function PeopleScreen({ orgId, uid }: { orgId: string; uid: string }) {
  const { data: people } = useQueryData(collection(db, paths.users(orgId)), `${orgId}/users`, userSchema);
  const { data: projects } = useQueryData(collection(db, paths.projects(orgId)), `${orgId}/projects`, projectSchema);
  const { data: zones } = useQueryData(collection(db, paths.zones(orgId)), `${orgId}/zones`, zoneSchema);
  const { data: invites } = useQueryData(query(collection(db, 'invites'), where('orgId', '==', orgId)), `${orgId}/invites`, inviteSchema);
  const [inviting, setInviting] = useState(false);
  const [inviteNote, setInviteNote] = useState('');
  const [editing, setEditing] = useState<string | null>(null);

  const placeNames = (ids: string[], list: Named<{ name: string }>[]) =>
    ids.map((id) => list.find((x) => x.id === id)?.name).filter(Boolean).join(', ');

  return (
    <div className="flex flex-col gap-6 px-5 pt-[20px] pb-8">
      <h1 className="text-3xl font-black">People</h1>

      {/* Kept to a sensible width on a computer rather than stretched across it. */}
      <div className="flex flex-col lg:max-w-2xl">
      {inviting ? (
        <InviteForm
          projects={projects}
          zones={zones}
          onDone={(note) => {
            setInviting(false);
            setInviteNote(note);
          }}
        />
      ) : (
        <Button
          onClick={() => {
            setInviteNote('');
            setInviting(true);
          }}
        >
          Invite someone
        </Button>
      )}
      </div>
      {inviteNote && <p className="rounded-btn bg-cream p-3 text-sm font-bold">{inviteNote}</p>}

      {/* Waiting to join on the left and the team on the right on a computer; stacked on a phone. */}
      <div className="flex flex-col gap-6 lg:grid lg:grid-cols-2 lg:items-start">
      {invites.length > 0 && (
        <section className="flex flex-col gap-2">
          <h2 className="text-lg font-black">Waiting to join</h2>
          {invites.map((i) => (
            <div key={i.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 rounded-card border-2 border-dashed border-locked-shadow bg-white px-4 py-3">
              <span className="min-w-0 flex-1">
                <span className="block font-black">{i.name}</span>
                <span className="block truncate text-sm text-muted">
                  {i.email} · {ROLE_LABEL[i.role]}
                </span>
                <InviteEmailStatus lastEmail={i.lastEmail} />
              </span>
              <span className="flex shrink-0 gap-3">
                <button type="button" className="min-h-11 text-sm font-bold text-muted underline" onClick={() => void cancelInvite({ email: i.email }).catch(console.error)}>
                  Cancel
                </button>
              </span>
              <ShareInvite invite={i} />
            </div>
          ))}
        </section>
      )}

      <section
        className={`grid grid-cols-1 items-start gap-2 md:grid-cols-2 ${invites.length > 0 ? 'lg:grid-cols-1 2xl:grid-cols-2' : 'lg:col-span-2 xl:grid-cols-3 2xl:grid-cols-4'}`}
      >
        <h2 className="col-span-full text-lg font-black">Team</h2>
        {people.map((p) => (
          <div key={p.id} className="rounded-card border-2 border-card-line bg-white p-3">
            <button type="button" onClick={() => setEditing(editing === p.id ? null : p.id)} className="flex w-full items-center gap-3 text-left" aria-expanded={editing === p.id}>
              {p.role === 'admin' ? <Clip size={48} /> : <Avatar id={p.avatar} size={48} />}
              <span className="min-w-0 flex-1">
                <span className="block font-black">
                  {p.name}
                  {p.id === uid && <span className="ml-1 text-sm font-bold text-muted">(you)</span>}
                </span>
                <span className="block truncate text-sm text-muted">
                  {[ROLE_LABEL[p.role], p.admin ? 'Company admin' : '', placeNames(p.zoneIds, zones) || placeNames(p.projectIds, projects)].filter(Boolean).join(' · ')}
                </span>
              </span>
              <ChevronIcon open={editing === p.id} className="text-muted" />
            </button>
            {editing === p.id && (
              <EditMember
                uid={p.id}
                isMe={p.id === uid}
                initial={{ role: p.role, admin: p.admin, projectIds: p.projectIds, zoneIds: p.zoneIds }}
                projects={projects}
                zones={zones}
                onDone={() => setEditing(null)}
              />
            )}
          </div>
        ))}
      </section>
      </div>

      <BulkInvite lists={{ projects, zones, memberEmails: people.map((p) => p.email) }} />
    </div>
  );
}
