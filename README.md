# POTS Compass

Persönlicher POTS- und Energie-Tracker mit Frühwarnsystem, Prognose und Planungssimulator. Installierbare Web-App (PWA), Deutsch, Mobile First.

**App öffnen:** https://jumagirl.github.io/pots-compass/

## Datenschutz

Alle Gesundheitsdaten bleiben **ausschließlich lokal im Browser** (IndexedDB) auf deinem Gerät. Es gibt keinen Server, kein Konto und keine Übertragung an Dritte. Dieses Repository enthält nur den Programmcode, keine Daten. Backups (JSON/CSV) erstellst du selbst in den Einstellungen.

## Funktionen

- Dashboard mit geschätzter Energiereserve, Crash-Risikoindex (mit Unsicherheit und Datengrundlage), Belastung 24/48/72 h, Regenerationsstatus, Frühwarnzeichen, 7-Tage-Prognose, Terminen und Empfehlungen
- Aktivitäten mit editierbarem Katalog, Favoriten, Körperposition und vier Belastungsarten
- 30-Sekunden-Check-in morgens und abends, ausführliche Symptomerfassung, Stehtest mit Timer (Pulsoximeter)
- Automatische Crash-Erkennung (bestätigen/verwerfen) und retrospektive Analyse der 7 Tage davor
- Kalender (Tag/Woche/Monat) mit Belastungsschätzung je Termin und Auswirkung auf die Folgetage
- Was-wäre-wenn-Simulator
- Lernsystem mit einsehbaren, rücknehmbaren Anpassungen
- Analysen, Export (JSON/CSV), Import, Komplettlöschung, getrennter Demo-Modus, Offline-Betrieb

Berechnungslogik, Annahmen und Grenzen: [MODELL.md](MODELL.md)

> POTS Compass ersetzt keine ärztliche Untersuchung, stellt keine Diagnosen und gibt keine Medikamentendosierungen vor. Bei akuten schweren Beschwerden: Notruf 112.

## Entwicklung

```
npm install
npm run build     # bündelt nach docs/ (GitHub Pages: Branch main, Ordner /docs)
```

Aufbau: `src/model` (Belastung, Energiemodell, Risikoindex, Prognose, Crash-Erkennung, Lernen, Empfehlungen), `src/pages` (Oberfläche), `src/ui` (Bausteine, SVG-Diagramme), `src/db.ts` (IndexedDB), `public/` (Manifest, Service Worker, Icons).
