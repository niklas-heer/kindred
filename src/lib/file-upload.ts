// Sending one picture or PDF to an upload route (a suggestion's, src/routes/api/suggestion-upload.$tree.$id.ts, or a
// source's, src/routes/api/source-upload.$tree.$id.ts): the bytes as the body, the type as Content-Type and the name as
// X-File-Name, with any further headers the route reads (a retry key). XMLHttpRequest rather than fetch, because only it
// reports how much of the body has gone. A refusal comes back as `{ error }`, a translation key or an auth error's text,
// thrown as the error's message for errorText; a lost connection throws the TypeError errorText reads as "no connection".
// The server checks everything again (uploaded-file.server.ts); `fileProblem` only keeps the reader from sending what cannot be.
import { FILE_TYPES, MAX_FILE_BYTES } from './suggestions/types';

export function postFile<T = unknown>(url: string, file: File, onProgress: (share: number) => void, headers: Record<string, string> = {}): Promise<T> {
  return new Promise((resolve, reject) => {
    const x = new XMLHttpRequest();
    x.open('POST', url);
    x.setRequestHeader('Content-Type', file.type);
    x.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    for (const [k, v] of Object.entries(headers)) x.setRequestHeader(k, v);
    x.upload.onprogress = (e) => { if (e.lengthComputable && e.total) onProgress(e.loaded / e.total); };
    x.onload = () => {
      let body: { error?: string } = {};
      try { body = JSON.parse(x.responseText) as { error?: string }; } catch {}
      if (x.status >= 200 && x.status < 300) return resolve(body as T);
      reject(new Error(body.error || 'common.err_unexpected'));
    };
    x.onerror = () => reject(new TypeError('Failed to fetch'));
    x.send(file);
  });
}

/** Why a chosen file cannot be sent, before it is: its type, that it is empty, or its size; null when it can. */
export function fileProblem(file: File): 'type' | 'empty' | 'size' | null {
  if (!(FILE_TYPES as readonly string[]).includes(file.type)) return 'type';
  if (file.size === 0) return 'empty';
  if (file.size > MAX_FILE_BYTES) return 'size';
  return null;
}

export const FILE_ACCEPT = FILE_TYPES.join(',');
export const MAX_MB = MAX_FILE_BYTES / (1024 * 1024);

/** A file's size in words a reader knows: kB below a megabyte, else MB with one decimal. */
export function sizeText(bytes: number, locale: string): string {
  const mb = bytes / (1024 * 1024);
  return mb < 1 ? `${new Intl.NumberFormat(locale, { maximumFractionDigits: 0 }).format(Math.max(1, bytes / 1024))} kB` : `${new Intl.NumberFormat(locale, { maximumFractionDigits: 1 }).format(mb)} MB`;
}
