// Device wrapper (see CLAUDE.md "App Store and Google Play"): in the store builds a native
// share/save sheet replaces the browser download.

/** Saves a file to the device, e.g. an Excel template. */
export function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}
