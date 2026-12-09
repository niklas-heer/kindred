// The instance's own settings (accounts table `instance_setting`, migration 0034) and the operator's audit log
// (`operator_audit`). A missing setting is its default, so an install that never opened the console behaves as before:
// any steward may make a family, and no legal page is shown.
import { LOCALES, isLocale, offeredLocales, type Locale } from '../i18n/languages.ts';
import { parseMapTilesConfig } from '../map-tiles.ts';
import { q, store, type Query } from '../store/index.ts';
import {
  DEFAULT_FAMILY_CREATION, FAMILY_CREATION, OPEN_REQUESTS_MAX, TEXT_SETTINGS, type AuditEntry, type FamilyCreation, type InstanceSettings, type LegalTexts, type PublicInstance,
} from './shared.ts';

const accounts = () => store.accounts();

type Key = (typeof TEXT_SETTINGS)[number] | 'defaultCapBytes' | 'familyCreation' | 'familiesPerAccount' | 'languages';
const COLUMN: Record<Key, string> = {
  instanceName: 'instance_name', contactEmail: 'contact_email', impressum: 'impressum', privacy: 'privacy', terms: 'terms',
  reportContact: 'report_contact', processingAgreement: 'processing_agreement', defaultCapBytes: 'default_cap_bytes', familyCreation: 'family_creation', familiesPerAccount: 'families_per_account',
  languages: 'languages',
};

/** The stored list of languages ("en,de,af"), or null for every complete one. Unknown tags are dropped; English is always in. */
const languagesOf = (v: string | undefined): Locale[] | null =>
  v === undefined ? null : LOCALES.filter((l) => l === 'en' || v.split(',').filter(isLocale).includes(l));

/** The languages this instance offers to readers: enabled by its operator, and complete. English is always one. */
export async function offeredLanguages(): Promise<Locale[]> {
  const row = await accounts().get<{ value: string }>("SELECT value FROM instance_setting WHERE key = 'languages'");
  return offeredLocales(row?.value ?? null);
}

/** A stored whole number of at least 0, or null when the row is missing or holds anything else. */
const count = (v: string | undefined) => {
  const n = Number(v);
  return v && Number.isInteger(n) && n >= 0 ? n : null;
};

/** Every setting, with the defaults for those never set. */
export async function instanceSettings(): Promise<InstanceSettings> {
  const rows = await accounts().all<{ key: string; value: string }>('SELECT key, value FROM instance_setting');
  const v = new Map(rows.map((r) => [r.key, r.value]));
  const text = (k: (typeof TEXT_SETTINGS)[number]) => v.get(COLUMN[k]) ?? '';
  const creation = v.get(COLUMN.familyCreation);
  return {
    instanceName: text('instanceName'), contactEmail: text('contactEmail'), impressum: text('impressum'), privacy: text('privacy'),
    terms: text('terms'), reportContact: text('reportContact'), processingAgreement: text('processingAgreement'),
    defaultCapBytes: count(v.get(COLUMN.defaultCapBytes)),
    familyCreation: (FAMILY_CREATION as readonly string[]).includes(creation ?? '') ? (creation as FamilyCreation) : DEFAULT_FAMILY_CREATION,
    familiesPerAccount: count(v.get(COLUMN.familiesPerAccount)),
    languages: languagesOf(v.get(COLUMN.languages)),
  };
}

export const familyCreation = async (): Promise<FamilyCreation> => (await instanceSettings()).familyCreation;

/** The statements that store `next` (a setting left empty is deleted, so it is its default again). */
export function saveSettings(next: InstanceSettings, by: string, at = Date.now()): Query[] {
  const value = (k: Key): string | null => {
    if (k === 'defaultCapBytes') return next.defaultCapBytes === null ? null : String(next.defaultCapBytes);
    if (k === 'familiesPerAccount') return next.familiesPerAccount === null ? null : String(next.familiesPerAccount);
    if (k === 'familyCreation') return next.familyCreation === DEFAULT_FAMILY_CREATION ? null : next.familyCreation;
    // Never empty: "en" alone is a choice (English only), and a deleted row means every complete language.
    if (k === 'languages') return next.languages === null ? null : LOCALES.filter((l) => l === 'en' || next.languages!.includes(l)).join(',');
    return next[k].trim() || null;
  };
  return (Object.keys(COLUMN) as Key[]).map((k) => {
    const v = value(k);
    return v === null
      ? q('DELETE FROM instance_setting WHERE key = ?', COLUMN[k])
      : q('INSERT INTO instance_setting (key, value, updated_at, updated_by) VALUES (?, ?, ?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by', COLUMN[k], v, at, by);
  });
}

/** Cloudflare Turnstile is on only with both its site key and its secret. */
export function turnstileKeys(env: Record<string, string | undefined> = process.env): { site: string; secret: string } | undefined {
  const site = env.KINDRED_TURNSTILE_SITE_KEY?.trim();
  const secret = env.KINDRED_TURNSTILE_SECRET?.trim();
  return site && secret ? { site, secret } : undefined;
}

/** Whether each form's list is full: OPEN_REQUESTS_MAX requests wait (requests.server.ts refuses the next one in its batch). */
export async function formsFull(): Promise<PublicInstance['full']> {
  const row = await accounts().get<{ family: number; data: number }>(
    "SELECT (SELECT count(*) FROM family_request WHERE status = 'open') AS family, (SELECT count(*) FROM data_request WHERE status = 'open') AS data");
  return { family: (row?.family ?? 0) >= OPEN_REQUESTS_MAX, data: (row?.data ?? 0) >= OPEN_REQUESTS_MAX };
}

export async function publicInstance(): Promise<PublicInstance> {
  const [s, full] = await Promise.all([instanceSettings(), formsFull()]);
  const site = turnstileKeys()?.site;
  const contact = s.contactEmail.trim();
  const mapTiles = parseMapTilesConfig(process.env.KINDRED_MAP_TILES);
  return {
    instanceName: s.instanceName,
    familyCreation: s.familyCreation,
    legal: { impressum: !!s.impressum.trim(), privacy: !!s.privacy.trim(), terms: !!s.terms.trim(), report: !!s.reportContact.trim(), processingAgreement: !!s.processingAgreement.trim() },
    ...(site ? { turnstileSiteKey: site } : {}),
    ...(contact ? { contactEmail: contact } : {}),
    ...(mapTiles ? { mapTiles } : {}),
    full,
  };
}

export async function legalTexts(): Promise<LegalTexts> {
  const { instanceName, contactEmail, impressum, privacy, terms, reportContact, processingAgreement } = await instanceSettings();
  const { subprocessors } = await import('../gdpr/subprocessors.ts');
  return { instanceName, contactEmail, impressum, privacy, terms, reportContact, processingAgreement, subprocessors: await subprocessors() };
}

// ---------- the audit log ----------

/** Who did something, as the log keeps them: the account (no foreign key) and the name it had then. */
export interface AuditActor { id: string; name: string }

/** The statement that logs one operator action; it goes in the same batch as the action when it can. */
export const audit = (by: AuditActor, action: string, family: string | null, detail?: Record<string, unknown>, at = Date.now()): Query =>
  q('INSERT INTO operator_audit (at, account, name, action, family, detail) VALUES (?, ?, ?, ?, ?, ?)', at, by.id, by.name, action, family, detail ? JSON.stringify(detail) : null);

export async function auditLog(limit = 200, before?: number): Promise<AuditEntry[]> {
  const rows = await accounts().all<{ id: number; at: number; name: string; action: string; family: string | null; detail: string | null }>(
    `SELECT id, at, name, action, family, detail FROM operator_audit ${before ? 'WHERE id < ?' : ''} ORDER BY id DESC LIMIT ?`, ...(before ? [before, limit] : [limit]));
  return rows;
}
