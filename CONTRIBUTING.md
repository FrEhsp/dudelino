# Mitmachen

Fehler und Ideen am besten als [Issue](https://github.com/FrEhsp/dudelino/issues) melden.

Für Änderungen am Code:

1. Repository forken und einen Zweig anlegen.
2. `npm ci`, dann `npm run typecheck` und `npm test`. Für die Linux-Oberfläche dazu `npm ci --prefix gtk` und
   `gtk/check.sh schnell`. Wie man die Programme baut, steht in
   [docs/SELBST-BAUEN.md](docs/SELBST-BAUEN.md).
3. Einen Pull Request öffnen und kurz beschreiben, was sich ändert.

Was alle Fassungen betrifft, gehört nach `src/`, die Oberflächen liegen in `gtk/` (Linux) und `web/` (Web, Windows, Mac).
Für Neues in der Logik bitte einen Test in `tests/` anlegen.

Beiträge stehen unter der GPL-3.0-or-later, wie das ganze Projekt.
