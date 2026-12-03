import React, { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';
import { Btn } from '../ui/common';
import { parseSpeech, ParseResult, VOICE_EXAMPLES } from '../model/voice';
import { pauseMs, startDictation } from '../ui/dictation';
import type { StoreName } from '../types';

export type Saved = { store: StoreName; id: string }[];
const getSR = () => (typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined);
export const speechSupported = () => !!getSR();

type Phase = 'consent' | 'listening' | 'preview' | 'edit';

export function VoicePanel({ autoStart, onDone, onReview }: { autoStart?: boolean; onDone: (saved: Saved | null) => void; onReview?: () => void }) {
  const { data, saveMany, setSettings, now } = useStore();
  const consent = !!data.settings.voiceConsent;
  const supported = speechSupported();
  const declined = data.settings.voiceConsent === false;
  const [phase, setPhase] = useState<Phase>(() => (!supported || declined ? 'edit' : !consent ? 'consent' : 'listening'));
  const [text, setText] = useState('');
  const [interim, setInterim] = useState('');
  const [res, setRes] = useState<ParseResult | null>(null);
  const [left, setLeft] = useState(5);
  const [err, setErr] = useState<string | null>(null);
  const recRef = useRef<any>(null);
  const finalRef = useRef('');
  const startedRef = useRef(false);

  const evaluate = (t: string) => {
    const r = parseSpeech(t, data, Date.now());
    setText(t); setRes(r);
    if (r.understood) { setLeft(5); setPhase('preview'); } else setPhase('edit');
  };

  const ERR: Record<string, string> = { 'not-allowed': 'Kein Zugriff aufs Mikrofon. Bitte in Chrome für diese Seite das Mikrofon erlauben.', 'service-not-allowed': 'Kein Zugriff aufs Mikrofon. Bitte in Chrome für diese Seite das Mikrofon erlauben.', network: 'Spracherkennung braucht Internet. Du kannst stattdessen tippen.', 'audio-capture': 'Kein Mikrofon gefunden.', 'restart-loop': 'Das Mikrofon scheint belegt zu sein (z. B. Bluetooth oder eine andere App). Du kannst tippen.' };
  const [blocked, setBlocked] = useState(false);
  const pause = data.settings.voicePause ?? 6;
  /** Zuhören; mit append wird an den bisherigen Text angehängt („Weitersprechen“). */
  const listen = (append = false) => {
    if (!getSR()) { setPhase('edit'); return; }
    try { recRef.current?.abort(); } catch { /* */ }
    const base = append ? text : '';
    finalRef.current = base; setInterim(base); setErr(null); setRes(null); setPhase('listening');
    recRef.current = startDictation({
      silenceMs: pauseMs(pause), initial: base,
      onText: (f, i) => { finalRef.current = f; setInterim((f + ' ' + i).trim()); },
      onError: code => { setErr(ERR[code] || 'Die Spracherkennung hat nicht geklappt. Tippe aufs Mikrofon oder schreib.'); if (/not-allowed|restart-loop|audio-capture/.test(code)) setBlocked(true); },
      onEnd: f => { const t = f.trim(); if (t) evaluate(t); else { setText(base); setPhase('edit'); } },
    });
  };

  useEffect(() => {
    if (phase === 'listening' && !startedRef.current && (autoStart !== false)) { startedRef.current = true; listen(); }
    return () => { /* */ };
  }, []); // eslint-disable-line
  useEffect(() => () => { try { recRef.current?.abort(); } catch { /* */ } }, []);

  const save = async () => {
    if (!res) return;
    const saved: Saved = [];
    if (res.activities.length) { await saveMany('activities', res.activities); res.activities.forEach(a => saved.push({ store: 'activities', id: a.id })); }
    if (res.checkin) { await saveMany('checkins', [res.checkin]); saved.push({ store: 'checkins', id: res.checkin.id }); }
    if (res.crash) { await saveMany('crashes', [res.crash]); saved.push({ store: 'crashes', id: res.crash.id }); }
    onDone(saved);
  };

  // Countdown: automatisch speichern nach 5 s (nicht bei Warnzeichen – die sollen gelesen werden)
  useEffect(() => {
    if (phase !== 'preview' || !res || res.warnings.length) return;
    if (left <= 0) { save(); return; }
    const h = setTimeout(() => setLeft(l => l - 1), 1000); return () => clearTimeout(h);
  }, [phase, left, res]); // eslint-disable-line

  if (phase === 'consent') return (
    <div className="voice">
      <p>Für den Sprachmodus nutzt POTS Compass die Spracherkennung von Chrome. Dabei wird <b>nur der gesprochene Satz</b> zur Erkennung an Google übertragen. Deine gespeicherten Gesundheitsdaten bleiben auf diesem Gerät.</p>
      <p className="muted small">Ohne Zustimmung kannst du trotzdem tippen oder mit dem Mikrofon deiner Tastatur diktieren – die App versteht den Text genauso.</p>
      <Btn full onClick={async () => { await setSettings({ voiceConsent: true }); listen(); }}>Zustimmen und sprechen</Btn>
      <Btn full kind="ghost" onClick={async () => { await setSettings({ voiceConsent: false }); setPhase('edit'); }}>Lieber tippen</Btn>
    </div>
  );

  return (
    <div className="voice">
      {phase === 'listening' && <>
        <button className="mic on" aria-label="Fertig gesprochen" onClick={() => recRef.current?.stop()}><MicIcon /></button>
        <p className="center"><b>Ich höre zu …</b></p>
        <p className="center muted tiny">{pause === 0 ? 'Tippe aufs Mikrofon, wenn du fertig bist.' : `Sprich ruhig mit Pausen – ausgewertet wird nach ${pause} s Stille oder wenn du aufs Mikrofon tippst.`}</p>
        <p className="center transcript">{interim || <span className="muted">z. B. „{VOICE_EXAMPLES[Math.floor((now / 60000) % VOICE_EXAMPLES.length)]}“</span>}</p>
        {err && <div className="alert abklaeren small">{err}</div>}
      </>}
      {phase === 'preview' && res && <>
        <p className="muted small">Verstanden: „{text}“</p>
        <ul className="list">{res.lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
        {res.warnings.length > 0 && <div className="alert notfall"><div>Du hast Warnzeichen genannt ({res.warnings.join(', ')}). Bei akuten, schweren Beschwerden ruf bitte sofort den <b>Notruf 112</b>.</div><a className="btn danger small" href="tel:112">112 anrufen</a></div>}
        <div className="row gap">
          <Btn full onClick={save}>{res.warnings.length ? 'Speichern' : `Speichern (${left})`}</Btn>
          <Btn kind="soft" onClick={() => setPhase('edit')}>Ändern</Btn>
        </div>
        {err && <div className="alert abklaeren small">{err}</div>}
        <div className="row gap">
          {!blocked && <Btn small kind="ghost" onClick={() => listen(true)}>🎙 Weitersprechen</Btn>}
        </div>
        {!res.warnings.length && <div className="countdown"><i style={{ width: `${(left / 5) * 100}%` }} /></div>}
      </>}
      {phase === 'edit' && <>
        {err && <div className="alert abklaeren small">{err}</div>}
        {res && !res.understood && <div className="alert info small">Das habe ich nicht verstanden. Nenne eine Tätigkeit mit Dauer oder Symptome mit Zahl (0–10).</div>}
        {!supported && <p className="muted small">Dein Browser unterstützt keine eingebaute Spracherkennung. Tippe oder nutze das Mikrofon deiner Tastatur.</p>}
        <label className="field"><span>Was hast du gemacht, wie geht es dir?</span>
          <textarea rows={3} value={text} autoFocus placeholder={VOICE_EXAMPLES[0]} onChange={e => setText(e.target.value)} /></label>
        <div className="row gap">
          <Btn full disabled={!text.trim()} onClick={() => evaluate(text)}>Auswerten</Btn>
          {supported && consent && <button className="mic small" aria-label="Sprechen" onClick={() => listen(!!text.trim())}><MicIcon /></button>}
        </div>
        {supported && !consent && <button className="link" onClick={() => setPhase('consent')}>Doch sprechen?</button>}
        <details className="small muted"><summary>Beispiele</summary><ul className="list">{VOICE_EXAMPLES.map(x => <li key={x}>„{x}“</li>)}</ul></details>
      </>}
      {phase !== 'preview' && <div className="row between"><button className="link" onClick={() => onDone(null)}>Abbrechen</button>{onReview && <button className="link" onClick={() => { try { recRef.current?.abort(); } catch { /* */ } onReview(); }}>Tagesrückblick mit Fragen</button>}</div>}
    </div>
  );
}

export function MicIcon() {
  return <svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5 11a7 7 0 0 0 14 0M12 18v3" /></svg>;
}
