"use server";

import { supabaseAdmin } from "../../lib/supabaseAdmin";
import { getAdminUser } from "../../lib/requireAdmin";

async function requireAdminSession() {
  const user = await getAdminUser();
  if (!user) throw new Error("Accès refusé");
}

function dayN(iso) {
  const [y, m, d] = iso.slice(0, 10).split("-").map(Number);
  return Math.round(Date.UTC(y, m - 1, d) / 86400000);
}

// reconstruit, à partir des vraies tables Supabase, la même forme de données
// que l'ancien générateur de démo (src/lib/adminData.js) : le Dashboard et
// les Stats n'ont ainsi pas besoin d'être réécrits en profondeur
export async function getDashboardData() {
  await requireAdminSession();

  const [{ data: orders }, { data: profiles }, { data: galleries }, { data: visits }] = await Promise.all([
    supabaseAdmin
      .from("orders")
      .select(
        "id, statut, sous_total, remise, total, created_at, user_id, order_items(id, prix, telechargements_max, telechargements_restants, photos(numero, gallery_id))"
      )
      .order("created_at", { ascending: false }),
    supabaseAdmin
      .from("profiles")
      .select("id, first_name, last_name, email, phone, created_at")
      .order("created_at", { ascending: false }),
    supabaseAdmin.from("galleries").select("id, nom, categorie, lieu, date"),
    supabaseAdmin
      .from("page_visits")
      .select("created_at, gallery_id")
      .gte("created_at", new Date(Date.now() - 400 * 86400000).toISOString()),
  ]);

  const clients = (profiles || []).map((p, i) => ({
    i,
    nom: `${p.first_name || ""} ${p.last_name || ""}`.trim() || p.email || "—",
    email: p.email,
    tel: p.phone,
    inscrit: (p.created_at || "").slice(0, 10),
    userId: p.id,
  }));
  const clientIndexByUserId = new Map(clients.map((c) => [c.userId, c.i]));

  const orderItems = (o) =>
    (o.order_items || []).map((it) => ({
      gal: it.photos?.gallery_id ?? null,
      n: it.photos?.numero ?? null,
      prix: Number(it.prix) || 0,
      dl: Math.max(0, (it.telechargements_max ?? 0) - (it.telechargements_restants ?? 0)),
    }));

  const mappedOrders = (orders || []).map((o) => {
    const created = new Date(o.created_at);
    return {
      id: o.id,
      client: clientIndexByUserId.has(o.user_id) ? clientIndexByUserId.get(o.user_id) : null,
      date: created.toISOString().slice(0, 10),
      heure: created.toISOString().slice(11, 16),
      items: orderItems(o),
      sub: Number(o.sous_total) || 0,
      remise: Number(o.remise) || 0,
      total: Number(o.total) || 0,
      statut: o.statut,
    };
  });

  const T = dayN(new Date().toISOString());

  const visitsByDay = {};
  const visitsByGalleryDay = {};
  (visits || []).forEach((v) => {
    const d = dayN(v.created_at);
    visitsByDay[d] = (visitsByDay[d] || 0) + 1;
    if (v.gallery_id) {
      const byDay = (visitsByGalleryDay[v.gallery_id] ||= {});
      byDay[d] = (byDay[d] || 0) + 1;
    }
  });

  const gals = (galleries || []).map((g) => {
    const visitsByDayForGal = visitsByGalleryDay[g.id] || {};
    return {
      id: g.id,
      nom: g.nom,
      categorie: g.categorie,
      lieu: g.lieu,
      date: g.date,
      visitsByDay: visitsByDayForGal,
      visits: Object.values(visitsByDayForGal).reduce((a, v) => a + v, 0),
    };
  });

  return { gals, orders: mappedOrders, clients, visits: visitsByDay, T };
}
