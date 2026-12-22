"use client";

import { createClient } from "./supabase/browserClient";
import { getVisitorId } from "./visitorId";

// insertion directe (RLS autorise l'écriture publique sur page_visits) ;
// best-effort, ne doit jamais faire échouer la navigation du visiteur
export function trackVisit({ path, galleryId } = {}) {
  const visitorId = getVisitorId();
  if (!visitorId || !path) return;
  const supabase = createClient();
  supabase
    .from("page_visits")
    .insert({ path, gallery_id: galleryId || null, visitor_id: visitorId })
    .then(() => {}, () => {});
}
