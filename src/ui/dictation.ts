// Längeres Diktieren: Chrome beendet die Spracherkennung nach kurzer Pause von selbst.
// Wir starten sie dann still neu und werten erst aus, wenn die eingestellte Pause (Stille) erreicht ist
// oder du auf „Fertig gesprochen“ tippst.

export interface Dictation { stop: () => void; abort: () => void }
export interface DictationOpts {
  silenceMs: number; // Infinity = nur per Knopf
  onText: (finalText: string, interim: string) => void;
  onEnd: (finalText: string) => void;
  onError: (code: string) => void;
  initial?: string; // bereits gesprochener Text (für „Weitersprechen“)
}

const getSR = () => (typeof window !== 'undefined' ? (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition : undefined);

/** Fügt ein neues Stück an – robust gegen Android, das gelegentlich den ganzen bisherigen Text erneut liefert. */
function merge(acc: string, piece: string) {
  const a = acc.trim(), p = piece.trim();
  if (!p) return a; if (!a) return p;
  if (p.toLowerCase().startsWith(a.toLowerCase())) return p;
  if (a.toLowerCase().endsWith(p.toLowerCase())) return a;
  return a + ' ' + p;
}

export function startDictation(o: DictationOpts): Dictation {
  const SR = getSR();
  let stopped = false, finished = false, finals = (o.initial || '').trim(), interim = '';
  let last = performance.now(); const begun = performance.now();
  let rec: any = null; let restarts = 0;
  const finish = () => { if (finished) return; finished = true; clearInterval(timer); o.onEnd(merge(finals, interim)); };
  const start = () => {
    if (!SR) { o.onError('nosupport'); finish(); return; }
    rec = new SR(); rec.lang = 'de-DE'; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 1;
    rec.onresult = (e: any) => {
      const before = finals + '|' + interim; let tmp = '';
      for (let i = e.resultIndex ?? 0; i < e.results.length; i++) { const r = e.results[i]; if (r.isFinal) finals = merge(finals, r[0].transcript); else tmp += r[0].transcript; }
      interim = tmp; if (finals + '|' + interim !== before) last = performance.now(); // nur echte neue Sprache verlängert das Zuhören
      o.onText(finals, interim);
    };
    rec.onerror = (e: any) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      stopped = true; o.onError(e.error);
    };
    rec.onend = () => {
      if (interim) { finals = merge(finals, interim); interim = ''; }
      const quiet = performance.now() - last;
      // weiter zuhören, solange die Pause kürzer als eingestellt ist (max. 10 min insgesamt)
      if (!stopped && quiet < o.silenceMs && performance.now() - begun < 10 * 60000 && restarts < 200) { restarts++; try { start(); return; } catch { /* */ } }
      finish();
    };
    try { rec.start(); } catch { stopped = true; o.onError('start'); finish(); }
  };
  const timer = setInterval(() => {
    // Stille erreicht → beenden (nur wenn schon etwas gesagt wurde; ohne Text nach doppelter Pause)
    const quiet = performance.now() - last; const said = !!(finals || interim);
    if (!stopped && Number.isFinite(o.silenceMs) && ((said && quiet >= o.silenceMs) || (!said && quiet >= Math.max(8000, o.silenceMs * 2)))) { stopped = true; try { rec?.stop(); } catch { finish(); } setTimeout(finish, 1500); }
  }, 300);
  start();
  return {
    stop: () => { stopped = true; try { rec?.stop(); } catch { /* */ } setTimeout(finish, 1500); },
    abort: () => { stopped = true; finished = true; clearInterval(timer); try { rec?.abort(); } catch { /* */ } },
  };
}

export const PAUSE_OPTIONS = [3, 6, 10, 15, 0]; // 0 = nur per Knopf
export const pauseMs = (s?: number) => (s === 0 ? Infinity : (s ?? 6) * 1000);
