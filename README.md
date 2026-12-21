# Familien-App

Gemeinsamer Familienkalender, Wochenplan mit Einkaufsliste, Aufgaben, Notizen und Wetter.

- Läuft als Webseite (GitHub Pages) und lässt sich auf Android und iPhone zum Home-Bildschirm hinzufügen.
- Daten liegen in einer Supabase-Datenbank. Zugriff nur nach Anmeldung per E-Mail-Link und nur für freigeschaltete Adressen (Row Level Security).
- Im Code stehen keine persönlichen Daten.
- Wetter: [Open-Meteo](https://open-meteo.com/).
- `supabase.js` ist die unveränderte UMD-Version von `@supabase/supabase-js` 2.120.1 (MIT-Lizenz).
- `sterne.js` ist der Sternchen-Bereich für die Kinder (Aufgaben, Sterne, gemeinsames Sternenglas). Direkt öffnen: `#sterne`.
