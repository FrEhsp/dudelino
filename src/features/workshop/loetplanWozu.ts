/**
 * Was ein Extra im Lötplan ist und wozu es gut ist: kurz, für den Tooltip
 * über dem Schalter (Frank 13.11.2026). Gilt für die GTK- und die Web-Version.
 */
export const WOZU: Record<string, string> = {
  drehgeber: 'Endlos-Drehknopf (KY-040) für die Lautstärke. Leichter für kleine Hände als lange Tastendrücke.',
  poti: 'Drehregler mit Anschlag wie am Radio. Die Stellung zeigt die Lautstärke, auch wenn die Box aus ist.',
  ring: 'Ring aus bunten LEDs. Zeigt an, was die Box gerade tut, und ist im Dunkeln ein Nachtlicht.',
  ledtasten: 'Tasten mit eingebauter LED. Sie leuchten und blinken passend zum Abspielen, die Tasten sind auch im Dunkeln zu finden.',
  schalter: 'Schalter im Stromkabel. Die Box ist damit ganz aus und zieht keinen Strom aus Powerbank oder Akku.',
  pololu: 'Kleine Schaltplatine (Pololu). Die Box geht mit Play/Pause an und nach der Abschaltzeit ganz aus, ohne extra Schalter.',
  dauerled: 'Eine LED, die immer leuchtet. Viele Powerbanks schalten bei wenig Strom ab; die LED hält sie in Pausen wach.',
  lsaus: 'Der Lautsprecher wird erst nach dem Start eingeschaltet. Das verhindert das Knacken beim Ein- und Ausschalten.',
  hperkennung: 'Buchse mit Schaltkontakt für Kopfhörer. Mit Kopfhörer schaltet der Lautsprecher ab und die Box nimmt eine eigene Lautstärke.',
  wecker: 'Ein Wecker mit Schaltausgang schaltet die Box ein, dann spielt Ordner 01. Zum Wecken mit Musik.',
  akkumessung: 'Misst die Akkuspannung. Die Box warnt rechtzeitig, bevor sie mitten im Hörspiel ausgeht.',
  usbc: 'USB-C-Buchse in der Gehäusewand. Strom mit einem normalen Handy-Ladekabel, ohne die Box zu öffnen.',
  akku: 'Akku mit Ladeplatine statt Powerbank. Die Box läuft ohne Kabel und lädt über USB.',
};
