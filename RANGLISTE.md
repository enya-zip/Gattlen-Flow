# Rangliste einrichten (Supabase)

Gattlen Flow nutzt dasselbe Supabase-Projekt wie Iischi Party («Ranglisten der Spiele»), aber eigene Tabellen (`gattlen_flow_…`).
Die Rangliste speichert Name, E-Mail-Adresse und Ergebnis. Andere Spieler sehen nur **Platz, Name, Levels und Züge**.
E-Mail-Adressen sind nur im Supabase-Dashboard sichtbar.

## Spielprinzip und was gezählt wird
- Eine Runde dauert **1:30 Minuten**. Die Uhr startet, sobald man auf «Spielen» drückt.
- Nach jedem gelösten Level kommt sofort das nächste. Nach Level 12 geht es mit neu gemischten Varianten weiter, für alle gleich.
- In der Rangliste zählt, **wer die meisten Levels schafft**. Bei Gleichstand gewinnt, wer weniger Züge brauchte.
- Jeder Tipp zieht 10 Sekunden von der Uhr ab.
- Pro E-Mail-Adresse zählt nur das beste Ergebnis.
- Nach jeder Runde kann man sich über «In die Rangliste eintragen» eintragen. Die Rangliste ist auch über das Pokal-Symbol oben rechts erreichbar.

## 1. Datenbank vorbereiten (einmalig)
1. Auf https://supabase.com das Projekt **Ranglisten der Spiele** öffnen.
2. Links **SQL Editor** öffnen.
3. Den ganzen Inhalt von [`supabase/rangliste.sql`](supabase/rangliste.sql) einfügen und auf **Run** klicken.

## 2. Spiel verbinden
Ist schon erledigt: In [`app/public/leaderboard-config.js`](app/public/leaderboard-config.js) stehen dieselbe Projekt-Adresse
und derselbe **Publishable key** wie bei Iischi Party. Der Publishable key darf öffentlich im Spiel stehen.
Den **Secret key** (`sb_secret_…`) niemals eintragen.

Die Supabase-Adresse ist ausserdem in [`app/public/_headers`](app/public/_headers) unter `connect-src` erlaubt,
sonst würde der Browser die Verbindung blockieren.

## Einträge ansehen
Supabase → **Table Editor**:
- `gattlen_flow_rangliste`: bestes Ergebnis pro Spieler mit Platz, Name, E-Mail, Levels, Zügen, Tipps, Anzahl Runden und Datum.
- `gattlen_flow_alle_spiele`: alle einzelnen Einträge. Hier lassen sich Einträge löschen
  (z. B. bei Auskunfts- oder Löschanfragen nach Datenschutzgesetz oder bei verdächtigen Ergebnissen).

## Gut zu wissen
- Pro E-Mail-Adresse sind höchstens 30 Einträge pro Stunde möglich (Spam-Schutz).
- Die Datenbank lehnt unmögliche Werte ab (z. B. 0 Levels, weniger Züge als Levels oder mehr als 9 Tipps).
- Das SQL-Skript ersetzt frühere Entwürfe der Rangliste automatisch.
- Das Ergebnis wird im Browser gezählt. Wer sich mit Technik auskennt, könnte trotzdem ein falsches Ergebnis einsenden.
  Verdächtige Einträge (z. B. unrealistisch viele Levels) vor einer Gewinnerauswahl prüfen.
