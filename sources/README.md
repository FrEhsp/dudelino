# Hörtipps für „Entdecken“

„Entdecken“ zeigt freie Hörspiele, Hörbücher und Lieder für Kinder und Jugendliche. Das Programm durchsucht dafür
nicht das Internet, sondern liest eine Liste aus diesem Ordner. Hinein kommen nur Angebote, die Sender und Anbieter
selbst kostenlos bereitstellen.

| Datei | Inhalt |
|---|---|
| `catalog.json` | die Quellen mit Rechten, Altersangaben und Prüfdatum |
| `released.json` | einzeln geprüfte Folgen |
| `terms-hashes.json` | Stand der Nutzungsbedingungen, um Änderungen zu bemerken |
| `snapshot/index-v1.json` | die fertige Liste, die mit dem Programm kommt |

Die Liste baut `npm run sources:snapshot`, die Prüfung der Quellen macht `npm run sources:check`.

Steht ein Angebot zu Unrecht in der Liste, reicht ein Hinweis als Issue, dann kommt es heraus.
