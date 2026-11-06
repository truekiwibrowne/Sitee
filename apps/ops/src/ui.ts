// The tool's few shared styles: plain on purpose (see index.css).

export const btn = 'h-8 border px-3 text-left disabled:opacity-50';
export const primary = `${btn} border-text bg-text text-white hover:bg-muted`;
export const ghost = `${btn} border-line bg-white hover:bg-faint`;
export const link = 'text-accent hover:underline';
export const field = 'h-8 border border-line bg-white px-1.5';

/** e.g. "6 Nov, 09:14". */
export const when = (ms: number) => new Date(ms).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
