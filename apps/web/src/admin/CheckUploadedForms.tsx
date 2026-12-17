import { useState } from 'react';
import { CATEGORY_LABEL, type TemplateBody } from '@site-streak/shared';
import { Button } from '../ui/Button';
import { ErrorNote } from '../ui/Field';
import { saveNewForms } from './saveForms';

// Admin, after uploading an Excel file with several forms: check them before they're saved.
// Open any in the form builder (saving it there takes it off this list), or save them all.

export function CheckUploadedForms({
  orgId,
  forms,
  existingNames,
  onCheck,
  onDone,
}: {
  orgId: string;
  forms: TemplateBody[];
  /** Names of the company's forms already, to point out a second one with the same name. */
  existingNames: string[];
  onCheck: (index: number) => void;
  onDone: () => void;
}) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const taken = new Set(existingNames.map((n) => n.trim().toLowerCase()));

  async function saveAll() {
    setSaving(true);
    setError('');
    try {
      await saveNewForms(orgId, forms);
      onDone();
    } catch (err) {
      console.error(err);
      setError('Couldn’t save them. Check your signal and try again.');
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4 px-5 pt-[16px] pb-8">
      <button type="button" onClick={onDone} disabled={saving} className="min-h-11 self-start font-bold text-muted underline">
        ← Tasks
      </button>
      <h1 className="text-3xl font-black">Check these forms</h1>
      <p className="text-muted">
        {forms.length} forms from your file. Open any to check its questions; saving it there adds it. Or save them all as they are. They’re added as new forms.
      </p>

      <ul className="grid gap-2 lg:grid-cols-2">
        {forms.map((f, i) => (
          <li key={`${f.name}-${i}`}>
            <button
              type="button"
              onClick={() => onCheck(i)}
              disabled={saving}
              className="press flex w-full flex-col items-start gap-0.5 rounded-card border-2 border-card-line bg-white px-4 py-3 text-left shadow-chunky-locked"
            >
              <span className="font-black">{f.name}</span>
              <span className="text-sm text-muted">
                {CATEGORY_LABEL[f.category]} · {f.fields.length} {f.fields.length === 1 ? 'question' : 'questions'} · {f.xp} XP
              </span>
              {taken.has(f.name.trim().toLowerCase()) && <span className="text-sm font-bold text-coral-shadow">Same name as a form you already have</span>}
              <span className="text-sm font-black underline">Check</span>
            </button>
          </li>
        ))}
      </ul>

      {error && <ErrorNote>{error}</ErrorNote>}
      <Button caps={false} disabled={saving} onClick={() => void saveAll()}>
        {saving ? 'Saving…' : `Save all ${forms.length} as new forms`}
      </Button>
      <Button variant="ghost" caps={false} disabled={saving} onClick={onDone}>
        Cancel
      </Button>
    </div>
  );
}
