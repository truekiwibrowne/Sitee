import { deleteObject, getBlob, ref, uploadBytes } from 'firebase/storage';
import { logoPath } from '@site-streak/shared';
import { storage } from '../lib/firebase';

// The company logo on exported PDFs: one file in Storage (storage.rules: admins only, PNG or
// JPEG, up to 500 KB). Shrunk on the phone first, so a big file from the designer still fits.

export type Logo = { bytes: Uint8Array; format: 'PNG' | 'JPEG'; url: string };

export const LOGO_MAX_BYTES = 500 * 1024;
const LOGO_MAX_SIDE = 800;

/** How long to wait for the logo before giving up (Storage otherwise retries for two minutes). */
const LOGO_WAIT_MS = 15_000;

async function toLogo(blob: Blob): Promise<Logo> {
  return { bytes: new Uint8Array(await blob.arrayBuffer()), format: blob.type === 'image/jpeg' ? 'JPEG' : 'PNG', url: URL.createObjectURL(blob) };
}

/** The company's logo; null if it has none; 'unreadable' if it couldn't be fetched (no signal, or the bucket's CORS setting is missing: README.md, Deploying). */
export async function loadLogo(orgId: string): Promise<Logo | null | 'unreadable'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const giveUp = new Promise<'unreadable'>((resolve) => {
    timer = setTimeout(() => resolve('unreadable'), LOGO_WAIT_MS);
  });
  const fetchIt = getBlob(ref(storage, logoPath(orgId))).then(
    (blob) => toLogo(blob),
    (err: unknown) => ((err as { code?: string }).code === 'storage/object-not-found' ? null : ('unreadable' as const)),
  );
  try {
    return await Promise.race([fetchIt, giveUp]);
  } finally {
    clearTimeout(timer);
  }
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, type, quality));

/** Resizes the picked image to at most 800 px a side: PNG (keeps a see-through background), or JPEG if that's too big. */
async function shrink(file: File): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, LOGO_MAX_SIDE / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(bitmap.width * scale));
  canvas.height = Math.max(1, Math.round(bitmap.height * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This device can’t read that picture.');
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();
  const png = await toBlob(canvas, 'image/png');
  if (png && png.size <= LOGO_MAX_BYTES) return png;
  // JPEG has no see-through parts: put it on white.
  ctx.globalCompositeOperation = 'destination-over';
  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const jpeg = await toBlob(canvas, 'image/jpeg', 0.9);
  if (jpeg && jpeg.size <= LOGO_MAX_BYTES) return jpeg;
  throw new Error('That picture is too big. Try a smaller PNG or JPEG.');
}

/** Saves the logo and returns it, so it shows straight away without reading it back. */
export async function uploadLogo(orgId: string, file: File): Promise<Logo> {
  if (!/^image\//.test(file.type)) throw new Error('Pick a picture: a PNG or JPEG.');
  const blob = await shrink(file);
  await uploadBytes(ref(storage, logoPath(orgId)), blob, { contentType: blob.type });
  return toLogo(blob);
}

export async function removeLogo(orgId: string) {
  await deleteObject(ref(storage, logoPath(orgId)));
}
