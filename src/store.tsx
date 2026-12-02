// App-Zustand: lädt aus IndexedDB, berechnet Modell neu, führt Lernen & Crash-Erkennung automatisch aus.
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Adjustment, Data, Settings, StoreName } from './types';
import * as db from './db';
import { run, EngineResult } from './model/engine';
import { detectCrashes } from './model/crash';
import { insights, Insights, learn } from './model/learning';
import { makeDemo } from './demo';
import { dayKey, dayStart, DAY, round } from './util';

interface Store {
  data: Data; r: EngineResult; ins: Insights; now: number; demo: boolean;
  save: (s: StoreName, item: any) => Promise<void>;
  saveMany: (s: StoreName, items: any[]) => Promise<void>;
  remove: (s: StoreName, id: string) => Promise<void>;
  setSettings: (p: Partial<Settings>) => Promise<void>;
  switchDemo: (on: boolean) => Promise<void>;
  replace: (d: Data) => Promise<void>;
  wipe: () => Promise<void>;
  toast: (m: string) => void;
  toastMsg: string | null;
}
const Ctx = createContext<Store | null>(null);
export const useStore = () => useContext(Ctx)!;

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<Data | null>(null);
  const [now, setNow] = useState(Date.now());
  const [demo, setDemoState] = useState(db.isDemo());
  const [toastMsg, setToast] = useState<string | null>(null);
  const tRef = useRef<any>();
  const toast = useCallback((m: string) => { setToast(m); clearTimeout(tRef.current); tRef.current = setTimeout(() => setToast(null), 2600); }, []);

  const reload = useCallback(async () => { setData(await db.loadAll()); setNow(Date.now()); }, []);
  useEffect(() => {
    (async () => {
      if (db.isDemo()) { const d = await db.loadAll(); if (!d.checkins.length) await db.replaceAll(makeDemo()); }
      await reload(); db.requestPersist();
    })();
    const iv = setInterval(() => setNow(Date.now()), 60_000);
    const vis = () => document.visibilityState === 'visible' && setNow(Date.now());
    document.addEventListener('visibilitychange', vis);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', vis); };
  }, [reload]);

  const r = useMemo(() => (data ? run(data, now) : null), [data, now]);
  const ins = useMemo(() => (data && r ? insights(data, r) : null), [data, r]);

  // Automatische Crash-Erkennung & Lernen, wenn sich Einträge ändern (nicht bei reinen Einstellungsänderungen)
  const sig = data ? [data.activities.length, data.checkins.length, data.crashes.length, data.standtests.length,
    data.checkins.reduce((a, c) => a + c.ts / 1e6 + Object.values(c.symptoms).reduce((x, y) => x + y, 0) + (c.syncope || 0) * 7 + (c.capacity ?? 0) * 3, 0),
    data.activities.reduce((a, x) => a + x.start / 1e6 + x.durationMin, 0), data.crashes.map(c => c.status).join('')].join('|') : '';
  const lastSig = useRef('');
  useEffect(() => {
    if (!data || !r || sig === lastSig.current) return;
    lastSig.current = sig;
    const h = setTimeout(async () => {
      let changed = false;
      if (data.settings.autoCrash) {
        const { create, update, remove } = detectCrashes(data, r);
        if (create.length || update.length) { await db.putMany('crashes', [...create, ...update]); changed = true; if (create.length) toast(`${create.length === 1 ? 'Möglicher Crash' : `${create.length} mögliche Crashs`} erkannt – bitte unter Symptome → Crashs prüfen`); }
        for (const id of remove) { await db.del('crashes', id); changed = true; }
      }
      // Lernen höchstens einmal pro Tag, damit Anpassungen schrittweise und nachvollziehbar bleiben
      if (data.settings.autoLearn && data.settings.lastLearn !== dayKey(now)) {
        const L = learn(data, r);
        if (L.types.length) await db.putMany('types', L.types);
        if (L.adjustments.length) await db.putMany('adjustments', L.adjustments);
        await db.saveSettings({ ...data.settings, ...L.settings, lastLearn: dayKey(now) });
        changed = true;
      }
      // Prognose-Schnappschuss (einmal pro Tag) für den späteren Vergleich Vorhersage ↔ Verlauf
      const made = dayKey(now);
      if (!data.snapshots.some(s => s.made === made) && r.risk.quality >= 0.3) {
        await db.putMany('snapshots', r.forecast.slice(1).map(f => ({ id: `${made}_${f.key}`, made, forDay: f.key, risk: f.risk.index, energy: round(f.eMorning) })));
        changed = true;
      }
      if (changed) await reload();
    }, 600);
    return () => clearTimeout(h);
  }, [sig, data, r, now, reload, toast]);

  const api: Omit<Store, 'data' | 'r' | 'ins' | 'now' | 'demo' | 'toastMsg'> = {
    save: async (s, item) => { await db.put(s, item); await reload(); },
    saveMany: async (s, items) => { await db.putMany(s, items); await reload(); },
    remove: async (s, id) => { await db.del(s, id); await reload(); },
    setSettings: async p => { if (!data) return; await db.saveSettings({ ...data.settings, ...p }); await reload(); },
    switchDemo: async on => {
      db.closeDb(); db.setDemo(on); setDemoState(on); lastSig.current = '';
      if (on) { const d = await db.loadAll(); if (!d.checkins.length) await db.replaceAll(makeDemo()); }
      await reload();
    },
    replace: async d => { await db.replaceAll(d); lastSig.current = ''; await reload(); },
    wipe: async () => { await db.clearAll(); lastSig.current = ''; await reload(); },
    toast,
  };

  if (!data || !r || !ins) return <div className="loading">POTS Compass wird geladen …</div>;
  return <Ctx.Provider value={{ data, r, ins, now, demo, toastMsg, ...api }}>{children}</Ctx.Provider>;
}

export function isAdjActive(a: Adjustment) { return a.active; }
export const daysSince = (t?: number) => (t ? Math.floor((dayStart(Date.now()) - dayStart(t)) / DAY) : Infinity);
