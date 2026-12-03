// IndexedDB-Speicher. Echte Daten und Demo-Daten liegen in getrennten Datenbanken.
import type { Data, Settings, StoreName } from './types';
import { DEFAULT_TYPES, defaultSettings } from './catalog';

export const STORES: StoreName[] = ['types', 'activities', 'checkins', 'standtests', 'crashes', 'events', 'meds', 'adjustments', 'snapshots'];
const VERSION = 1;

export const isDemo = () => { try { return localStorage.getItem('pc-mode') === 'demo'; } catch { return false; } };
export const setDemo = (on: boolean) => { try { localStorage.setItem('pc-mode', on ? 'demo' : 'real'); } catch { /* */ } };
const dbName = () => (isDemo() ? 'pots-compass-demo' : 'pots-compass');

let dbp: Promise<IDBDatabase> | null = null;
let openName = '';
function open(): Promise<IDBDatabase> {
  const name = dbName();
  if (dbp && openName === name) return dbp;
  openName = name;
  dbp = new Promise((res, rej) => {
    const r = indexedDB.open(name, VERSION);
    r.onupgradeneeded = () => {
      const db = r.result;
      for (const s of STORES) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' });
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  return dbp;
}
export function closeDb() { dbp?.then(d => d.close()); dbp = null; openName = ''; }

function req<T>(r: IDBRequest<T>): Promise<T> { return new Promise((res, rej) => { r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); }); }
function done(tx: IDBTransaction): Promise<void> { return new Promise((res, rej) => { tx.oncomplete = () => res(); tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error); }); }

export async function loadAll(): Promise<Data> {
  const db = await open();
  const tx = db.transaction([...STORES, 'kv'], 'readonly');
  const out: any = {};
  for (const s of STORES) out[s] = await req(tx.objectStore(s).getAll());
  const st = await req(tx.objectStore('kv').get('settings'));
  out.settings = { ...defaultSettings(), ...(st || {}) } as Settings;
  // Gewichte für neu hinzugekommene Trigger/Risikofaktoren ergänzen
  const d = defaultSettings();
  out.settings.triggerWeights = { ...d.triggerWeights, ...out.settings.triggerWeights };
  out.settings.riskWeights = { ...d.riskWeights, ...out.settings.riskWeights };
  if (!out.types.length) {
    out.types = DEFAULT_TYPES.map(t => ({ ...t }));
    await putMany('types', out.types);
  } else {
    // neu hinzugekommene Standard-Aktivitäten (z. B. Essen & Trinken) ergänzen
    const have = new Set(out.types.map((t: any) => t.id));
    const add = DEFAULT_TYPES.filter(t => !have.has(t.id)).map(t => ({ ...t }));
    const mig = out.types.filter((t: any) => t.id === 'essen' && t.category === 'Alltag').map((t: any) => ({ ...t, category: 'Essen & Trinken', name: t.name === 'Essen' ? 'Essen (normale Mahlzeit)' : t.name, tags: [...new Set([...(t.tags || []), 'mahlzeit'])] }));
    if (add.length || mig.length) {
      out.types = [...out.types.filter((t: any) => !mig.some((m: any) => m.id === t.id)), ...mig, ...add];
      await putMany('types', [...mig, ...add]);
    }
  }
  return out as Data;
}

export async function put(store: StoreName, item: any) {
  const db = await open(); const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).put(item); await done(tx);
}
export async function putMany(store: StoreName, items: any[]) {
  const db = await open(); const tx = db.transaction(store, 'readwrite');
  const os = tx.objectStore(store); for (const i of items) os.put(i); await done(tx);
}
export async function del(store: StoreName, id: string) {
  const db = await open(); const tx = db.transaction(store, 'readwrite');
  tx.objectStore(store).delete(id); await done(tx);
}
export async function saveSettings(s: Settings) {
  const db = await open(); const tx = db.transaction('kv', 'readwrite');
  tx.objectStore('kv').put(s, 'settings'); await done(tx);
}
/** Liest die aktuell gespeicherten Einstellungen und ergänzt nur die übergebenen Felder (verhindert Überschreiben mit veralteten Werten). */
export async function patchSettings(patch: Partial<Settings>) {
  const db = await open(); const tx = db.transaction('kv', 'readwrite'); const os = tx.objectStore('kv');
  const cur = await req(os.get('settings'));
  os.put({ ...defaultSettings(), ...(cur || {}), ...patch }, 'settings'); await done(tx);
}
export async function clearAll() {
  const db = await open(); const tx = db.transaction([...STORES, 'kv'], 'readwrite');
  for (const s of [...STORES, 'kv']) tx.objectStore(s).clear(); await done(tx);
}
export async function replaceAll(data: Data) {
  await clearAll();
  for (const s of STORES) if (Array.isArray((data as any)[s])) await putMany(s, (data as any)[s]);
  await saveSettings({ ...defaultSettings(), ...data.settings });
}
export async function requestPersist() {
  try { if (navigator.storage?.persist) return await navigator.storage.persist(); } catch { /* */ }
  return false;
}
