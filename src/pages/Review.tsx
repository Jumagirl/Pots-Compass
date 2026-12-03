// Tagesrückblick im Gespräch: frei erzählen, die App fragt nur nach, was fehlt (laut vorgelesen), und trägt alles ein.
import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { Btn } from '../ui/common';
import type { ActivityEntry, CheckIn, Crash, Data } from '../types';
import { dayWord, durationIn, isEnd, isSkip, litersIn, numbersIn, parseSpeech, yesNo, ParseResult } from '../model/voice';
import { symLabel, trigLabel } from '../catalog';
import { dayStart, fmtMin, fmtTime, HOUR, uid } from '../util';
import { MicIcon, Saved, speechSupported } from './Voice';
import { pauseMs, startDictation } from '../ui/dictation';

// ---------- Sprachausgabe & -erkennung ----------
function speak(text: string): Promise<void> {
  return new Promise(res => {
    const ss = (window as any).speechSynthesis as SpeechSynthesis | undefined;
    if (!ss) return res();
    try {
      ss.cancel();
      const u = new SpeechSynthesisUtterance(text); u.lang = 'de-DE'; u.rate = 1.0;
      const de = ss.getVoices().filter(x => x.lang?.toLowerCase().startsWith('de')); const v = de.find(x => x.localService) || de[0]; if (v) u.voice = v; // bevorzugt Stimme auf dem Gerät
      let done = false; const fin = () => { if (!done) { done = true; res(); } };
      u.onend = fin; u.onerror = fin;
      setTimeout(fin, text.length * 80 + 2500); // Sicherheitsnetz, falls onend nicht kommt
      ss.speak(u);
    } catch { res(); }
  });
}
/** Zuhören bis zur Stille. Bei einem Fehler wird schon Gesagtes trotzdem als Antwort übernommen (onPartialError zeigt den Hinweis). */
function listenOnce(onInterim: (t: string) => void, recRef: React.MutableRefObject<any>, silenceMs: number, onPartialError?: (code: string) => void): Promise<string> {
  return new Promise((res, rej) => {
    if (!speechSupported()) return rej(new Error('nosupport'));
    let errCode: string | null = null;
    recRef.current = startDictation({
      silenceMs,
      onText: (f, i) => onInterim((f + ' ' + i).trim()),
      onError: code => { errCode = code; },
      onEnd: f => { const t = f.trim(); if (t) { if (errCode) onPartialError?.(errCode); res(t); } else if (errCode) rej(new Error(errCode)); else res(''); },
    });
  });
}

// ---------- Zustand ----------
interface Acc { activities: ActivityEntry[]; durStated: boolean[]; timeStated: boolean[]; checkin: CheckIn; crash?: Crash; warnings: string[]; text: string[] }
function newAcc(now: number): Acc {
  return { activities: [], durStated: [], timeStated: [], checkin: { id: uid(), ts: now, kind: new Date(now).getHours() < 13 ? 'morgen' : 'abend', symptoms: {}, triggers: [], warnings: [] }, warnings: [], text: [] };
}
function merge(acc: Acc, r: ParseResult, withActivities = true) {
  if (withActivities) r.activities.forEach((a, i) => { if (!acc.activities.some(x => x.typeId === a.typeId && Math.abs(x.start - a.start) < 30 * 60000)) { acc.activities.push(a); acc.durStated.push(r.durStated[i]); acc.timeStated.push(r.timeStated[i]); } });
  if (r.checkin) {
    const c = r.checkin, k = acc.checkin;
    Object.assign(k.symptoms, c.symptoms);
    for (const f of ['sleepHours', 'sleepQuality', 'capacity', 'presyncope', 'syncope', 'syncopeSlowRecovery', 'hrRest', 'hrLying', 'hrSitting', 'hrStanding', 'spo2', 'fluidsL', 'food', 'electrolytes', 'period'] as const) if (c[f] !== undefined) (k as any)[f] = c[f];
    k.triggers = [...new Set([...k.triggers, ...c.triggers])]; k.warnings = [...new Set([...k.warnings, ...c.warnings])];
  }
  if (r.crash && !acc.crash) acc.crash = r.crash;
  acc.warnings = [...new Set([...acc.warnings, ...r.warnings])];
}
const has = (v: unknown) => v !== undefined;

interface Q { key: string; text: string; handle: (ans: string, acc: Acc, data: Data) => void }
function nextQuestion(acc: Acc, asked: Set<string>, data: Data, now: number): Q | null {
  const morning = new Date(now).getHours() < 13; const k = acc.checkin; const core = data.settings.coreSymptoms;
  const qs: Q[] = [];
  qs.push({ key: 'intro', text: morning ? 'Guten Morgen! Wie hast du geschlafen, und wie geht es dir gerade?' : 'Erzähl mir, was du heute gemacht hast und wie es dir geht.', handle: (a, acc, d) => merge(acc, parseSpeech(a, d, now)) });
  if (!morning) qs.push({ key: 'mehr', text: 'Hast du heute noch etwas anderes gemacht?', handle: (a, acc, d) => { if (yesNo(a) === false && a.split(' ').length <= 3) return; merge(acc, parseSpeech(a, d, now)); } });
  acc.activities.forEach((x, i) => { if (!acc.durStated[i]) qs.push({ key: 'dur:' + x.id, text: `Wie lange ungefähr: ${x.name}?`, handle: a => { const m = durationIn(a) ?? (numbersIn(a, 300)[0] !== undefined ? numbersIn(a, 300)[0] * (/(stunde|std)/.test(a) ? 60 : 1) : undefined); if (m) { x.durationMin = Math.max(1, Math.round(m)); if (!acc.timeStated[i]) x.start = now - x.durationMin * 60000; acc.durStated[i] = true; } } }); });
  if (morning && !has(k.sleepHours)) qs.push({ key: 'sleep', text: 'Wie viele Stunden hast du ungefähr geschlafen, und wie gut, von 0 bis 10?', handle: (a, acc, d) => { merge(acc, parseSpeech(a, d, now), false); const n = numbersIn(a, 14); if (!has(acc.checkin.sleepHours) && n[0] !== undefined) acc.checkin.sleepHours = n[0]; if (!has(acc.checkin.sleepQuality) && n[1] !== undefined && n[1] <= 10) acc.checkin.sleepQuality = n[1]; } });
  const missing = core.filter(s => !has(k.symptoms[s]));
  const groups = [missing.slice(0, 3), missing.slice(3, 6)].filter(g => g.length);
  groups.forEach((g, gi) => {
    const names = g.map(symLabel); const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' und ' + names[names.length - 1] : names[0];
    qs.push({ key: 'sym' + gi + g.join(','), text: `Wie stark ${g.length > 1 ? 'sind' : 'ist'} gerade ${list}? ${g.length > 1 ? 'Jeweils ' : ''}von 0 bis 10.`, handle: (a, acc, d) => {
      const before = Object.keys(acc.checkin.symptoms).length; merge(acc, parseSpeech(a, d, now), false);
      const named = Object.keys(acc.checkin.symptoms).length > before;
      const nums = numbersIn(a, 10);
      if (!named && nums.length) g.forEach((s, i) => { if (i < nums.length) acc.checkin.symptoms[s] = nums[i]; }); // eine einzelne Zahl gilt nur für das erste Symptom, nach dem Rest wird erneut gefragt
      else if (!named && /(alles gut|gar nicht|nichts|keine|kaum)/i.test(a)) g.forEach(s => { acc.checkin.symptoms[s] = /kaum/i.test(a) ? 1 : 0; });
    } });
  });
  if (!has(k.capacity)) qs.push({ key: 'cap', text: 'Wie belastbar fühlst du dich gerade, von 0 bis 10?', handle: a => { const n = numbersIn(a, 10)[0]; if (n !== undefined) acc.checkin.capacity = n; } });
  if (!morning) {
    if (!has(k.fluidsL)) qs.push({ key: 'fluids', text: 'Wie viel hast du heute ungefähr getrunken?', handle: a => { const l = litersIn(a); if (l !== undefined) acc.checkin.fluidsL = l; } });
    if (!has(k.electrolytes)) qs.push({ key: 'elec', text: 'Hast du heute Elektrolyte genommen?', handle: a => { const y = yesNo(a); if (y !== undefined) acc.checkin.electrolytes = y; } });
    if (!has(k.food)) qs.push({ key: 'food', text: 'Hast du heute genug gegessen?', handle: a => { if (/(teilweise|halbwegs|geht so|einigermaßen|so mittel)/i.test(a)) acc.checkin.food = 'teilweise'; else { const y = yesNo(a); if (y !== undefined) acc.checkin.food = y ? 'ausreichend' : 'wenig'; } } });
    if (!has(k.presyncope) && !has(k.syncope)) qs.push({ key: 'sync', text: 'Warst du heute kurz davor umzukippen, oder bist du umgekippt?', handle: (a, acc, d) => { merge(acc, parseSpeech(a, d, now), false); if (!has(acc.checkin.presyncope) && !has(acc.checkin.syncope)) { const y = yesNo(a); if (y === false) { acc.checkin.presyncope = 0; acc.checkin.syncope = 0; } else if (y === true) acc.checkin.presyncope = Math.max(1, numbersIn(a, 10)[0] ?? 1); } } });
    if (data.settings.cycleTracking && !has(k.period)) qs.push({ key: 'period', text: 'Hast du heute deine Periode?', handle: a => { const y = yesNo(a); if (y !== undefined) acc.checkin.period = y; } });
    qs.push({ key: 'trig', text: 'Gab es heute noch etwas Besonderes, zum Beispiel Hitze, Stress, Schmerzen oder einen Infekt?', handle: (a, acc, d) => { if (yesNo(a) === false && a.split(' ').length <= 3) return; merge(acc, parseSpeech(a, d, now), false); } });
  }
  return qs.find(q => !asked.has(q.key)) || null;
}

/** Aktivitäten ohne genannte Tageszeit nacheinander über den Tag verteilen (Reihenfolge wie erzählt). */
function schedule(acc: Acc, data: Data, now: number) {
  const idx = acc.activities.map((_, i) => i).filter(i => !acc.timeStated[i]);
  if (!idx.length) return;
  const GAP = 30 * 60000;
  // in Erzählreihenfolge: nach einer Aktivität mit genannter Tageszeit geht es danach weiter
  let cursor = dayStart(now) + (data.settings.sleepEnd + 1.5) * HOUR;
  acc.activities.forEach((a, i) => {
    if (acc.timeStated[i]) { cursor = Math.max(cursor, a.start + a.durationMin * 60000 + GAP); return; }
    a.start = Math.round(cursor / 60000) * 60000; cursor = a.start + a.durationMin * 60000 + GAP;
  });
  // passt es nicht bis jetzt, die nicht zeitlich genannten von „jetzt“ rückwärts legen
  if (idx.some(i => acc.activities[i].start + acc.activities[i].durationMin * 60000 > now)) { let t = now; for (const i of [...idx].reverse()) { t -= acc.activities[i].durationMin * 60000; acc.activities[i].start = t; } }
}

function summaryLines(acc: Acc): string[] {
  const k = acc.checkin; const out: string[] = [];
  const sym = Object.entries(k.symptoms).map(([s, v]) => `${symLabel(s)} ${v}`); if (sym.length) out.push('Symptome: ' + sym.join(', '));
  const ex = [has(k.sleepHours) ? `Schlaf ${k.sleepHours} h` : '', has(k.sleepQuality) ? `Schlafqualität ${k.sleepQuality}` : '', has(k.capacity) ? `Belastbarkeit ${k.capacity}` : '', has(k.fluidsL) ? `${k.fluidsL} l getrunken` : '', k.food ? `gegessen: ${k.food}` : '', has(k.electrolytes) ? (k.electrolytes ? 'Elektrolyte ja' : 'keine Elektrolyte') : '', has(k.presyncope) ? `Präsynkopen ${k.presyncope}` : '', k.syncope ? `Synkopen ${k.syncope}` : '', k.period ? 'Periode' : '', ...k.triggers.map(trigLabel)].filter(Boolean);
  if (ex.length) out.push(ex.join(' · '));
  if (acc.crash) { const c = acc.crash; const n = Date.now(); out.push(`Crash ab ${c.start < n - 30 * 60000 ? dayWord(c.start, n) + fmtTime(c.start) + ' Uhr' : 'jetzt'}${c.end ? ' (vorbei)' : ''} · Schwere ${c.severity}${c.bedbound ? ' · bettlägerig' : ''}`); }
  return out;
}

export function ReviewPanel({ onDone, onQuick }: { onDone: (s: Saved | null) => void; onQuick: () => void }) {
  const { data, saveMany, setSettings, now } = useStore();
  const consent = data.settings.voiceConsent;
  const [phase, setPhase] = useState<'consent' | 'talk' | 'summary'>(consent === true && speechSupported() ? 'talk' : consent === false || !speechSupported() ? 'talk' : 'consent');
  // Spracherkennung nur mit ausdrücklicher Zustimmung – sonst wird ausschließlich getippt
  const voiceOn = useRef(consent === true && speechSupported());
  const ended = useRef(false); const pending = useRef<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [paused, setPaused] = useState(false);
  const [log, setLog] = useState<{ who: 'app' | 'ich'; text: string }[]>([]);
  const [status, setStatus] = useState<'spricht' | 'hoert' | 'denkt' | 'wartet'>('denkt');
  const [interim, setInterim] = useState('');
  const [typed, setTyped] = useState('');
  const [left, setLeft] = useState(5);
  const [, force] = useState(0);
  const acc = useRef<Acc>(newAcc(now)); const asked = useRef(new Set<string>());
  const recRef = useRef<any>(null); const alive = useRef(true); const current = useRef<Q | null>(null);
  const waitTyped = useRef<((t: string) => void) | null>(null);

  const chatRef = useRef<HTMLDivElement>(null);
  useEffect(() => { chatRef.current?.scrollTo({ top: 99999, behavior: 'smooth' }); }, [log, interim]);
  useEffect(() => () => { alive.current = false; try { recRef.current?.abort(); } catch { /* */ } try { (window as any).speechSynthesis?.cancel(); } catch { /* */ } }, []);

  const finish = (msg = 'Danke! Hier ist deine Zusammenfassung.') => {
    if (ended.current) return; ended.current = true;
    try { recRef.current?.abort(); } catch { /* */ }
    if (waitTyped.current) { const w = waitTyped.current; waitTyped.current = null; w(''); }
    schedule(acc.current, data, Date.now()); setPhase('summary'); setLeft(5); speak(msg);
  };

  // Antwort auf aktuelle Frage verarbeiten
  const answer = (text: string) => {
    const q = current.current; if (!q) return;
    setLog(l => [...l, { who: 'ich', text: text || '…' }]);
    acc.current.text.push(text);
    if (isEnd(text)) { asked.current.add(q.key); const r = parseSpeech(text, data, now); if (r.understood) q.handle(text, acc.current, data); return 'end'; }
    if (!isSkip(text) && text.trim()) q.handle(text, acc.current, data);
    asked.current.add(q.key);
    return 'next';
  };

  const stop = () => !alive.current || ended.current;
  const waitForTyped = () => new Promise<string>(r => { waitTyped.current = r; });
  const loop = async () => {
    while (!stop()) {
      const q = nextQuestion(acc.current, asked.current, data, now);
      if (!q) { finish(); return; }
      current.current = q; pending.current = null;
      setLog(l => [...l, { who: 'app', text: q.text }]); setStatus('spricht'); setInterim('');
      await speak(q.text); if (stop()) return;
      let text = pending.current ?? '';
      if (!pending.current) {
        if (voiceOn.current) {
          setStatus('hoert');
          const p = data.settings.voicePause ?? 6;
          const long = q.key === 'intro' || q.key === 'mehr' || q.key === 'trig';
          const silence = p === 0 ? Infinity : long ? pauseMs(p) : Math.min(pauseMs(p), 3500);
          const partialErr = (code: string) => { setErr(code === 'network' ? 'Verbindung zur Spracherkennung unterbrochen – das bisher Gesagte habe ich übernommen.' : 'Spracherkennung unterbrochen – das bisher Gesagte habe ich übernommen.'); if (code === 'not-allowed' || code === 'restart-loop') voiceOn.current = false; };
          try { text = await Promise.race([listenOnce(setInterim, recRef, silence, partialErr), waitForTyped()]); }
          catch (e: any) {
            const m: Record<string, string> = { 'not-allowed': 'Kein Zugriff aufs Mikrofon. Bitte in Chrome das Mikrofon für diese Seite erlauben – oder tippe deine Antwort.', network: 'Die Spracherkennung braucht Internet. Du kannst die Antwort tippen.', nosupport: 'Spracherkennung nicht verfügbar. Bitte tippe deine Antwort.', 'restart-loop': 'Das Mikrofon scheint belegt zu sein (z. B. durch Bluetooth oder eine andere App). Bitte tippe deine Antwort.' };
            setErr(m[e?.message] || 'Die Spracherkennung hat nicht geklappt. Tippe aufs Mikrofon oder schreib deine Antwort.');
            if (e?.message === 'not-allowed' || e?.message === 'nosupport' || e?.message === 'restart-loop') voiceOn.current = false;
            setStatus('wartet'); text = await waitForTyped();
          }
          waitTyped.current = null; try { recRef.current?.abort(); } catch { /* */ }
          if (stop()) return;
          if (!text) { setStatus('wartet'); text = await waitForTyped(); waitTyped.current = null; }
        } else { setStatus('wartet'); text = await waitForTyped(); waitTyped.current = null; }
      }
      if (stop()) return;
      setErr(null); setStatus('denkt'); force(x => x + 1);
      const res = answer(text);
      // Warnzeichen: sofort Hinweis statt weiterer Fragen
      if (acc.current.warnings.length) { finish('Du hast Warnzeichen genannt. Bei akuten, schweren Beschwerden ruf bitte sofort den Notruf eins eins zwei.'); return; }
      if (res === 'end') { finish(); return; }
    }
  };
  const startedRef = useRef(false);
  useEffect(() => { if (phase === 'talk' && !startedRef.current) { startedRef.current = true; loop(); } }, [phase]); // eslint-disable-line

  const submit = (t: string) => {
    if (waitTyped.current) { const w = waitTyped.current; waitTyped.current = null; w(t); setTyped(''); return; }
    // während des Vorlesens: Antwort/Überspringen vormerken und Vorlesen abbrechen
    if (status === 'spricht') { pending.current = t; setTyped(''); try { (window as any).speechSynthesis?.cancel(); } catch { /* */ } }
  };
  const retryListen = async () => {
    if (!voiceOn.current) return;
    setStatus('hoert'); setErr(null);
    try { const p = data.settings.voicePause ?? 6; const t = await listenOnce(setInterim, recRef, p === 0 ? Infinity : pauseMs(p)); if (t) submit(t); else setStatus('wartet'); }
    catch (e: any) { setErr(e?.message === 'not-allowed' ? 'Kein Zugriff aufs Mikrofon – bitte in Chrome erlauben oder tippen.' : e?.message === 'network' ? 'Kein Internet für die Spracherkennung – bitte tippen.' : 'Hat nicht geklappt – bitte noch einmal oder tippen.'); setStatus('wartet'); }
  };

  const save = async () => {
    const a = acc.current; const saved: Saved = [];
    a.activities.forEach(x => (x.note = `Tagesrückblick: „${a.text.join(' / ')}“`.slice(0, 600)));
    if (a.activities.length) { await saveMany('activities', a.activities); a.activities.forEach(x => saved.push({ store: 'activities', id: x.id })); }
    const k = a.checkin; const hasCk = Object.keys(k.symptoms).length || ['sleepHours', 'sleepQuality', 'capacity', 'fluidsL', 'food', 'electrolytes', 'presyncope', 'syncope', 'period'].some(f => (k as any)[f] !== undefined) || k.triggers.length || k.warnings.length;
    if (hasCk) { k.ts = Date.now(); k.note = `Tagesrückblick: „${a.text.join(' / ')}“`.slice(0, 600); await saveMany('checkins', [k]); saved.push({ store: 'checkins', id: k.id }); }
    if (a.crash) { await saveMany('crashes', [a.crash]); saved.push({ store: 'crashes', id: a.crash.id }); }
    onDone(saved);
  };
  useEffect(() => {
    if (phase !== 'summary' || paused || acc.current.warnings.length || (!acc.current.activities.length && !summaryLines(acc.current).length)) return;
    if (left <= 0) { save(); return; }
    const h = setTimeout(() => setLeft(l => l - 1), 1000); return () => clearTimeout(h);
  }, [phase, left, paused]); // eslint-disable-line

  if (phase === 'consent') return (
    <div className="voice">
      {speechSupported() ? <>
        <p>Für den Tagesrückblick nutzt POTS Compass die Spracherkennung von Chrome. Dabei wird <b>nur das Gesprochene</b> zur Erkennung an Google übertragen. Deine gespeicherten Daten bleiben auf dem Gerät. Die Fragen liest dein Handy selbst vor.</p>
        <Btn full onClick={async () => { voiceOn.current = true; await setSettings({ voiceConsent: true }); setPhase('talk'); }}>Zustimmen und starten</Btn>
      </> : <p className="muted small">Dein Browser unterstützt keine Spracherkennung. Du kannst die Fragen trotzdem per Tippen beantworten.</p>}
      <Btn full kind="ghost" onClick={async () => { voiceOn.current = false; if (speechSupported()) await setSettings({ voiceConsent: false }); setPhase('talk'); }}>Fragen per Tippen beantworten</Btn>
    </div>
  );

  if (phase === 'summary') {
    const a = acc.current; const lines = summaryLines(a);
    return (
      <div className="voice">
        <h3>Zusammenfassung</h3>
        {!a.activities.length && !lines.length && <p className="muted">Ich habe leider nichts Auswertbares verstanden.</p>}
        {a.activities.map((x, i) => (
          <div key={x.id} className="row between item"><span>{dayWord(x.start, Date.now())}{fmtTime(x.start)} {x.name} · {fmtMin(x.durationMin)} · {x.position}</span>
            <button className="link danger" aria-label={`${x.name} entfernen`} onClick={() => { a.activities.splice(i, 1); a.durStated.splice(i, 1); a.timeStated.splice(i, 1); setPaused(true); force(n => n + 1); }}>✕</button></div>
        ))}
        {lines.map((l, i) => <div key={i} className="small">{l}</div>)}
        {a.warnings.length > 0 && <div className="alert notfall"><div>Du hast Warnzeichen genannt ({a.warnings.join(', ')}). Bei akuten, schweren Beschwerden ruf bitte sofort den <b>Notruf 112</b>.</div><a className="btn danger small" href="tel:112">112 anrufen</a></div>}
        <div className="row gap">
          <Btn full onClick={save} disabled={!a.activities.length && !lines.length}>{a.warnings.length || paused || (!a.activities.length && !lines.length) ? 'Speichern' : `Speichern (${left})`}</Btn>
          <Btn kind="ghost" onClick={() => onDone(null)}>Verwerfen</Btn>
        </div>
        {!a.warnings.length && !paused && (a.activities.length > 0 || lines.length > 0) && <div className="countdown"><i style={{ width: `${(left / 5) * 100}%` }} /></div>}
        <p className="muted tiny">Aktivitäten ohne genannte Uhrzeit verteilt die App in der erzählten Reihenfolge über den Tag. Alles lässt sich später unter Aktivitäten bzw. Symptome → Verlauf ändern.</p>
      </div>
    );
  }

  return (
    <div className="voice">
      <div className="chat" ref={chatRef}>
        {log.map((m, i) => <div key={i} className={`bubble ${m.who}`}>{m.text}</div>)}
        {status === 'hoert' && interim && <div className="bubble ich muted">{interim}</div>}
      </div>
      <div className="center">
        {status === 'hoert' ? <button className="mic on" aria-label="Fertig gesprochen" onClick={() => { try { recRef.current?.stop(); } catch { /* */ } }}><MicIcon /></button>
          : status === 'wartet' && voiceOn.current ? <button className="mic" aria-label="Antworten" onClick={retryListen}><MicIcon /></button> : null}
        <div className="muted small">{status === 'spricht' ? 'liest vor …' : status === 'hoert' ? ((data.settings.voicePause ?? 6) === 0 ? 'Ich höre zu … tippe aufs Mikrofon, wenn du fertig bist.' : 'Ich höre zu … sprich ruhig mit Pausen, oder tippe aufs Mikrofon, wenn du fertig bist.') : status === 'wartet' ? (voiceOn.current ? 'Tippe aufs Mikrofon oder schreib deine Antwort.' : 'Schreib deine Antwort (oder nutze das Mikrofon deiner Tastatur).') : ''}</div>
        {err && <div className="alert abklaeren small">{err}</div>}
        {!voiceOn.current && speechSupported() && consent === false && <button className="link" onClick={async () => { await setSettings({ voiceConsent: true }); voiceOn.current = true; force(x => x + 1); }}>Spracherkennung doch erlauben</button>}
      </div>
      <div className="row gap">
        <input className="search" placeholder="Antwort tippen …" value={typed} onChange={e => setTyped(e.target.value)} onKeyDown={e => { if (e.key === 'Enter' && typed.trim()) submit(typed.trim()); }} />
        <Btn small disabled={!typed.trim()} onClick={() => submit(typed.trim())}>OK</Btn>
      </div>
      <div className="row gap wrap">
        <Btn small kind="soft" onClick={() => { try { recRef.current?.abort(); } catch { /* */ } submit('überspringen'); }}>Überspringen</Btn>
        <Btn small kind="soft" onClick={() => { try { (window as any).speechSynthesis?.cancel(); } catch { /* */ } finish(); }}>Fertig</Btn>
        <button className="link" onClick={onQuick}>Nur kurz etwas sagen</button>
      </div>
      <p className="muted tiny">Sag „überspringen“, um eine Frage auszulassen, oder „fertig“, um zur Zusammenfassung zu kommen.</p>
    </div>
  );
}
