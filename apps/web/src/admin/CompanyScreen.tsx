import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  updateDoc,
} from "firebase/firestore";
import {
  DEFAULT_KNOCK_OFF_TIME,
  DEFAULT_LUNCH_TIME,
  orgSchema,
  paths,
  procoreConnectionSchema,
  projectSchema,
  zoneSchema,
  type Project,
} from "@site-streak/shared";
import { db } from "../lib/firebase";
import { deleteProject, messageOf, updateProject } from "./api";
import { ProcoreProjectsImport } from "./Connections";
import { ProjectProgress } from "../progress/ProjectProgress";
import { ExportCard, ExportScreen } from "../export/ExportScreen";
import { ReportProblem } from "../support/ReportProblem";
import { useDocData, useQueryData } from "../data/useFirestore";
import { Button } from "../ui/Button";
import { Check, ErrorNote, inputClass, TextField } from "../ui/Field";
import { ChartIcon, ChevronIcon } from "../ui/Icons";
import { SetupChecklist } from "./SetupChecklist";
import { ProjectsUpload } from "./ProjectsUpload";
import type { SetupStepId } from "@site-streak/shared";

// Admin: the company's projects and zones, and the way to the company dashboard. The company's
// settings (name, open leaderboards, XP shop prices, connections) are on the Settings tab
// (SettingsScreen.tsx), which uses the pieces exported here.

const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const timeZones = Intl.supportedValuesOf("timeZone");

export function Section({ title, children, id }: { title: string; children: ReactNode; id?: string }) {
  return (
    <section id={id} className="flex scroll-mt-4 flex-col gap-3">
      <h2 className="text-lg font-black">{title}</h2>
      {children}
    </section>
  );
}

/** The company name, fixed once the company is made. A change is asked for with a support ticket. */
export function CompanyName({ orgId }: { orgId: string }) {
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const [asking, setAsking] = useState(false);
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 rounded-card border-2 border-card-line bg-white px-4 py-3">
      <span className="text-lg font-black">{org?.name}</span>
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="min-h-11 text-sm font-bold text-muted underline"
      >
        Need to change it?
      </button>
      {asking && (
        <ReportProblem
          onClose={() => setAsking(false)}
          start={{
            severity: "idea",
            message: `Please change our company name from “${org?.name ?? ""}” to: `,
          }}
        />
      )}
    </div>
  );
}

/** The switch that puts everyone in the company into the open leaderboards too. */
export function OpenLeagueSwitch({ orgId }: { orgId: string }) {
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const [error, setError] = useState<string | null>(null);
  if (!org) return null;
  return (
    <>
      <p className="text-sm text-muted">
        Everyone also plays a weekly leaderboard against people from other
        companies, all roles together, on its own Bronze → Diamond ladder.
        Other companies only see a first name, the character (with its
        costume) and leaderboard standing: never surnames, your company’s name or
        anything else.
      </p>
      <Check
        checked={org.openLeague}
        onChange={(on) => {
          setError(null);
          updateDoc(doc(db, paths.org(orgId)), { openLeague: on }).catch(
            (err: unknown) => {
              console.error(err);
              setError("Couldn’t save. Check your signal and try again.");
            },
          );
        }}
      >
        Play in the open leaderboards
      </Check>
      {org.openLeague && (
        <p className="text-sm text-muted">
          On. People join a group at the start of the next week (Monday).
        </p>
      )}
      <ErrorNote>{error}</ErrorNote>
    </>
  );
}

/** What things cost in the XP shop: a quiz retry and a streak freeze. */
export function ShopPrices({ orgId }: { orgId: string }) {
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const [draft, setDraft] = useState<{ lessonRetry: string; streakFreeze: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  if (!org) return null;
  const value = draft ?? {
    lessonRetry: String(org.prices.lessonRetry),
    streakFreeze: String(org.prices.streakFreeze),
  };
  const retry = Number(value.lessonRetry);
  const freeze = Number(value.streakFreeze);
  const valid =
    Number.isInteger(retry) && retry >= 0 && retry <= 1000 &&
    Number.isInteger(freeze) && freeze >= 0 && freeze <= 5000;
  const changed =
    draft !== null &&
    (retry !== org.prices.lessonRetry || freeze !== org.prices.streakFreeze);
  return (
    <>
      <p className="text-sm text-muted">
        People spend XP on these. Spending comes off their total and this
        week’s leaderboard.
      </p>
      <div className="grid grid-cols-2 gap-2">
        <TextField
          label="Quiz retry (XP)"
          type="number"
          min={0}
          max={1000}
          value={value.lessonRetry}
          onChange={(e) => setDraft({ ...value, lessonRetry: e.target.value })}
        />
        <TextField
          label="Rain day (XP)"
          type="number"
          min={0}
          max={5000}
          value={value.streakFreeze}
          onChange={(e) => setDraft({ ...value, streakFreeze: e.target.value })}
        />
      </div>
      {changed && !valid && (
        <ErrorNote>
          Use whole numbers: up to 1,000 XP for a retry and 5,000 for a freeze.
        </ErrorNote>
      )}
      <ErrorNote>{error}</ErrorNote>
      {changed && valid && (
        <Button
          variant="ink"
          onClick={() => {
            setError(null);
            updateDoc(doc(db, paths.org(orgId)), {
              prices: { lessonRetry: retry, streakFreeze: freeze },
            })
              .then(() => setDraft(null))
              .catch((err: unknown) => {
                console.error(err);
                setError("Couldn’t save. Check your signal and try again.");
              });
          }}
        >
          Save prices
        </Button>
      )}
    </>
  );
}

function AddZone({ orgId, projectId }: { orgId: string; projectId: string }) {
  const [name, setName] = useState("");
  async function add(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    await addDoc(collection(db, paths.zones(orgId)), {
      name: name.trim(),
      projectId,
      geofence: null,
      createdAt: serverTimestamp(),
    });
    setName("");
  }
  return (
    <form onSubmit={(e) => void add(e)} className="flex gap-2">
      <input
        aria-label="New zone name"
        placeholder="e.g. Block A, Level 2"
        className={inputClass}
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <Button type="submit" variant="ghost" disabled={!name.trim()}>
        Add
      </Button>
    </form>
  );
}

function AddProject({ orgId, onDone }: { orgId: string; onDone: () => void }) {
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [timezone, setTimezone] = useState(deviceTimeZone);
  const [error, setError] = useState("");

  async function add(e: FormEvent) {
    e.preventDefault();
    try {
      await addDoc(collection(db, paths.projects(orgId)), {
        name: name.trim(),
        address: address.trim(),
        timezone,
        baselineId: null,
        createdAt: serverTimestamp(),
      });
      onDone();
    } catch (err) {
      console.error(err);
      setError("Couldn’t add the project. Check your signal and try again.");
    }
  }

  return (
    <form
      onSubmit={(e) => void add(e)}
      className="flex flex-col gap-3 rounded-card border-2 border-yellow bg-white p-4"
    >
      <TextField
        label="Project name"
        placeholder="e.g. Riverside Apartments"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label="Address (optional)"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
      />
      <TimeZonePicker value={timezone} onChange={setTimezone} />
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <Button
          type="submit"
          variant="ink"
          className="flex-1"
          disabled={!name.trim()}
        >
          Add project
        </Button>
        <Button variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function TimeZonePicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (tz: string) => void;
}) {
  return (
    <label className="flex flex-col gap-1.5 text-sm">
      Time zone (due times and streaks follow it)
      <select
        className={inputClass}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {timeZones.map((tz) => (
          <option key={tz} value={tz}>
            {tz.replaceAll("_", " ")}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Rename a project, change its address, time zone and break times, or delete it. */
function EditProject({
  projectId,
  project,
  onDone,
}: {
  projectId: string;
  project: Project;
  onDone: (note?: string) => void;
}) {
  const [name, setName] = useState(project.name);
  const [address, setAddress] = useState(project.address);
  const [timezone, setTimezone] = useState(project.timezone);
  const [lunchTime, setLunchTime] = useState(
    project.lunchTime ?? DEFAULT_LUNCH_TIME,
  );
  const [knockOffTime, setKnockOffTime] = useState(
    project.knockOffTime ?? DEFAULT_KNOCK_OFF_TIME,
  );
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState("");

  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { data } = await updateProject({
        projectId,
        name: name.trim(),
        address: address.trim(),
        timezone,
        lunchTime,
        knockOffTime,
      });
      onDone(
        data.moved
          ? `Saved. ${data.moved} upcoming ${data.moved === 1 ? "task moves" : "tasks move"} to the new time zone.`
          : "Saved.",
      );
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  async function remove() {
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { data } = await deleteProject({ projectId });
      onDone(
        `${project.name} deleted, with ${data.zonesRemoved} ${data.zonesRemoved === 1 ? "zone" : "zones"} and ${data.tasksRemoved} tasks still to do.`,
      );
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <form
      onSubmit={(e) => void save(e)}
      className="flex flex-col gap-3 rounded-card border-2 border-yellow bg-white p-4"
    >
      <TextField
        label="Project name"
        value={name}
        onChange={(e) => setName(e.target.value)}
      />
      <TextField
        label="Address"
        value={address}
        onChange={(e) => setAddress(e.target.value)}
      />
      <TimeZonePicker value={timezone} onChange={setTimezone} />
      {timezone !== project.timezone && (
        <p className="text-sm text-muted">
          Upcoming tasks keep their clock times (a 6 pm report stays 6 pm) in
          the new zone.
        </p>
      )}
      <div className="grid grid-cols-2 gap-2">
        <TextField
          label="Lunch (lunchbox 1)"
          type="time"
          value={lunchTime}
          onChange={(e) => setLunchTime(e.target.value)}
        />
        <TextField
          label="Knock-off (lunchbox 2)"
          type="time"
          value={knockOffTime}
          onChange={(e) => setKnockOffTime(e.target.value)}
        />
      </div>
      <ErrorNote>{error}</ErrorNote>
      <div className="flex gap-2">
        <Button
          type="submit"
          variant="ink"
          className="flex-1"
          disabled={busy || !name.trim()}
        >
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button variant="ghost" onClick={() => onDone()}>
          Cancel
        </Button>
      </div>
      <button
        type="button"
        disabled={busy}
        onClick={() => void remove()}
        className="min-h-11 font-bold text-coral-shadow underline"
      >
        {confirmDelete
          ? "Tap again to delete this project for good"
          : "Delete project"}
      </button>
      {confirmDelete && (
        <p className="text-sm text-muted">
          Deletes its zones and every task still to do, and takes it off
          everyone’s list. Reports already sent are kept.
        </p>
      )}
    </form>
  );
}

/** One project, opened from the list: its details (editable), zones and Procore match. */
function ProjectPage({
  orgId,
  projectId,
  project,
  zoneNames,
  zones,
  procoreMatched,
  onBack,
}: {
  orgId: string;
  projectId: string;
  project: Project;
  zoneNames: string[];
  zones: { id: string; name: string }[];
  /** Null when Procore isn't connected. */
  procoreMatched: boolean | null;
  onBack: (note?: string) => void;
}) {
  return (
    <div className="flex flex-col gap-5 px-5 pt-[16px] pb-8">
      <button
        type="button"
        onClick={() => onBack()}
        className="min-h-11 self-start font-bold text-muted underline"
      >
        ← Projects
      </button>
      <h1 className="text-3xl font-black">{project.name}</h1>

      <Section title="Zones">
        {zoneNames.length > 0 ? (
          <ul className="flex flex-wrap gap-2">
            {zoneNames.map((z) => (
              <li
                key={z}
                className="rounded-full border-2 border-card-line bg-white px-3 py-1 text-sm font-black"
              >
                {z}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-muted">
            No zones yet. Add the blocks, levels or areas people report on.
          </p>
        )}
        <AddZone orgId={orgId} projectId={projectId} />
      </Section>

      {procoreMatched !== null && (
        <Section title="Procore">
          <p className="text-muted">
            {procoreMatched
              ? "Matched to a Procore project: reports go to its Daily Log."
              : "Not matched to a Procore project yet. Match it in Settings → Connections."}
          </p>
        </Section>
      )}

      <Section title="Earned value">
        <ProjectProgress
          orgId={orgId}
          projectId={projectId}
          projectName={project.name}
          timezone={project.timezone}
          zones={zones}
        />
      </Section>

      <Section title="Details">
        <EditProject projectId={projectId} project={project} onDone={onBack} />
      </Section>
    </div>
  );
}

/** `onGo`: the "Get set up" steps that live on other tabs (forms, people, assign). */
export function CompanyScreen({ orgId, onGo }: { orgId: string; onGo?: (step: SetupStepId) => void }) {
  const { data: org } = useDocData(paths.org(orgId), orgSchema);
  const { data: projects } = useQueryData(
    collection(db, paths.projects(orgId)),
    `${orgId}/projects`,
    projectSchema,
  );
  const { data: zones } = useQueryData(
    collection(db, paths.zones(orgId)),
    `${orgId}/zones`,
    zoneSchema,
  );
  const { data: procore } = useDocData(
    `${paths.connections(orgId)}/procore`,
    procoreConnectionSchema,
  );
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [open, exporting]);

  if (exporting) return <ExportScreen orgId={orgId} onBack={() => setExporting(false)} />;

  const opened = projects.find((p) => p.id === open);
  if (opened) {
    return (
      <ProjectPage
        orgId={orgId}
        projectId={opened.id}
        project={opened}
        zoneNames={zones
          .filter((z) => z.projectId === opened.id)
          .map((z) => z.name)}
        zones={zones
          .filter((z) => z.projectId === opened.id)
          .map((z) => ({ id: z.id, name: z.name }))}
        procoreMatched={procore ? opened.id in procore.projects : null}
        onBack={(message) => {
          setOpen(null);
          setNote(message ?? null);
        }}
      />
    );
  }

  return (
    <div className="flex flex-col gap-6 px-5 pt-[20px] pb-8">
      <div>
        <h1 className="text-3xl font-black">{org?.solo ? 'My site' : 'Company'}</h1>
        {org && <p className="font-bold text-muted">{org.name}</p>}
      </div>

      {onGo && (
        <SetupChecklist
          orgId={orgId}
          onGo={(step) => {
            if (step !== "project") return onGo(step);
            setNote(null);
            // A project with no zones yet opens, to add them; otherwise add a project.
            const bare = projects.find((p) => !zones.some((z) => z.projectId === p.id));
            if (bare) return setOpen(bare.id);
            setAdding(true);
            document.getElementById("projects")?.scrollIntoView({ block: "start" });
          }}
        />
      )}

      <Section title="Projects and zones" id="projects">
        <ProcoreProjectsImport orgId={orgId} />
        {projects.length === 0 && !adding && (
          <p className="text-muted">
            Add your first project. Then add its zones (blocks, levels, areas)
            and invite your team.
          </p>
        )}
        {note && (
          <p
            role="status"
            className="rounded-card bg-white px-4 py-3 font-bold"
          >
            {note}
          </p>
        )}
        <ul className="grid gap-2 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {[...projects]
            .sort((a, b) => a.name.localeCompare(b.name))
            .map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    setNote(null);
                    setOpen(p.id);
                  }}
                  className="press flex min-h-14 w-full items-center justify-between gap-3 rounded-card border-2 border-card-line bg-white px-4 py-3 text-left shadow-chunky-locked"
                >
                  <span className="text-lg font-black">{p.name}</span>
                  <ChevronIcon className="shrink-0 text-muted" />
                </button>
              </li>
            ))}
        </ul>
        {adding ? (
          <AddProject orgId={orgId} onDone={() => setAdding(false)} />
        ) : (
          <Button variant="ghost" caps={false} onClick={() => setAdding(true)}>
            + Add a project
          </Button>
        )}
      </Section>

      {/* The Excel, dashboard and export cards: stacked on a phone (the -mt-3 keeps the Excel card
          as close under "Add a project" as before), side by side on a wider screen. */}
      <div className="-mt-3 flex flex-col gap-6 lg:mt-0 lg:grid lg:grid-cols-2 lg:items-start xl:grid-cols-3">
      <div className="empty:hidden lg:col-span-2 xl:col-span-1">
        <ProjectsUpload
          orgId={orgId}
          places={{ projects, zones }}
          onAdded={(message) => {
            setNote(message);
            document.getElementById("projects")?.scrollIntoView({ block: "start" });
          }}
        />
      </div>

      {/* A company of one (docs/SOLO_PLAY.md) has no company dashboard. */}
      {!org?.solo && (
        <a
          href="/dashboard"
          target="_blank"
          rel="noopener"
          className="press flex items-center gap-3 rounded-card border-2 border-card-line bg-white p-4 shadow-chunky-locked"
        >
          <span className="grid size-11 shrink-0 place-items-center rounded-btn bg-yellow shadow-chunky-yellow">
            <ChartIcon size={28} />
          </span>
          <span className="flex-1">
            <span className="block font-black">Company dashboard</span>
            <span className="block text-sm text-muted">
              Leaderboard, today’s progress and H&S across every project, live.
              Best on a computer, and where you set up office TVs.
            </span>
          </span>
          <ChevronIcon className="text-muted" />
        </a>
      )}

      <ExportCard onOpen={() => setExporting(true)} />
      </div>
    </div>
  );
}
