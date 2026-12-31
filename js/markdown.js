// Stellt die Hilfetexte dar. Kennt nur, was darin vorkommt: Zwischenueberschriften, Absaetze, Listen,
// Tabellen, Formeln, Bilder, Fettes, `Code` und Verweise. Baut Elemente, nie HTML aus Text.
import { breiteTabelle, el } from "./bausteine.js";

const IM_TEXT = /`([^`]+)`|\*\*(.+?)\*\*|\[([^\]]+)\]\(([^)]+)\)/g;
const LANG = 24;                         // laengere Zellen brauchen einen Umbruch

/** adresse(ziel): Verweisziel -> Adresse; bilder: {name: {src, width, height}}, mit Massen, damit
    beim Anzeigen nichts rutscht */
export function darstellen(text, adresse, bilder) {
  const zeilen = text.split("\n"), teile = [];
  const imText = t => fragment(t, adresse);
  for (let i = 0; i < zeilen.length;) {
    const z = zeilen[i];
    const solange = passt => {
      const ab = i;
      while (i < zeilen.length && passt(zeilen[i])) i++;
      return zeilen.slice(ab, i);
    };
    if (!z.trim()) i++;
    else if (z.startsWith("## ")) teile.push(el("h3", {}, zeilen[i++].slice(3)));
    else if (z.startsWith("```")) {
      i++;
      teile.push(el("pre", { tabIndex: 0 }, solange(x => !x.startsWith("```")).join("\n")));
      i++;
    } else if (z.startsWith("|")) teile.push(tabelle(solange(x => x.startsWith("|")), imText));
    else if (z.startsWith("- ")) teile.push(el("ul", {},
      ...solange(x => x.startsWith("- ")).map(x => el("li", {}, imText(x.slice(2))))));
    else if (/^\d+\. /.test(z)) teile.push(el("ol", {},
      ...solange(x => /^\d+\. /.test(x)).map(x => el("li", {}, imText(x.replace(/^\d+\. /, ""))))));
    else if (z.startsWith("![")) {
      const [, alt, ziel] = zeilen[i++].match(/^!\[([^\]]*)\]\(([^)]+)\)/);
      teile.push(el("img", { alt, ...bilder[ziel.split("/").pop()] }));
    } else teile.push(el("p", {}, imText(solange(x => x.trim() && !/^(## |```|\||- |\d+\. |!\[)/.test(x)
      || x === z).join(" "))));
  }
  return teile;
}

function fragment(text, adresse) {
  const teile = document.createDocumentFragment();
  let ab = 0;
  for (const t of text.matchAll(IM_TEXT)) {
    teile.append(text.slice(ab, t.index));
    ab = t.index + t[0].length;
    if (t[1]) teile.append(el("code", {}, t[1]));
    else if (t[2]) teile.append(el("b", {}, fragment(t[2], adresse)));
    else teile.append(el("a", { href: adresse(t[4]) }, t[3]));
  }
  teile.append(text.slice(ab));
  return teile;
}

function tabelle(zeilen, imText) {
  const [koepfe, , ...rest] = zeilen.map(z => z.trim().replace(/^\||\|$/g, "").split("|").map(x => x.trim()));
  const sichtbar = x => x.replace(IM_TEXT, "$1$2$3").length;
  if (rest.every(z => z.slice(1).every(x => sichtbar(x) <= LANG)))
    return breiteTabelle(koepfe.map(imText), rest.map(z => z.map(imText)));
  return el("table", { className: "worte" },
    el("thead", {}, el("tr", {}, ...koepfe.map(k => el("th", { scope: "col" }, imText(k))))),
    el("tbody", {}, ...rest.map(z => el("tr", {}, ...z.map(x => el("td", {}, imText(x)))))));
}
