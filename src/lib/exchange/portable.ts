// Gramps treats some Kindred extensions as custom events and records others as import errors.
// Run this on Kindred's own completed GEDCOM only, after the writer used its ids to attach details.
export function forOtherPrograms(text: string): string {
  const out: string[] = [];
  let omitBelow: number | undefined;
  let betrothal = false;
  for (const raw of text.split('\r\n')) {
    const m = /^(\d+) (\S+)(?: (.*))?$/.exec(raw);
    if (!m) continue;
    const level = Number(m[1]);
    if (omitBelow !== undefined && level > omitBelow) continue;
    omitBelow = undefined;
    if (level === 0) betrothal = false;
    const [, , tag, value] = m;
    if (tag === '_KINDRED_BEGAN') {
      if (betrothal) out.push('1 ENGA');
      else out.push('1 EVEN', '2 TYPE Partnership began');
    } else if (tag === '_KINDRED_END') {
      if (value === 'annulment') out.push('1 ANUL');
      else out.push('1 EVEN', '2 TYPE Partnership ended' + (value ? ' (' + value + ')' : ''));
    } else if (tag.startsWith('_KINDRED_')) {
      if (level === 1 && tag === '_KINDRED_KIND') betrothal = value === 'betrothal';
      omitBelow = level;
    } else out.push(raw);
  }
  return out.join('\r\n') + '\r\n';
}
