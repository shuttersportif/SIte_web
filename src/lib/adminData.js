import { CATEGORY_NAMES } from "./galleryData";

export const euro = (n) =>
  new Intl.NumberFormat("fr-FR", {
    style: "currency",
    currency: "EUR",
    minimumFractionDigits: Math.round((n || 0) * 100) % 100 ? 2 : 0,
    maximumFractionDigits: 2,
  }).format(n || 0);
export const euro0 = (n) =>
  new Intl.NumberFormat("fr-FR", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }).format(n || 0);
export const num = (n) => new Intl.NumberFormat("fr-FR").format(Math.round(n || 0));

const MOIS_C = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
export function fmt(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return `${d} ${MOIS_C[m - 1]} ${y}`;
}

function dayN(iso) {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}
function isoOf(n) {
  return new Date(n * 86400000).toISOString().slice(0, 10);
}

export function catName(id) {
  return CATEGORY_NAMES[id] || id;
}

const MOIS_F = [
  "janvier", "février", "mars", "avril", "mai", "juin",
  "juillet", "août", "septembre", "octobre", "novembre", "décembre",
];

// agrégations partagées par le tableau de bord et les statistiques : ventes
// par galerie/photo, et séries mensuelles/quotidiennes
export function aggregate(db) {
  const byGal = {};
  const byPhoto = {};
  db.gals.forEach((g) => {
    byGal[g.id] = { sold: 0, rev: 0 };
  });
  db.orders.forEach((o) => {
    if (o.statut !== "payee") return;
    const share = o.total / o.items.length;
    o.items.forEach((it) => {
      if (byGal[it.gal]) {
        byGal[it.gal].sold++;
        byGal[it.gal].rev += share;
      }
      const key = `${it.gal}|${it.n}`;
      const e = (byPhoto[key] = byPhoto[key] || { gal: it.gal, n: it.n, achats: 0, dl: 0 });
      e.achats++;
      e.dl += it.dl || 0;
    });
  });
  return { byGal, byPhoto };
}

// somme du total d'un mois (YYYY-MM) de commandes non remboursées
export function monthRevenue(db, ym) {
  return db.orders
    .filter((o) => o.date.startsWith(ym) && o.statut === "payee")
    .reduce((a, o) => a + o.total, 0);
}
export function monthOrderCount(db, ym) {
  return db.orders.filter((o) => o.date.startsWith(ym) && o.statut === "payee").length;
}
export function monthVisits(db, ym) {
  let total = 0;
  Object.entries(db.visits).forEach(([day, v]) => {
    if (isoOf(Number(day)).startsWith(ym)) total += v;
  });
  return total;
}
export function shiftMonth(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}
export function monthShortLabel(ym) {
  const [, m] = ym.split("-").map(Number);
  return ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."][m - 1];
}
export function monthFullLabel(ym) {
  const [y, m] = ym.split("-").map(Number);
  return `${MOIS_F[m - 1]} ${y}`;
}
export function delta(a, b) {
  if (!b) return a ? "Nouveau" : "—";
  const d = Math.round(((a - b) / b) * 100);
  return (d > 0 ? "▲ +" : d < 0 ? "▼ −" : "") + Math.abs(d) + " %";
}

// somme les vraies visites quotidiennes d'une galerie (table page_visits) sur
// une plage de jours donnée
export function galVisitsInRange(g, start, end) {
  const byDay = g.visitsByDay || {};
  let total = 0;
  for (let x = start; x <= end; x++) total += byDay[x] || 0;
  return total;
}

export { dayN, isoOf };
