/**
 * The card for the pictures on the GitHub page (BENCH_CARD=kinderzimmer): well-known audio plays with their real covers.
 * A made-up box, not anyone's own card. The covers are not in this repository; card.mjs fetches them by their Deezer album number.
 * [folder, title, artist, kind, album number, number of titles]
 */
const kapitel = (n) => Array.from({ length: n }, (_, i) => `Kapitel ${i + 1}`);

export const KINDERZIMMER_NAME = 'Kinderzimmer';
export const KINDERZIMMER = [
  [1, 'Das kleine Gespenst', 'Otfried Preußler', 'hoerspiel', 302026067, 9],
  [2, 'Pippi Langstrumpf', 'Astrid Lindgren', 'hoerspiel', 852432512, 12],
  [3, 'Der Räuber Hotzenplotz', 'Otfried Preußler', 'hoerspiel', 252974542, 9],
  [4, 'Jim Knopf und die Wilde 13', 'Michael Ende', 'hoerspiel', 407840597, 10],
  [5, 'Momo', 'Michael Ende', 'hoerspiel', 481693785, 9],
  [6, 'Urmel aus dem Eis', 'Max Kruse', 'hoerspiel', 312562607, 14],
  [7, 'Die kleine Hexe', 'Otfried Preußler', 'hoerspiel', 296905102, 9],
  [8, 'Die kleine Raupe Nimmersatt', 'Eric Carle', 'hoerspiel', 883199122, 6],
  [9, 'Ronja Räubertochter', 'Astrid Lindgren', 'hoerspiel', 350679117, 10],
  [10, 'Der Regenbogenfisch', 'Detlev Jöcker', 'hoerspiel', 967755621, 7],
  [11, 'Die Sendung mit der Maus', 'Hans Posegga', 'lieder', 319318187, 11],
  [12, 'Tabaluga und Lilli', 'Peter Maffay', 'lieder', 114228, 12],
  [13, 'Der kleine Ritter Trenk', 'Kirsten Boie', 'hoerspiel', 883586412, 11],
  [14, 'Sesamstraße', 'Grobi und seine Freunde', 'hoerspiel', 1426916, 8],
  [15, 'Michel aus Lönneberga', 'Astrid Lindgren', 'hoerspiel', 339349327, 12],
  [16, 'Die unendliche Geschichte', 'Michael Ende', 'hoerspiel', 240685052, 14],
].map(([n, title, artist, kind, album, count]) => [n, title, artist, kind, album, kapitel(count)]);
