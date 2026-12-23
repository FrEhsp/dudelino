#!/bin/sh
# Dudelino, Web-Version: startet einen kleinen Webserver nur für diesen Rechner und öffnet die App
# im normalen Browser. Der Server schreibt für die App direkt auf die SD-Karte, auch in Firefox.
cd "$(dirname "$0")" || exit 1
if command -v python3 >/dev/null 2>&1; then
  python3 karte.py && exit 0
else
  echo "Python 3 fehlt. Es lässt sich über die Softwareverwaltung installieren (python3)."
fi
# Das Fenster bleibt offen, bis die Meldung gelesen ist.
printf 'Eingabetaste drücken, um das Fenster zu schließen. '
read -r _
exit 1
