// One picture or PDF sent straight to the server, as a suggestion's file (src/routes/api/suggestion-upload.$tree.$id.ts) and
// a source's file (src/routes/api/source-upload.$tree.$id.ts) are: the body read only up to its limit, the name the browser
// sent, and the bytes checked before anything is stored. Each caller keeps its own refusal texts, so the checks take the
// error to throw for a code.
//
// The checks, the same for both: the type is one of FILE_TYPES; the file is not empty and at most MAX_FILE_BYTES; the bytes
// decide the type (a PNG named .pdf is refused) and a PDF with active content (scripts, actions, embedded files) is refused,
// as research documents are (research.ts `checkDocument`); a picture is stored without its metadata (strip-metadata.ts), so
// no camera position or owner travels with it.
import { checkDocument } from './research.ts';
import { cleanComment } from './responses.ts';
import { stripMetadata } from './strip-metadata.ts';
import { FILE_TYPES, MAX_FILE_BYTES } from './suggestions/types.ts';

/** What a file may be refused for. */
export type FileRefusal = 'file_type' | 'file_size' | 'empty';

/** The extension a stored file gets for its type. */
export const FILE_EXT: Record<(typeof FILE_TYPES)[number], string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf',
};

/** Whether `mime` is a type a file may have. */
export const fileTypeOk = (mime: string): mime is (typeof FILE_TYPES)[number] => (FILE_TYPES as readonly string[]).includes(mime);

/** The type the request says its body is, without parameters, in lower case. */
export const requestType = (request: Request) => (request.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();

/** Whether the request's declared length already says it is too large (a missing length is checked while reading). */
export function declaredTooLarge(request: Request, max = MAX_FILE_BYTES): boolean {
  const declared = Number(request.headers.get('content-length'));
  return Number.isFinite(declared) && declared > max;
}

/** The file's bytes to store: of a type that is taken, its bytes agreeing with it, a picture without its metadata. */
export async function checkedFile(mime: string, bytes: Uint8Array, err: (code: FileRefusal) => Error): Promise<Uint8Array> {
  if (!fileTypeOk(mime)) throw err('file_type');
  if (!bytes.length) throw err('empty');
  if (bytes.length > MAX_FILE_BYTES) throw err('file_size');
  if ('refused' in (await checkDocument(bytes, mime))) throw err('file_type');
  const clean = stripMetadata(bytes, mime);
  if (!clean) throw err('file_type');
  return clean;
}

/** Marks that turn text around (bidirectional controls): in a name they can make `gpj.exe` read as `exe.jpg`. */
const BIDI = /[\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** A file's name as shown: without a path, on one line, without bidirectional controls, at most 200 characters; `file` when nothing is left. */
export const cleanFileName = (name: string) =>
  cleanComment(name.split(/[\\/]/).pop() ?? '').replace(BIDI, '').replace(/\s+/g, ' ').trim().slice(0, 200) || 'file';

/** The request's body, read until it is longer than `max` bytes (then null, and the rest is not read). */
export async function bodyUpTo(request: Request, max = MAX_FILE_BYTES): Promise<Uint8Array | null> {
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) {
    bytes.set(c, at);
    at += c.byteLength;
  }
  return bytes;
}

/** The file's name as the browser sent it (X-File-Name, URI-encoded); `cleanFileName` shortens and cleans it. */
export function sentFileName(request: Request): string {
  try {
    return decodeURIComponent(request.headers.get('x-file-name') ?? '');
  } catch {
    return '';
  }
}

/** The SHA-256 of the bytes, in hex: what a retry key of an upload is bound to, so one key cannot store another file. */
export async function digestOf(bytes: Uint8Array): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as Uint8Array<ArrayBuffer>));
  return [...hash].map((b) => b.toString(16).padStart(2, '0')).join('');
}
