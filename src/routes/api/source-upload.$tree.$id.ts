import { createFileRoute } from '@tanstack/react-router';

// Uploads one file to a source: POST /api/source-upload/<tree>/<source id>, the file's bytes as the body, its type as
// Content-Type, its name, URI-encoded, as X-File-Name, and optionally a retry key as X-Op-Key. An editor's (requireCan
// 'edit-person', which refuses a guest, a demo and a suspended family); a steward's preview is refused as read-only; the
// same-site check in src/start.ts covers every POST. Before a byte is read, the request must be one that can be taken: a
// declared length within MAX_FILE_BYTES, a picture or PDF type, and a source that is there with room for another file
// (sources.server.ts `maySourceUpload`). The body is then read until it passes MAX_FILE_BYTES (uploaded-file.server.ts); an
// empty one is refused, and nothing is stored until the whole file is checked (`addSourceFile`: all of the above again, the
// bytes, metadata, the counted media store). The retry key is bound to the editor and to the file's name, type and bytes, so
// sending the same file again after a lost answer stores it once. Answers `{ key }`, or `{ error }` with a translation key or
// an auth error's text.

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const refuse = (code: string, status: number) => json({ error: `sources.err.${code}` }, status);
/** The status of each refusal of sources.server.ts that is not a plain bad request. */
const STATUS: Record<string, number> = { gone: 404, file_size: 413, file_type: 415, files: 409 };

export const Route = createFileRoute('/api/source-upload/$tree/$id')({
  server: {
    handlers: {
      POST: async ({ params, request }) => {
        if (!/^[a-z0-9-]{1,64}$/.test(params.tree) || !/^[A-Za-z0-9_.-]{1,120}$/.test(params.id)) return json({ error: 'not found' }, 404);
        const opKey = request.headers.get('x-op-key') || undefined;
        if (opKey && !/^[A-Za-z0-9_-]{8,80}$/.test(opKey)) return json({ error: 'common.err_unexpected' }, 400);
        const [{ AuthError }, { requireCan }, { readerOf }, { refuseReadOnly }, { addSourceFile, maySourceUpload }, F] = await Promise.all([
          import('~/lib/auth/errors'), import('~/lib/auth/guard.server'), import('~/lib/events.functions'), import('~/lib/read-only'),
          import('~/lib/sources.server'), import('~/lib/uploaded-file.server'),
        ]);
        try {
          const m = await requireCan(params.tree, 'edit-person');
          refuseReadOnly();
          if (F.declaredTooLarge(request)) return refuse('file_size', 413);
          const mime = F.requestType(request);
          if (!F.fileTypeOk(mime)) return refuse('file_type', 415);
          const who = readerOf(m);
          await maySourceUpload(params.tree, who, params.id, opKey);
          const bytes = await F.bodyUpTo(request);
          if (!bytes) return refuse('file_size', 413);
          if (!bytes.length) return refuse('empty', 400);
          const name = F.sentFileName(request);
          const op = opKey
            ? { key: opKey, user: m.user.id, payload: { source: params.id, name, mime, size: bytes.length, sha256: await F.digestOf(bytes) } }
            : undefined;
          return json(await addSourceFile(params.tree, who, params.id, { name, mime, bytes }, op));
        } catch (e) {
          if (e instanceof AuthError) return json({ error: e.message }, e.status);
          const code = e instanceof Error && e.message.startsWith('sources.err.') ? e.message.slice('sources.err.'.length) : null;
          if (code) return refuse(code, STATUS[code] ?? 400);
          throw e;
        }
      },
    },
  },
});
