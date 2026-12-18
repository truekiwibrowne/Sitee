import { useEffect, useRef, useState } from 'react';
import { useAuth } from '../auth/AuthProvider';
import { Button } from '../ui/Button';
import { ErrorNote } from '../ui/Field';
import { loadLogo, removeLogo, uploadLogo, type Logo } from './logo';

// Settings: the company logo that goes at the top of exported PDFs. Admins only (storage.rules).

export function CompanyLogo({ orgId }: { orgId: string }) {
  const { claims } = useAuth();
  const [logo, setLogo] = useState<Logo | null | 'unreadable' | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    void loadLogo(orgId).then((l) => live && setLogo(l));
    return () => {
      live = false;
    };
  }, [orgId]);
  useEffect(() => () => {
    if (logo && logo !== 'unreadable') URL.revokeObjectURL(logo.url);
  }, [logo]);
  const hasLogo = !!logo;

  if (claims?.demo) return <p className="text-sm text-muted">Logos can’t be added in the demo.</p>;

  const act = async (job: () => Promise<Logo | null>) => {
    setBusy(true);
    setError(null);
    try {
      setLogo(await job());
    } catch (err) {
      setError(err instanceof Error && !('code' in err) ? err.message : 'That didn’t work. Check your signal and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-col gap-3 rounded-card border-2 border-card-line bg-white p-4">
      <p className="text-sm text-muted">Goes at the top of exported PDFs. A PNG or JPEG; a see-through background looks best.</p>
      {logo === undefined ? (
        <p className="text-muted">Loading…</p>
      ) : logo === 'unreadable' ? (
        <p className="font-bold">Couldn’t load your logo just now. Check your signal; you can still change or remove it.</p>
      ) : logo ? (
        <img src={logo.url} alt="Company logo" className="max-h-20 max-w-56 self-start object-contain" />
      ) : (
        <p className="font-bold">No logo yet: PDFs show the company name.</p>
      )}
      <input
        ref={input}
        type="file"
        accept="image/png,image/jpeg"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void act(() => uploadLogo(orgId, file));
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button variant="ghost" caps={false} disabled={busy} onClick={() => input.current?.click()}>
          {busy ? 'Saving…' : hasLogo ? 'Change the logo' : 'Add a logo'}
        </Button>
        {hasLogo && (
          <Button variant="ghost" caps={false} disabled={busy} onClick={() => void act(async () => { await removeLogo(orgId); return null; })}>
            Remove it
          </Button>
        )}
      </div>
      <ErrorNote>{error}</ErrorNote>
    </div>
  );
}
