# So rechnet POTS Compass

POTS Compass ist ein **persönliches Dokumentations- und Planungswerkzeug**. Alle Zahlen sind Modellschätzungen, keine Messwerte und keine Diagnosen. Die App ersetzt keine ärztliche Untersuchung. Bei akuten schweren Beschwerden: **Notruf 112**.

## Einfach erklärt

- **Dein Tagesakku (in %)** zeigt, wie viel Energie dir geschätzt noch zur Verfügung steht. 100 % wäre ein voll erholter Tag.
- **Jede Tätigkeit kostet Akku.** Wie viel, hängt davon ab, wie anstrengend sie ist, wie lange sie dauert und ob du stehst, sitzt oder liegst. Kurz und anstrengend (warm duschen, ≈ 9 %) kostet mehr als lang und leicht (eine Stunde Fernsehen, ≈ 1 %).
- **Schlaf und Liegen laden ihn wieder auf.** Nach sehr vollen Tagen lädt er langsamer, und manches wirkt erst am nächsten Tag nach.
- **Essen & Trinken:** Große Mahlzeiten belasten oft 1–2 Stunden danach. Koffein, Energy Drinks und Alkohol können Kreislauf oder Erholung beeinflussen. Salziges und Elektrolyte wirken bei vielen eher entlastend. Die App startet mit diesen typischen Werten und passt sie mit der Zeit an dich an.
- **Deine Check-ins zählen mehr als die Rechnung.** Fühlst du dich schlechter als berechnet, korrigiert die App den Akku nach unten.
- **Crash-Risiko** ist eine eigene Ampel. Sie schaut zusätzlich auf die letzten Tage, Symptome, Puls und Trigger.
- Alles sind Schätzungen, keine Messungen. Je weiter ein Tag in der Zukunft liegt, desto ungenauer.

**Ohne aktuelle Check-ins** (seit über 3 Tagen keiner, oder ganz am Anfang) zeigt die App keinen Akku-Wert, sondern „–“: Fehlende Einträge bedeuten nicht, dass du erholt bist.

Die Abschnitte unten beschreiben die Rechnung im Detail. Intern arbeitet die App mit **Belastungspunkten (BP)**; in der Oberfläche siehst du nur noch Prozent.

## 1. Belastungspunkte (BP)

Jede Aktivität und jeder Termin wird in Belastungspunkte umgerechnet:

> BP = 20 · (Intensität / 10)^1,8 · (Dauer / 30 min)^0,75 · Positionsfaktor · Hitzefaktor

- **Intensität** (0–10): Wert aus dem Aktivitätskatalog plus gelernte Anpassung, oder die Angabe im einzelnen Eintrag.
- Der Exponent 1,8 gewichtet **kurze, intensive** Belastungen überproportional. Der Exponent 0,75 sorgt dafür, dass **lange, leichte** Belastungen weniger stark ansteigen. Beispiel mit Startwerten: 15 min warm duschen ≈ 10 BP, 3 h Fernsehen ≈ 1 BP, 60 min Einkaufen ≈ 18 BP.
- **Positionsfaktor**: liegend 0,7 · sitzend 1,0 · wechselnd 1,1 · stehend 1,25, relativ zur üblichen Position der Aktivität. Duschen im Sitzen statt im Stehen ergibt deshalb etwa 20 % weniger Belastung und eine geringere orthostatische Komponente.
- **Hitzefaktor**: ab 25 °C +4 % je Grad (max. +40 %).
- Jede Aktivität verteilt ihre BP auf vier Belastungsarten: **körperlich, orthostatisch, kognitiv, emotional**.
- **Termine** werden zerlegt in Hinfahrt, Gehstrecke, Treppen (1,5 min je Stockwerk), Wartezeit, Hauptteil (Sitz-/Stehanteil bestimmt die orthostatische Last), Rückweg und Rückfahrt. Wenn Erholungspausen möglich sind: −15 %. Erwartete Nachwirkungen erhöhen die verzögerte Belastung.

Die **Startwerte des Aktivitätskatalogs** sind editierbare Schätzungen und **nicht medizinisch validiert**.

## 2. Tagesakku – geschätzte Energiereserve (0–100 %)

Die Energiereserve ist ein **subjektives Modell**, keine messbare biologische Größe. Sie wird **stündlich und fortlaufend** simuliert und morgens **nicht** auf 100 zurückgesetzt. Es gibt vier Teilreserven (körperlich, orthostatisch, kognitiv, emotional). Der Gesamtwert ist ihr gewichtetes Mittel (30/30/25/15 %).

Pro Stunde:

- **Verbrauch** je Teilreserve = BP dieser Stunde · Anteil der Belastungsart · 3,2 (≈ 0,8 Energiepunkte je BP bei gleichmäßiger Verteilung).
- **Erholung** je Stunde (wird kleiner, je voller die Reserve ist):
  - Schlaf: 4,5 · (0,4 + 0,08 · Schlafqualität). Die angegebene Schlafdauer bestimmt, wie viele Stunden im Schlaffenster wirklich Schlaf sind; die übrige Zeit im Bett zählt mit 1,5.
  - Ruhe im **Liegen**: bis 2,5/h, Pause im **Sitzen**: bis 1,2/h. Ruhe im Liegen zählt also etwa doppelt so viel wie eine Pause im Sitzen.
  - Nicht erfasste Wachzeit: 0,6/h (leichter Alltag).
- **Ruhe bedeutet nicht automatisch vollständige Erholung**. Die Erholung wird gebremst durch:
  - Einflussfaktoren des Tages (Infekt, Schlafmangel, Hitze, wenig getrunken/gegessen, Menstruation, Schmerzen, Verdauung, Stress): je −6 % · Triggergewicht, mindestens 40 % der Erholung bleiben.
  - **Unvollständige Regeneration**: Liegt die Belastung der letzten 72 h über dreimal der Tagesbelastbarkeit, verlangsamt sich die Erholung.
- **Zeitverzögerte Nachwirkungen**: Was ein Tag über der geschätzten Belastbarkeit liegt (Überschuss) · Empfindlichkeit (Start 0,5) · 0,6, plus erwartete Nachwirkungen von Terminen, wird nach der gelernten Verzögerung (Start: 1 Tag) über 16 Stunden ab ca. 8 Uhr abgezogen.
- **Deine Rückmeldungen korrigieren das Modell**: Ein Check-in begrenzt die Reserve nach oben (z. B. Erschöpfung → körperlich, Schwindel/Herzrasen → orthostatisch, Brain Fog → kognitiv). Diese Obergrenze gilt bis zum nächsten Check-in (höchstens 7 Tage) und lockert sich erst nach 12 Stunden langsam (+0,25 je Stunde). Ohne neue Check-ins steigt die Energie also nicht ungebremst an. Deine eingeschätzte Belastbarkeit zieht die Reserve zu 35 % in deine Richtung.
- Die Simulation beginnt einen Tag vor deinem ersten Eintrag. Tage ohne Einträge werden im Verlauf als „keine Einträge“ gekennzeichnet und nicht für Vergleichswerte genutzt.

### Akku-Verbrauch in Prozent

Der Prozentwert neben einem Eintrag („−9 %“) ist der direkte Abzug vom Tagesakku:

> Verbrauch (%) = BP · 3,2 · (0,30 · Anteil körperlich + 0,30 · Anteil orthostatisch + 0,25 · Anteil kognitiv + 0,15 · Anteil emotional)

Weil sich der Akku parallel wieder etwas auflädt und Nachwirkungen später dazukommen, ist die Differenz „morgens → abends“ nicht exakt die Summe der Einträge. Die Wochenleiste auf „Heute“ zeigt den Akku um 20 Uhr, wenn alles Geplante stattfindet. „Üblicher Alltag“ ist die geschätzte Belastung durch nicht einzeln Eingetragenes (Median deiner letzten 14 Tage · 0,85; einzeln Geplantes ersetzt davon 30 % seiner eigenen Belastung).

### Geplante Aktivitäten

Aktivitäten kannst du für bis zu 7 Tage im Voraus planen. Sie zählen sofort für die Prognose. Ist ihre Zeit vorbei, fragt „Heute“ nach („Gemacht? Ja / Nein / anders“). **Ohne Antwort zählt der Eintrag als gemacht** und bleibt als „nicht bestätigt“ markiert. Nicht bestätigte Einträge zählen für den Akku, aber nicht für die Datenqualität. Bei Terminen setzt „Ja“ den Status „erledigt“, „Nein“ den Status „abgesagt“.

### Entlastungsideen

Bleiben an einem Tag voraussichtlich weniger als 30 % übrig, rechnet die Tagesansicht Alternativen mit dem kompletten Modell durch: einen nicht medizinischen Termin oder eine geplante Aktivität weglassen bzw. auf einen späteren Tag mit genug Reserve schieben, nach medizinischen Terminen eine Stunde Liegepause, ein ruhiger Vortag. Gezeigt werden die drei Ideen mit dem größten Effekt auf den Abend-Akku (mindestens +2 %). Medizinisch notwendige Termine werden nie zum Verschieben vorgeschlagen.

### Essen & Trinken

Es werden **keine Kalorien** und **keine Mengenvorgaben** verwendet. Kategorien und Startwerte (typische Erfahrungen bei POTS, nicht medizinisch validiert):

| Kategorie | Wirkung im Modell (Start) |
|---|---|
| Kleine / normale Mahlzeit | sehr geringe Belastung (≈ 1 %) |
| Große oder schwere Mahlzeit | Trigger „Große Mahlzeit“ + Verdauungsphase von 90 min nach dem Essen (5 BP · Gewicht, v. a. orthostatisch) |
| Fast Food | wie große Mahlzeit, Verdauungsphase etwas stärker, zusätzlich Trigger „Fast Food“ (Start-Gewicht 0,6) |
| Salziger Snack | entlastend: Erholung des Tages bis zu +3 % · Gewicht |
| Süßer Snack | schwacher Trigger „Süßes“ (Start-Gewicht 0,4) |
| Wasser / Tee | zählt zur Trinkmenge (Anzeige), keine Belastung |
| Elektrolyte | entlastend wie Salziges, hebt „Keine Elektrolyte“ auf, zählt zur Trinkmenge |
| Kaffee / Cola | Trigger „Koffein“ (Start-Gewicht 0,7, weil die Wirkung sehr unterschiedlich ist; das gelernte Gewicht darf bis 0 sinken, wenn Koffein dir nicht schadet) |
| Energy Drink | Trigger „Koffein“ und „Energy Drink“, verringert die Erholung des Tages |
| Alkohol | Trigger „Alkohol“, verringert die Erholung des Tages; zählt nicht zur Trinkmenge |

Entlastende Faktoren zusammen erhöhen die Erholung höchstens um 8 %. Alle Gewichte lernt die App wie andere Trigger aus deinen Folgetag-Symptomen (bei entlastenden Faktoren umgekehrt: weniger Symptome danach → stärkere Entlastung). Die Verdauungsphase skaliert mit dem gelernten Gewicht „Große Mahlzeit“. Wasser zählt nur für die angezeigte Trinkmenge und wird nicht als Einflussfaktor gelernt, weil an fast jedem Tag getrunken wird und ein Vergleich „mit/ohne“ vor allem zeigen würde, ob du es eingetragen hast. Unvollständig eingetragene Getränke führen **nicht** automatisch zu „Wenig getrunken“ – das kommt nur aus deiner Angabe im Check-in. Wie viel Salz und Flüssigkeit für dich passt, bitte ärztlich besprechen (besonders bei Herz- oder Nierenerkrankungen oder hohem Blutdruck).

## 3. Tagesbelastbarkeit

> Belastbarkeit = Basis-Belastbarkeit (Start 60 BP) · (Energie beim Aufwachen / 70, begrenzt auf 0,25–1,3) · Symptomfaktor

Der Symptomfaktor sinkt um 8 % je Punkt, den deine morgendlichen Kernsymptome über deinem persönlichen Normalniveau liegen. Das **Normalniveau** ist der Median deiner Tageswerte der letzten 28 Tage. Liegen weniger als 5 Tage vor, wird 3 angenommen und als „geschätzt“ markiert.

## 4. Crash-Risikoindex (0–100)

Der Index ist eine **transparente Heuristik**, also eine Summe nachvollziehbarer Punkte, **keine Wahrscheinlichkeit**. Jeder Faktor hat ein Maximum und ein (lernbares) Gewicht:

| Faktor | max. Punkte | Grundlage |
|---|---|---|
| Belastung 6–12 h | 10 | BP der letzten 6 h bzw. 12 h im Verhältnis zur Belastbarkeit |
| Belastung 24 h | 18 | ab 80 % der Tagesbelastbarkeit |
| Belastung 48–72 h | 15 | Summe im Verhältnis zu 2 bzw. 3 Tagen |
| Wiederholte Überschreitung | 10 | Tage der letzten 7 über der Grenze |
| Niedrige Energiereserve | 15 | unter 55 |
| Symptome über Normalniveau | 20 | Kernsymptome der letzten 24 (bzw. 48) h; volle Punkte ab +4 |
| Erschöpfung steigt | 7 | mehrere Tage in Folge |
| Puls höher als gewohnt | 6 | Stehtest oder Aktivitätspuls gegenüber deinem Median |
| Mehr Präsynkopen | 8 | 72 h im Vergleich zu den 14 Tagen davor; Synkopen zählen stärker |
| Mehrere Trigger | 12 | Summe der Triggergewichte der letzten 48 h. Aktivitätsbezogene Trigger (warme Dusche, Stehen, Sitzen, Treppen) zählen nur halb, weil sie schon in den Belastungspunkten stecken. Ein einzelner Trigger allein ergibt noch keine Punkte. |
| Verzögerte Nachwirkungen | 8 | in den nächsten 24 h erwartet |
| Verschlechterung trotz Ruhe | 6 | Symptome ≥ 1,5 über Normalniveau bei geringer Belastung |
| Sinkende Belastbarkeit | 5 | eigene Einschätzung: letzte 3 Tage vs. Vorwoche |
| Längere Erholungszeiten | 4 | Erholungszeit einer Aktivität vs. dein Median |

Farben: Grün < 25 · Gelb < 50 · Orange < 70 · Rot ≥ 70 · **Grau = unzureichende Datengrundlage**.

**Datengrundlage (0–100 %)** = 30 % Check-ins der letzten 7 Tage + 25 % Tage mit Aktivitäten + 20 % Verlaufslänge (21 Tage) + 25 % Aktualität (letzter Check-in ≤ 30 h: voll, ≤ 48 h: halb). Ohne Check-in seit über 72 h gilt die Datengrundlage immer als **unzureichend** (grau).
**Unsicherheit (±)** = 8 + (1 − Datengrundlage) · 30 + 4 je Prognosetag (max. 45).

**Fehlende Daten** werden nicht als Symptomfreiheit gewertet. Fehlen aktuelle Symptomdaten (24 bzw. 48 h), wird der letzte bekannte Wert der vergangenen 7 Tage vorsichtig fortgeschrieben (−15 % je Tag nach dem ersten Tag) und als „Daten fehlen“ markiert. Zugleich sinkt die Datengrundlage, und die Unsicherheit steigt. Wer im Crash nicht mehr einträgt, bekommt also keine Entwarnung, sondern eine graue Anzeige.

Die App zeigt außerdem, welche Faktoren sich seit gestern um mindestens 1,5 Punkte verändert haben.

## 5. Prognose (7 Tage)

Für die Zukunft simuliert die App weiter: geplante Termine + deine **übliche Alltagsbelastung** (85 % des Medians der erfassten Tagesbelastung der letzten 14 Tage, Start 25 BP; an Tagen mit großen Terminen etwas weniger). Symptomabweichungen klingen in der Prognose um 40 % pro Tag ab. Die Unsicherheit wächst mit jedem Tag.

Der **Was-wäre-wenn-Simulator** rechnet dieselbe Simulation mit hinzugefügten oder entfernten Aktivitäten, Terminen oder Ruhetagen. Deine gespeicherten Daten werden dabei nicht verändert. Die **Regenerationsdauer** ist die Zahl der Tage nach dem ersten veränderten Tag, bis die geschätzte Morgenenergie wieder höchstens 3 Punkte unter deinem unveränderten Plan liegt. Der Simulator rechnet mindestens 14 Tage voraus (bei späten Terminen bis 21), damit Folgetage und Regenerationsdauer sichtbar sind.

## 6. Statistische Wahrscheinlichkeit

Erst ab **60 Tagen mit Check-ins und 3 dokumentierten Crashs** versucht die App, eine Wahrscheinlichkeit zu schätzen. Dafür nutzt sie eine logistische Regression: Crash-Beginn in den nächsten 3 Tagen in Abhängigkeit von Risikoindex, 72-h-Belastung und Symptomabweichung. Das Modell wird an den ersten 70 % deiner Tage trainiert und an den späteren 30 % geprüft (Brier-Score). Angezeigt wird es nur, wenn es dabei **besser als die einfache Grundrate** ist.

## 7. Automatische Crash-Erkennung

Die Erkennung startet erst, wenn dein persönliches Normalniveau bekannt ist (mindestens 5 Tage mit Check-ins), sonst gäbe es Fehlalarme. Ein Tag gilt dann als möglicher Crash-Tag, wenn mindestens eines davon zutrifft:

- Das Tagesmittel der Kernsymptome liegt bei ≥ max(5, Normalniveau + 2,5).
- Ein einzelner Check-in liegt deutlich darüber.
- Es gab eine Synkope.
- Die eigene Belastbarkeit wurde mit ≤ 1 eingeschätzt.

Aufeinanderfolgende Tage werden zu einer Episode zusammengefasst. Erkannte Crashs sind als „automatisch erkannt“ markiert und können bestätigt, angepasst oder verworfen werden. Verworfene werden nicht erneut vorgeschlagen. Unbestätigte Einträge, die nach geänderten Daten nicht mehr erkannt werden, verschwinden wieder. Wie bei der Einrichtung festgelegt, zählen automatisch erkannte Crashs in Auswertungen und Lernsystem mit, solange du sie nicht verwirfst. Die Einteilung folgt heuristischen Regeln:

- **Möglich PEM**: hohe Belastung an den 1–2 Tagen davor, nicht am selben Tag.
- **Mehrtägig**: ab 3 Tagen.
- **Akut orthostatisch**: hohe orthostatische Last am selben Tag.
- sonst **unklar**.

Diese Kategorien dienen nur der Dokumentation und **sind keine Diagnosen**.

## 8. Lernsystem

Höchstens einmal täglich, konservativ und in halben Schritten:

- **Belastungswerte**: ab 3 Einträgen mit „Energieverbrauch“ (oder Symptomen vorher/nachher) bewegt sich der Wert zur Hälfte in Richtung deiner Angaben, maximal ±3.
- **Triggergewichte**: ab je 4 Tagen mit und ohne Trigger. Verglichen werden die Symptome am Folgetag (Gewicht 0,3–2,5).
- **Verzögerung & Empfindlichkeit**: ab 14 Tagen. Gesucht wird die Verzögerung (0–3 Tage) mit dem stärksten Zusammenhang zwischen Belastung und Symptomen.
- **Basis-Belastbarkeit**: ab 7 gut vertragenen Tagen. Maßgeblich ist der 75-%-Wert ihrer Belastung, höchstens der Median der Tage, nach denen es dir schlechter ging (30 %-Schritte).
- **Gewichte der Risikofaktoren**: erst ab 3 Crashs. Verglichen wird, welche Faktoren in den 3 Tagen davor stärker ausgeprägt waren.

Jede Anpassung steht mit Begründung unter Einstellungen → Modell & Lernsystem. Sie kann einzeln rückgängig gemacht werden und wird danach gesperrt. Alles lässt sich auch komplett zurücksetzen. **Statistische Zusammenhänge sind keine nachgewiesenen Ursachen.**

## 9. Sicherheitshinweise

Unabhängig vom Risikoindex erscheint ein Warnhinweis mit Verweis auf den **Notruf 112** bei diesen dokumentierten Warnzeichen:

- starke Brustschmerzen bzw. Brustenge ≥ 8
- schwere Atemnot bzw. Atemnot ≥ 8
- starke Blutung
- Ohnmacht ohne rasche Erholung
- neurologische Ausfälle

Ein Hinweis zur ärztlichen Abklärung erscheint bei SpO₂ unter 90 %, bei ≥ 2 Synkopen in 30 Tagen und bei einer Verschlechterung, die länger als 7 Tage andauert. Ohnmachten und Verschlechterungen werden nicht automatisch POTS zugeschrieben.

## 10. Grenzen

- Alle Startwerte und Formeln sind **plausible Annahmen**, keine klinisch validierten Modelle. Die Prognose wird erst mit deinen eigenen Daten persönlicher.
- Die App kennt nur, was du einträgst. Nicht erfasste Belastungen fehlen im Modell.
- Ein niedriger Risikoindex ist **keine Garantie**. Ein hoher Index bedeutet nicht, dass sicher ein Crash folgt.
- Die App stellt keine Diagnosen, empfiehlt keine Medikamentendosierungen und empfiehlt nie, medizinisch notwendige Termine abzusagen.

## Datenschutz

Alle Daten liegen ausschließlich lokal in deinem Browser (IndexedDB) auf diesem Gerät. Es gibt keine Konten, keine Server und keine Übertragung an Dritte. Backups (JSON/CSV) erstellst nur du selbst. Browserdaten können beim Löschen des Browser-Speichers verloren gehen, deshalb erinnert die App regelmäßig an ein Backup.

## Sprachmodus

- **Kurz sagen** (Mikrofon oben rechts oder App-Symbol lange drücken → „Sprechen“): ein Satz wie „Hab gerade 20 Minuten geduscht, Schwindel 6“. Die App zeigt, was sie verstanden hat, speichert nach 5 Sekunden automatisch, und du kannst noch 10 Sekunden lang „Rückgängig“ tippen.
- **Tagesrückblick** (abends über das Mikrofon, das Dashboard oder den Kurzbefehl „Tagesrückblick“): Du erzählst frei. Die App liest nur die Fragen zu fehlenden Angaben laut vor, zum Beispiel Dauer, Kernsymptome, Belastbarkeit, Trinken, Elektrolyte, Essen, Präsynkopen, Periode und Besonderes. Danach hört sie automatisch zu. „Überspringen“ lässt eine Frage aus, „fertig“ führt zur Zusammenfassung. Aktivitäten ohne Uhrzeit verteilt sie in der erzählten Reihenfolge über den Tag.
- **Verständnis**: Was du sagst, wertet die App regelbasiert auf deinem Gerät aus: Aktivitäten, Dauer, Tageszeit, Symptome 0–10 oder „leicht/stark“, Schlaf, Puls, SpO₂, Trinken, Essen & Getränke (z. B. „Pizza gegessen und zwei Kaffee“, „eine Flasche Wasser“), Trigger und Crash. Sätze in der Zukunft („ich will gleich duschen“) oder verneinte Aussagen werden nicht als Aktivität eingetragen.
- **Datenschutz**: Die Spracherkennung von Chrome schickt das Gesprochene zur Erkennung an Google. Deshalb ist sie erst nach deiner ausdrücklichen Zustimmung aktiv (Einstellungen → Sprachmodus). Deine gespeicherten Daten verlassen das Gerät nicht. Ohne Zustimmung kannst du tippen oder das Diktat deiner Tastatur nutzen. Die Fragen liest die Sprachausgabe deines Handys vor.
- **Sicherheit**: Nennst du Warnzeichen (z. B. starke Brustschmerzen, keine Luft), speichert die App nicht automatisch. Stattdessen zeigt sie sofort den Hinweis auf den Notruf 112.

## Google Kalender

Wenn du es einrichtest (Einstellungen → Google Kalender), liest POTS Compass deine Termine der nächsten 5 Wochen aus Google. Die App hat dabei nur Leserechte, Gesundheitsdaten werden nicht an Google übertragen.

- **Art und Belastung**: Die App erkennt die Art des Termins am Titel und Ort, zum Beispiel Arzt, Praxis oder MVZ → Arzttermin (medizinisch notwendig), Jobcenter oder Krankenkasse → Behördentermin, Betreuung → Betreuungstermin, Rewe → Einkauf. Daraus nimmt sie die passende Vorlage für Anfahrt, Wartezeit und Sitz- bzw. Stehanteil. Dauer und Uhrzeit kommen aus Google. Bei „zuhause/online/Telefon“ rechnet sie ohne Anfahrt.
- **Abgleich**: Neue Termine werden übernommen, geänderte aktualisiert, in Google gelöschte zukünftige Termine entfernt. Hast du die Belastungsangaben eines Termins angepasst, bleiben diese erhalten. Nur Zeit und Titel werden aktualisiert.
- **Aktualisieren**: Google verlangt für jeden Zugriff eine kurze Bestätigung durch Antippen. Deshalb zeigt die App „Aktualisieren“ im Kalender und auf dem Dashboard, sobald der letzte Abgleich älter als 6 Stunden ist.
