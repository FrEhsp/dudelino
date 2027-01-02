/**
 * The card for the pictures on the GitHub page (BENCH_CARD=beispiel): old fairy tales and songs, with covers cut out of
 * picture books whose copyright has run out (QUELLEN.md). No real album, nothing from anyone's own card.
 * [folder, title, artist, kind, picture, titles]
 */
const streiche = ['Vorwort', 'Erster Streich', 'Zweiter Streich', 'Dritter Streich', 'Vierter Streich', 'Fünfter Streich', 'Sechster Streich', 'Letzter Streich', 'Schluss'];
const kapitel = (n) => Array.from({ length: n }, (_, i) => `Kapitel ${i + 1}`);

export const NAME = 'Märchenbox';
export const BEISPIEL = [
  [1, 'Max und Moritz', 'Wilhelm Busch', 'hoerbuch', 'max', streiche],
  [2, 'Rumpelstilzchen', 'Brüder Grimm', 'hoerspiel', 'rumpel', ['Rumpelstilzchen']],
  [3, 'Frühling, Frühling überall!', 'Friedrich Güll', 'lieder', 'fruehling', ['Alle Vögel sind schon da', 'Kuckuck, Kuckuck, ruft’s aus dem Wald', 'Der Mai ist gekommen', 'Komm, lieber Mai, und mache', 'Es tönen die Lieder', 'Nun will der Lenz uns grüßen', 'Winter ade', 'Im Märzen der Bauer', 'Summ, summ, summ']],
  [4, 'Hänsel und Gretel', 'Brüder Grimm', 'hoerspiel', 'haensel', ['Im Wald', 'Die Brotkrumen', 'Das Knusperhäuschen', 'Wieder zu Hause']],
  [5, 'Der Froschkönig', 'Brüder Grimm', 'hoerspiel', 'frosch', ['Die goldene Kugel', 'Am Königshof', 'Der eiserne Heinrich']],
  [6, 'Die Wichtelkinder', 'Elsa Beskow', 'hoerbuch', 'wichtel', kapitel(12)],
  [7, 'Das Lumpengesindel', 'Brüder Grimm', 'hoerspiel', 'lumpen', ['Das Lumpengesindel']],
  [8, 'Aschenputtel', 'Brüder Grimm', 'hoerspiel', 'aschen', ['Die Tauben', 'Der Haselbaum', 'Drei Nächte Tanz', 'Der goldene Schuh', 'Ruckedigu']],
  [9, 'Gute-Nacht-Lieder', 'Kinderlieder', 'lieder', 'schlaf', ['Der Mond ist aufgegangen', 'Schlaf, Kindlein, schlaf', 'Weißt du, wie viel Sternlein stehen', 'Guten Abend, gut’ Nacht', 'Die Blümelein, sie schlafen', 'Abend wird es wieder', 'Wer hat die schönsten Schäfchen', 'Müde bin ich, geh zur Ruh']],
  [10, 'Die sieben Raben', 'Brüder Grimm', 'hoerspiel', 'raben', ['Sieben Brüder', 'Sonne, Mond und Sterne', 'Der Glasberg']],
  [11, 'Geschichten aus dem Wald', 'Elsa Beskow', 'hoerbuch', 'wald', kapitel(16)],
  [12, 'Reineke Fuchs', 'Johann Wolfgang von Goethe', 'hoerbuch', 'fuchs', Array.from({ length: 12 }, (_, i) => `${i + 1}. Gesang`)],
  [13, 'Weihnachtslieder', 'Kinderlieder', 'lieder', 'weihnacht', ['Ihr Kinderlein, kommet', 'Alle Jahre wieder', 'Morgen, Kinder, wird’s was geben', 'O Tannenbaum', 'Leise rieselt der Schnee', 'Kling, Glöckchen, klingelingeling', 'Lasst uns froh und munter sein', 'Schneeflöckchen, Weißröckchen', 'Vom Himmel hoch', 'Stille Nacht']],
  [14, 'Die Schneekönigin', 'Hans Christian Andersen', 'hoerbuch', 'schnee', ['Der Spiegel und die Scherben', 'Ein kleiner Knabe und ein kleines Mädchen', 'Der Blumengarten', 'Prinz und Prinzessin', 'Das kleine Räubermädchen', 'Die Lappin und die Finnin', 'Im Schloss der Schneekönigin']],
  [15, 'Der Rattenfänger von Hameln', 'Brüder Grimm', 'hoerspiel', 'ratten', ['Die Ratten', 'Der Pfeifer', 'Der Lohn']],
];
