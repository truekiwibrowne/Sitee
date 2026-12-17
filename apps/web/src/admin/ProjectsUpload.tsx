import { useRef, useState } from 'react';
import { Button } from '../ui/Button';
import { ErrorNote } from '../ui/Field';
import { AiPromptHelp } from '../ui/AiPromptHelp';
import { downloadProjectsTemplate, readProjectsExcel, saveProjectsAndZones, type Places, type ProjectsUpload as Upload } from './projectsExcel';

// Company tab: many projects and zones at once from Excel. Download (what's there already
// filled in), upload, see what will be added, add it. Only adds; never changes or removes.

const deviceTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function ProjectsUpload({ orgId, places, onAdded }: { orgId: string; places: Places; onAdded: (note: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [upload, setUpload] = useState<Upload | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  async function read(file: File | undefined) {
    if (!file) return;
    setBusy(true);
    setProblems([]);
    setError('');
    setUpload(null);
    try {
      const result = await readProjectsExcel(file, places, deviceTimeZone);
      if (result.problems.length) setProblems(result.problems);
      else setUpload(result);
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = '';
    }
  }

  async function addAll() {
    if (!upload) return;
    setBusy(true);
    setError('');
    try {
      await saveProjectsAndZones(orgId, upload.newProjects, upload.newZones);
      onAdded(`Added ${plural(upload.newProjects.length, 'project', 'projects')} and ${plural(upload.newZones.length, 'zone', 'zones')}.`);
      setUpload(null);
    } catch (err) {
      console.error(err);
      setError('Couldn’t add them. Check your signal and try again.');
    } finally {
      setBusy(false);
    }
  }

  const projectName = (z: Upload["newZones"][number]) =>
    'id' in z.project ? (places.projects.find((p) => p.id === (z.project as { id: string }).id)?.name ?? '') : upload!.newProjects[z.project.newIndex]!.name;

  return (
    <section className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
      <h2 className="text-lg font-black">Lots of projects? Use Excel</h2>
      <p className="text-sm text-muted">One project per row, and one zone per row with its project. Your projects and zones are already in the file; add new ones underneath.</p>
      <Button variant="ghost" caps={false} disabled={busy} onClick={() => void downloadProjectsTemplate(places)}>
        Download the Excel template
      </Button>
      <AiPromptHelp kind="projects" />
      <Button variant="ghost" caps={false} disabled={busy} onClick={() => fileInput.current?.click()}>
        {busy && !upload ? 'Reading…' : 'Upload the filled-in file'}
      </Button>
      <input
        ref={fileInput}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        className="hidden"
        onChange={(e) => void read(e.target.files?.[0])}
      />
      {problems.length === 1 && problems[0]!.startsWith('Nothing new') && (
        <p role="status" className="rounded-btn bg-cream px-3 py-2 text-sm font-bold">
          {problems[0]}
        </p>
      )}
      {problems.length > 0 && !problems[0]!.startsWith('Nothing new') && (
        <ErrorNote>
          <span className="block font-black">Fix these in the file, then upload it again:</span>
          <span className="mt-1 flex flex-col gap-1">
            {problems.map((p) => (
              <span key={p}>• {p}</span>
            ))}
          </span>
        </ErrorNote>
      )}
      {upload && (
        <div className="flex flex-col gap-2 rounded-btn bg-cream p-3">
          <p className="font-bold">
            Ready to add {plural(upload.newProjects.length, 'project', 'projects')} and {plural(upload.newZones.length, 'zone', 'zones')}.
            {(upload.alreadyThere.projects > 0 || upload.alreadyThere.zones > 0) &&
              ` Already there, left as they are: ${plural(upload.alreadyThere.projects, 'project', 'projects')} and ${plural(upload.alreadyThere.zones, 'zone', 'zones')}.`}
          </p>
          <ul className="flex flex-col gap-0.5 text-sm">
            {upload.newProjects.map((p) => (
              <li key={p.name}>
                <b>{p.name}</b> · {p.timezone.replaceAll('_', ' ')}
                {p.address ? ` · ${p.address}` : ''}
              </li>
            ))}
            {upload.newZones.map((z, i) => (
              <li key={`${z.name}-${i}`}>
                Zone <b>{z.name}</b> on {projectName(z)}
              </li>
            ))}
          </ul>
          {error && <ErrorNote>{error}</ErrorNote>}
          <div className="flex gap-2">
            <Button variant="ink" className="flex-1" disabled={busy} onClick={() => void addAll()}>
              {busy ? 'Adding…' : 'Add them'}
            </Button>
            <Button variant="ghost" disabled={busy} onClick={() => setUpload(null)}>
              Cancel
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
