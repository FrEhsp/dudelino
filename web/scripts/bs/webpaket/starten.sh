#!/bin/sh
# Dudelino, Web-Version: startet einen kleinen Webserver nur für diesen Rechner und öffnet die App
# im normalen Browser. Der Server schreibt für die App direkt auf die SD-Karte, auch in Firefox.
cd "$(dirname "$0")"
exec python3 karte.py
