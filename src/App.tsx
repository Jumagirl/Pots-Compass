import React, { useEffect, useState } from 'react';
import { StoreProvider, useStore, daysSince } from './store';
import { Btn, I, Sheet, Toast } from './ui/common';
import { Dashboard } from './pages/Dashboard';
import { Activities, ActivityForm, QuickActivities } from './pages/Activities';
import { CheckInForm, CrashForm, StandTestPanel, Symptoms } from './pages/Symptoms';
import { Calendar } from './pages/Calendar';
import { Forecast } from './pages/Forecast';
import { Analyses } from './pages/Analyses';
import { Settings } from './pages/Settings';
import { safetyAlerts } from './model/advice';
import type { ActivityType } from './types';
import { MicIcon, Saved, VoicePanel } from './pages/Voice';
import { ReviewPanel } from './pages/Review';

const PAGES = [
  { key: 'dashboard', label: 'Dashboard', icon: I.home },
  { key: 'aktivitaeten', label: 'Aktivitäten', short: 'Aktivi\u00adtäten', icon: I.act },
  { key: 'symptome', label: 'Symptome', icon: I.sym },
  { key: 'kalender', label: 'Kalender', icon: I.cal },
  { key: 'prognose', label: 'Prognose', icon: I.prog },
  { key: 'analysen', label: 'Analysen', icon: I.ana },
  { key: 'einstellungen', label: 'Einstellungen', short: 'Einstel\u00adlungen', icon: I.set },
];
const pageFromHash = () => { const h = location.hash.replace('#/', ''); return PAGES.some(p => p.key === h) ? h : 'dashboard'; };

function Shell() {
  const { data, now, setSettings, demo, switchDemo, toastMsg, remove } = useStore();
  const [page, setPage] = useState(pageFromHash());
  const [quick, setQuick] = useState<null | 'menu' | 'checkin' | 'crash' | 'stehtest' | 'voice' | 'review'>(() => {
    // Kurzbefehle vom App-Symbol: ?voice=1 bzw. ?checkin=1
    const q = new URLSearchParams(location.search);
    return q.get('review') ? 'review' : q.get('voice') ? 'voice' : q.get('checkin') ? 'checkin' : null;
  });
  const [undo, setUndo] = useState<Saved | null>(null);
  useEffect(() => { if (location.search) history.replaceState(null, '', location.pathname + location.hash); }, []);
  useEffect(() => { if (!undo) return; const h = setTimeout(() => setUndo(null), 10000); return () => clearTimeout(h); }, [undo]);
  const [pick, setPick] = useState<ActivityType | null>(null);
  useEffect(() => { const h = () => setPage(pageFromHash()); window.addEventListener('hashchange', h); return () => window.removeEventListener('hashchange', h); }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = data.settings.theme;
    document.documentElement.classList.toggle('simple', data.settings.simple);
    document.querySelector('meta[name=theme-color]')?.setAttribute('content', data.settings.theme === 'dark' ? '#0f1419' : '#f4f6f8');
  }, [data.settings.theme, data.settings.simple]);
  const go = (p: string) => { location.hash = '#/' + p; window.scrollTo(0, 0); };
  const alerts = safetyAlerts(data, now);
  const backupDue = !demo && data.checkins.length > 5 && daysSince(data.settings.lastBackup) >= data.settings.backupDays;
  const title = PAGES.find(p => p.key === page)!.label;
  const checkKind = new Date(now).getHours() < 15 ? 'morgen' : 'abend';

  if (!data.settings.onboarded && !demo) return <Onboarding onStart={() => setSettings({ onboarded: true })} onDemo={async () => { await setSettings({ onboarded: true }); await switchDemo(true); }} />;
  return (
    <div className="app">
      <header className="top">
        <h1>{page === 'dashboard' ? <>POTS <span>Compass</span></> : title}</h1>
        {demo && <button className="demo-badge" onClick={() => go('einstellungen')}>DEMO</button>}
        <button className="icon-btn mic-top" aria-label="Sprechen" onClick={() => {
          // abends ohne Abend-Check-in: Tagesrückblick im Gespräch, sonst kurz etwas sagen
          const h = new Date().getHours(); const eveningDone = data.checkins.some(c => c.ts > Date.now() - 8 * 3600_000 && new Date(c.ts).getHours() >= 16);
          setQuick(h >= 18 && !eveningDone ? 'review' : 'voice');
        }}><MicIcon /></button>
        <button className="icon-btn" aria-label="Einstellungen" onClick={() => go('einstellungen')}>{I.set}</button>
      </header>
      {alerts.map(a => (
        <div key={a.id} className={`alert ${a.level}`} role="alert">
          <div>{a.text}</div>
          <div className="row gap">{a.level === 'notfall' && <a className="btn danger small" href="tel:112">112 anrufen</a>}<button className="link" onClick={() => setSettings({ dismissedWarnings: [...data.settings.dismissedWarnings, a.id] })}>Gelesen</button></div>
        </div>
      ))}
      {backupDue && <div className="alert info small row between"><span>Zeit für ein Backup deiner Daten.</span><button className="link" onClick={() => go('einstellungen')}>Jetzt</button></div>}
      <main>
        {page === 'dashboard' && <Dashboard go={go} quick={k => setQuick(k as any)} />}
        {page === 'aktivitaeten' && <Activities />}
        {page === 'symptome' && <Symptoms />}
        {page === 'kalender' && <Calendar />}
        {page === 'prognose' && <Forecast />}
        {page === 'analysen' && <Analyses />}
        {page === 'einstellungen' && <Settings />}
      </main>
      {(page === 'dashboard' || page === 'aktivitaeten') && <button className="fab" aria-label="Schnell erfassen" onClick={() => setQuick('menu')}>{I.plus}</button>}
      <nav className="bottom">
        {PAGES.map(p => <button key={p.key} className={page === p.key ? 'on' : ''} onClick={() => go(p.key)} aria-label={p.label}>{p.icon}<span>{(p as any).short ?? p.label}</span></button>)}
      </nav>
      <Sheet open={quick === 'menu'} onClose={() => setQuick(null)} title="Schnell erfassen">
        <div className="grid2"><Btn onClick={() => setQuick('voice')}>🎙 Kurz sagen</Btn><Btn onClick={() => setQuick('review')}>🗣 Tagesrückblick</Btn></div>
        <div className="grid2">
          <Btn kind="soft" onClick={() => setQuick('checkin')}>{checkKind === 'morgen' ? 'Morgen' : 'Abend'}-Check-in</Btn>
          <Btn kind="soft" onClick={() => setQuick('stehtest')}>Stehtest</Btn>
          <Btn kind="soft" onClick={() => setQuick('crash')}>Crash</Btn>
          <Btn kind="ghost" onClick={() => { setQuick(null); go('kalender'); }}>Termin</Btn>
        </div>
        <div className="label">Aktivität (Favoriten)</div>
        <QuickActivities onPick={t => { setQuick(null); setTimeout(() => setPick(t), 50); }} />
      </Sheet>
      <Sheet open={quick === 'checkin'} onClose={() => setQuick(null)} title="Check-in"><CheckInForm kind={checkKind} onDone={() => setQuick(null)} /></Sheet>
      <Sheet open={quick === 'crash'} onClose={() => setQuick(null)} title="Crash dokumentieren"><CrashForm onDone={() => setQuick(null)} /></Sheet>
      <Sheet open={quick === 'stehtest'} onClose={() => setQuick(null)} title="Stehtest"><StandTestPanel onDone={() => setQuick(null)} /></Sheet>
      <Sheet open={!!pick} onClose={() => setPick(null)} title="Aktivität erfassen">{pick && <ActivityForm type={pick} onDone={() => setPick(null)} />}</Sheet>
      <Sheet open={quick === 'voice'} onClose={() => setQuick(null)} title="Sprechen">{quick === 'voice' && <VoicePanel onReview={() => setQuick('review')} onDone={s => { setQuick(null); if (s && s.length) setUndo(s); }} />}</Sheet>
      <Sheet open={quick === 'review'} onClose={() => setQuick(null)} title="Tagesrückblick">{quick === 'review' && <ReviewPanel onQuick={() => setQuick('voice')} onDone={s => { setQuick(null); if (s && s.length) setUndo(s); }} />}</Sheet>
      {undo && <div className="undo" role="status"><span>Gespeichert</span><button onClick={async () => { const u = undo; setUndo(null); for (const x of u) await remove(x.store, x.id); }}>Rückgängig</button></div>}
      <Toast msg={toastMsg} />
    </div>
  );
}

function Onboarding({ onStart, onDemo }: { onStart: () => void; onDemo: () => void }) {
  return (
    <div className="onboard">
      <h1>POTS <span>Compass</span></h1>
      <p>Dein persönliches Frühwarn- und Energiemanagement für POTS.</p>
      <ul className="list">
        <li>Belastungen und Symptome in Sekunden erfassen</li>
        <li>Geschätzte Energiereserve und transparenter Crash-Risikoindex</li>
        <li>Termine vorausschauend planen und Szenarien durchspielen</li>
        <li>Lernt aus deinen eigenen Daten – nachvollziehbar und korrigierbar</li>
      </ul>
      <div className="alert info small">Alle Daten bleiben nur auf diesem Gerät. Die App ersetzt keine ärztliche Untersuchung und stellt keine Diagnosen. Bei akuten schweren Beschwerden: Notruf 112.</div>
      <Btn full onClick={onStart}>Mit meinen Daten starten</Btn>
      <Btn full kind="ghost" onClick={onDemo}>Erst die Demo ansehen</Btn>
      <p className="muted tiny">Die Demo nutzt fiktive Daten in einem getrennten Speicher. Du kannst jederzeit unter Einstellungen wechseln.</p>
    </div>
  );
}

export function App() { return <StoreProvider><Shell /></StoreProvider>; }
