// „Karte“ means the NFC card, the memory card is the „SD-Karte“. Older texts of the core say „Karte“ for both; this names the
// memory card where the words around it leave no doubt. Not for texts about an NFC card on the reader („Auf der Karte steht …“).

const RULES: [RegExp, string][] = [
  [/\b([Aa]uf|[Vv]on|[Aa]n|[Ii]nhalt|[Ss]eite|[Ff]ormat) (der|dieser) Karte\b/g, '$1 $2 SD-Karte'],
  [/\bauf die Karte\b/g, 'auf die SD-Karte'],
  [/\bKarte (?=(?:neu (?:einstecken|einlesen|einbinden|ein\b)|wieder einstecken|(?:zu früh )?(?:herausgezogen|herausgenommen)|mit höchstens \d|so neu|ist schreibgeschützt|nicht beschreibbar))/g, 'SD-Karte '],
];

/** The text with „SD-Karte“ for the memory card. */
export function sdWords(text: string): string {
  return RULES.reduce((t, [re, to]) => t.replace(re, to), text);
}
