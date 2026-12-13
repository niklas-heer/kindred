// Adding or changing a source of the family's register: its title, who wrote it, where it is held, a call number or web
// address, a date, a note, optionally the research document or gallery picture it is, and its files (pictures and PDFs).
// Used by the Sources page and by "Cite a source" on a person's Edit tab.
//
// Saving runs in steps, each with its own retry key: the source's fields (only when they changed, or for a new source),
// then each file marked for removal, then each new file, one by one with its progress. A step that fails leaves the dialog
// open with what went and what did not: the source then exists (a new one keeps its id, so saving again never makes a
// second), and saving again does only the steps still to do. The server checks everything again (sources.server.ts).
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, Undo2, X } from 'lucide-react';
import { useId, useRef, useState, type FormEvent } from 'react';
import { DatePicker, Dialog, Notice, Select } from '~/components/ui';
import { opKeys } from '~/lib/api';
import { validDate } from '~/lib/dates';
import { errorText } from '~/lib/errortext';
import { MAX_SOURCE_FILES, type Source } from '~/lib/events';
import { FILE_ACCEPT, fileProblem, MAX_MB, postFile, sizeText } from '~/lib/file-upload';
import { useT } from '~/lib/i18n';
import { researchProjectQuery, researchProjectsQuery } from '~/lib/research.functions';
import { removeSourceFile, saveSource } from '~/lib/sources.functions';

const WIDE = 'min(560px, 100vw - 24px)';

/** Refreshes every read of sources and citations in this family. */
export function useSourcesRefresh(tree: string) {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: ['sources', tree] });
}

/** A file chosen in this dialog, and how far it got. */
type NewFile = { n: number; file: File; share: number; state: 'waiting' | 'sending' | 'sent' | 'failed'; error?: string };

/** The fields as saved: what tells whether they changed since. */
const fieldsOf = (p: { title: string; author: string | null; publication: string | null; reference: string | null; date: string | null; note: string; document: string | null; media: string | null }) =>
  JSON.stringify([p.title, p.author, p.publication, p.reference, p.date, p.note, p.document, p.media]);

export function SourceDialog({ tree, source, onClose, onSaved }: { tree: string; source?: Source; onClose: () => void; onSaved?: (id: string) => void }) {
  const t = useT();
  const refresh = useSourcesRefresh(tree);
  const [title, setTitle] = useState(source?.title ?? '');
  const [author, setAuthor] = useState(source?.author ?? '');
  const [publication, setPublication] = useState(source?.publication ?? '');
  const [reference, setReference] = useState(source?.reference ?? '');
  const [date, setDate] = useState(source?.date ?? '');
  const [note, setNote] = useState(source?.note ?? '');
  const [project, setProject] = useState(source?.document?.project ?? '');
  const [document, setDocument] = useState(source?.document?.id ?? '');
  const keys = useRef(opKeys());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fid = useId();
  // The source as saved by this dialog: its id once there is one, and its fields then.
  const saved = useRef<{ id?: string; fields: string | null }>({
    id: source?.id,
    fields: source ? fieldsOf({ ...source, document: source.document?.id ?? null }) : null,
  });
  const [had] = useState(() => source?.files ?? []);
  const [removing, setRemoving] = useState<ReadonlySet<string>>(new Set());
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set());
  const [removeErrors, setRemoveErrors] = useState<Record<string, string>>({});
  const [added, setAdded] = useState<NewFile[]>([]);
  const [problems, setProblems] = useState<string[]>([]);
  const [partly, setPartly] = useState(false);
  const counter = useRef(0);
  const shown = had.filter((f) => !removed.has(f.key));
  const left = MAX_SOURCE_FILES - (shown.length - [...removing].filter((k) => !removed.has(k)).length) - added.length;
  const projects = useQuery(researchProjectsQuery(tree)).data ?? [];
  const docs = useQuery({ ...researchProjectQuery(tree, project), enabled: !!project }).data?.documents ?? [];
  const badDate = !!date && !validDate(date);
  const dirty = title !== (source?.title ?? '') || author !== (source?.author ?? '') || publication !== (source?.publication ?? '')
    || reference !== (source?.reference ?? '') || date !== (source?.date ?? '') || note !== (source?.note ?? '') || document !== (source?.document?.id ?? '')
    || added.some((u) => u.state !== 'sent') || [...removing].some((k) => !removed.has(k));

  const choose = (list: FileList | null) => {
    const next = [...added];
    const why: string[] = [];
    let room = left;
    for (const file of list ? [...list] : []) {
      const problem = fileProblem(file);
      if (problem === 'type') why.push(t('sources.file.wrong_type', { name: file.name }));
      else if (problem === 'empty') why.push(t('sources.file.empty', { name: file.name }));
      else if (problem === 'size') why.push(t('sources.file.too_big', { name: file.name, size: MAX_MB }));
      else if (room <= 0) why.push(t('sources.file.too_many', { count: MAX_SOURCE_FILES }));
      else {
        next.push({ n: ++counter.current, file, share: 0, state: 'waiting' });
        room -= 1;
      }
    }
    setAdded(next);
    setProblems([...new Set(why)]);
  };
  const toggleRemove = (key: string) => {
    const next = new Set(removing);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setRemoving(next);
  };

  /** Removes the files marked for it, one by one. Returns whether all went. */
  const removeFiles = async (id: string) => {
    let ok = true;
    const gone = new Set(removed);
    const errors: Record<string, string> = {};
    for (const key of removing) {
      if (gone.has(key)) continue;
      try {
        await removeSourceFile({ data: { tree, source: id, key, opKey: keys.current.for(`remove:${key}`, [id, key]) } });
        gone.add(key);
        setRemoved(new Set(gone));
      } catch (e) {
        ok = false;
        errors[key] = errorText(e, t.locale);
      }
    }
    setRemoveErrors(errors);
    return ok;
  };

  /** Sends the new files not sent yet, one after another. Returns whether all went. */
  const sendFiles = async (id: string) => {
    let ok = true;
    const now = [...added];
    const show = () => setAdded([...now]);
    for (const [i, u] of now.entries()) {
      if (u.state === 'sent') continue;
      now[i] = { ...u, state: 'sending', share: 0, error: undefined };
      show();
      try {
        const opKey = keys.current.for(`file:${u.n}`, [id, u.file.name, u.file.size, u.file.lastModified]);
        await postFile(`/api/source-upload/${encodeURIComponent(tree)}/${encodeURIComponent(id)}`, u.file, (share) => { now[i] = { ...now[i]!, share }; show(); }, { 'X-Op-Key': opKey });
        now[i] = { ...now[i]!, state: 'sent', share: 1 };
      } catch (e) {
        ok = false;
        now[i] = { ...now[i]!, state: 'failed', error: errorText(e, t.locale) };
      }
      show();
    }
    return ok;
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || badDate || busy) return;
    setBusy(true);
    setError(null);
    setPartly(false);
    let id = saved.current.id;
    try {
      const fields = { title, author: author || null, publication: publication || null, reference: reference || null, date: date || null, note, document: document || null, media: source?.media ?? null };
      // The fields go only when they changed since they were saved (or the source is new), so a retry of the files alone
      // writes nothing else.
      if (!id || fieldsOf(fields) !== saved.current.fields) {
        const payload = { id, ...fields };
        ({ id } = await saveSource({ data: { tree, source: payload, opKey: keys.current.for('save', payload) } }));
        saved.current = { id, fields: fieldsOf(fields) };
      }
    } catch (err) {
      setError(errorText(err, t.locale));
      setBusy(false);
      return;
    }
    const removedAll = await removeFiles(id);
    const sentAll = await sendFiles(id);
    await refresh();
    setBusy(false);
    if (removedAll && sentAll) {
      keys.current.clear();
      onSaved?.(id);
      onClose();
    } else {
      setPartly(true);
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={source ? t('sources.edit') : t('sources.new')}
      width={WIDE}
      dirty={dirty}
      footer={<button type="submit" form="life-source-form" className="btn primary" disabled={busy || !title.trim() || badDate}>{t('sources.save')}</button>}
    >
      <form id="life-source-form" className="life-form" onSubmit={(e) => void submit(e)}>
        <label className="field life-field">
          <span>{t('sources.field.title')}</span>
          <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={300} placeholder={t('sources.field.title_ph')} data-autofocus required />
        </label>
        <div className="life-pair">
          <label className="field life-field">
            <span>{t('sources.field.author')}</span>
            <input className="input" value={author} onChange={(e) => setAuthor(e.target.value)} maxLength={200} />
          </label>
          <label className="field life-field">
            <span>{t('sources.field.publication')}</span>
            <input className="input" value={publication} onChange={(e) => setPublication(e.target.value)} maxLength={300} placeholder={t('sources.field.publication_ph')} />
          </label>
        </div>
        <label className="field life-field">
          <span>{t('sources.field.reference')}</span>
          <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} maxLength={500} placeholder={t('sources.field.reference_ph')} />
        </label>
        <DatePicker label={t('sources.field.date')} value={date} onChange={setDate} error={badDate ? t('events.err.not_a_date') : undefined} />
        <label className="field life-field">
          <span>{t('sources.field.note')}</span>
          <textarea className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={4000} rows={3} />
        </label>
        {projects.length > 0 && (
          <fieldset className="life-field life-link">
            <legend>{t('sources.field.document')}</legend>
            <div className="life-pair">
              <Select
                aria-label={t('sources.field.project')}
                value={project}
                onChange={(v) => { setProject(v); setDocument(''); }}
                options={[{ value: '', label: t('sources.field.no_document') }, ...projects.map((p) => ({ value: p.id, label: p.title }))]}
              />
              {project && (
                <Select
                  aria-label={t('sources.field.document')}
                  value={document}
                  onChange={setDocument}
                  options={[{ value: '', label: t('sources.field.pick_document') }, ...docs.map((d) => ({ value: d.id, label: d.title }))]}
                />
              )}
            </div>
          </fieldset>
        )}
        <div className="life-files">
          <span className="life-files-label" id={`${fid}-files`}>{t('sources.files')}</span>
          <p className="subtle life-files-hint" id={`${fid}-hint`}>{t('sources.files_hint', { count: MAX_SOURCE_FILES, size: MAX_MB })}</p>
          {(shown.length > 0 || added.length > 0) && (
            <ul className="life-file-list" aria-labelledby={`${fid}-files`}>
              {shown.map((f) => {
                const marked = removing.has(f.key);
                return (
                  <li key={f.key} data-removing={marked || undefined}>
                    <Paperclip size={13} aria-hidden />
                    <a className="life-file-name" href={`/api/source-file/${tree}/${f.key}`} target="_blank" rel="noopener noreferrer">{f.name}</a>
                    {marked && <small className="subtle">{t('sources.file.removed_on_save')}</small>}
                    {removeErrors[f.key] && <small className="err" role="alert">{t('sources.file.not_removed', { name: f.name, error: removeErrors[f.key]! })}</small>}
                    <button type="button" className="btn icon ghost" disabled={busy} onClick={() => toggleRemove(f.key)}
                      aria-label={t(marked ? 'sources.file_keep' : 'sources.file_remove', { name: f.name })} title={t(marked ? 'sources.file_keep' : 'sources.file_remove', { name: f.name })}>
                      {marked ? <Undo2 size={14} aria-hidden /> : <X size={14} aria-hidden />}
                    </button>
                  </li>
                );
              })}
              {added.map((u) => (
                <li key={`new-${u.n}`}>
                  <Paperclip size={13} aria-hidden />
                  <span className="life-file-name">{u.file.name}</span> <small className="subtle">{sizeText(u.file.size, t.locale)}</small>
                  {u.state === 'sending' && <progress max={1} value={u.share} aria-label={t('sources.file.sending', { name: u.file.name })} />}
                  {u.state === 'sent' && <small role="status">{t('sources.file.sent', { name: u.file.name })}</small>}
                  {u.state === 'failed' && <small className="err" role="alert">{t('sources.file.failed', { name: u.file.name, error: u.error ?? '' })}</small>}
                  {u.state !== 'sent' && u.state !== 'sending' && (
                    <button type="button" className="btn icon ghost" disabled={busy} onClick={() => setAdded(added.filter((x) => x.n !== u.n))}
                      aria-label={t('sources.file_drop', { name: u.file.name })} title={t('sources.file_drop', { name: u.file.name })}><X size={14} aria-hidden /></button>
                  )}
                </li>
              ))}
            </ul>
          )}
          {left > 0 && (
            <label className="btn life-pick" aria-disabled={busy || undefined}>
              <Paperclip size={15} aria-hidden /> {t('sources.files_add')}
              <input type="file" className="sr-only" multiple accept={FILE_ACCEPT} disabled={busy} aria-describedby={`${fid}-hint`}
                onChange={(ev) => { choose(ev.target.files); ev.target.value = ''; }} />
            </label>
          )}
          {problems.map((why) => <p key={why} className="err life-files-hint" role="alert">{why}</p>)}
        </div>
        {partly && <Notice>{t('sources.files_failed')}</Notice>}
        {error ? <Notice>{error}</Notice> : null}
      </form>
    </Dialog>
  );
}
