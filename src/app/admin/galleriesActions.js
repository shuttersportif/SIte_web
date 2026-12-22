"use server";

import { revalidatePath, revalidateTag } from "next/cache";
import { supabaseAdmin } from "../../lib/supabaseAdmin";
import { getAdminUser } from "../../lib/requireAdmin";

const TOKEN_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";
const PIN_RE = /^\d{4}$/;

function slugify(nom) {
  return nom
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/(^-|-$)/g, "");
}

function genToken() {
  return Array.from({ length: 6 }, () => TOKEN_ALPHABET[Math.floor(Math.random() * TOKEN_ALPHABET.length)]).join("");
}

// étape 1 : crée la galerie et réserve, pour chaque photo, une URL signée
// d'upload direct vers Supabase Storage — le fichier ne transite jamais par
// le serveur Next.js (dont la limite de taille de requête, même augmentée,
// reste inadaptée à plusieurs photos HD envoyées d'un coup sur Vercel)
export async function prepareGalleryUpload({ nom, date, lieu, categorie, vis, pin, photoCount }) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };
  if (!nom?.trim() || !photoCount) return { ok: false, message: "Données manquantes." };
  if (vis === "privee" && !PIN_RE.test(pin || "")) {
    return { ok: false, message: "Indiquez un code PIN à 4 chiffres pour une galerie privée." };
  }

  const base = slugify(nom) || "galerie";
  let id = base;
  let suffix = 1;
  for (;;) {
    const { data: existing } = await supabaseAdmin.from("galleries").select("id").eq("id", id).maybeSingle();
    if (!existing) break;
    suffix += 1;
    id = `${base}-${suffix}`;
  }

  const token = vis === "privee" ? genToken() : null;

  const { error: galError } = await supabaseAdmin.from("galleries").insert({
    id,
    nom: nom.trim(),
    categorie,
    lieu: lieu?.trim() || "",
    date: date || new Date().toISOString().slice(0, 10),
    visibilite: vis,
    token,
    pin: vis === "privee" ? pin : null,
  });
  if (galError) return { ok: false, message: galError.message };

  // toutes les URLs signées sont demandées en parallèle plutôt que photo
  // par photo, pour ne pas payer N allers-retours réseau l'un après l'autre
  const results = await Promise.all(
    Array.from({ length: photoCount }, (_, i) => i + 1).map(async (numero) => {
      const path = `${id}/${numero}.jpg`;
      const [{ data: webSigned, error: webErr }, { data: origSigned, error: origErr }] = await Promise.all([
        supabaseAdmin.storage.from("gallery-web").createSignedUploadUrl(path),
        supabaseAdmin.storage.from("gallery-originals").createSignedUploadUrl(path),
      ]);
      return { numero, path, webSigned, origSigned, error: webErr || origErr };
    })
  );

  const failed = results.find((r) => r.error);
  if (failed) {
    await supabaseAdmin.from("galleries").delete().eq("id", id);
    return { ok: false, message: failed.error.message };
  }

  const uploads = results.map((r) => ({ numero: r.numero, path: r.path, webToken: r.webSigned.token, originalToken: r.origSigned.token }));

  return { ok: true, galleryId: id, token, uploads };
}

// étape 2 : une fois les fichiers envoyés directement depuis le navigateur
// (voir src/lib/uploadToSignedUrl.js), enregistre les lignes photos
export async function finalizeGalleryPhotos({ galleryId, photos, prix }) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };

  const rows = photos.map(({ numero, path }) => ({
    gallery_id: galleryId,
    numero,
    src: supabaseAdmin.storage.from("gallery-web").getPublicUrl(path).data.publicUrl,
    original_path: path,
    prix: prix || 15,
  }));

  const { error } = await supabaseAdmin.from("photos").insert(rows);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/galerie");
  revalidateTag("public-galleries");
  return { ok: true };
}

// nettoyage si l'upload échoue en cours de route (fichiers déjà envoyés
// orphelins compris, pour ne pas laisser traîner des galeries vides)
export async function cancelGalleryUpload(galleryId) {
  const admin = await getAdminUser();
  if (!admin) return;

  for (const bucket of ["gallery-web", "gallery-originals"]) {
    const { data: files } = await supabaseAdmin.storage.from(bucket).list(galleryId);
    if (files?.length) {
      await supabaseAdmin.storage.from(bucket).remove(files.map((f) => `${galleryId}/${f.name}`));
    }
  }

  await supabaseAdmin.from("galleries").delete().eq("id", galleryId);
}

// liste pour l'onglet Galeries de l'admin — via la clé service_role pour
// voir aussi les galeries privées (la policy RLS publique ne couvre que
// visibilite = 'publique')
export async function listGalleries() {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };

  const { data, error } = await supabaseAdmin
    .from("galleries")
    .select("id, nom, categorie, lieu, date, visibilite, token, pin, photos(src, numero)")
    .order("date", { ascending: false });
  if (error) return { ok: false, message: error.message };

  const galleries = data.map((g) => {
    const sorted = [...g.photos].sort((a, b) => a.numero - b.numero);
    return {
      id: g.id,
      nom: g.nom,
      categorie: g.categorie,
      lieu: g.lieu,
      date: g.date,
      visibilite: g.visibilite,
      token: g.token,
      pin: g.pin,
      photoCount: g.photos.length,
      cover: sorted[0]?.src || null,
    };
  });

  return { ok: true, galleries };
}

export async function toggleGalleryVisibility(galleryId, nextVisibilite, pin) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };
  if (nextVisibilite === "privee" && !PIN_RE.test(pin || "")) {
    return { ok: false, message: "Indiquez un code PIN à 4 chiffres pour une galerie privée." };
  }

  const token = nextVisibilite === "privee" ? genToken() : null;
  const { error } = await supabaseAdmin
    .from("galleries")
    .update({ visibilite: nextVisibilite, token, pin: nextVisibilite === "privee" ? pin : null })
    .eq("id", galleryId);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/galerie");
  revalidateTag("public-galleries");
  return { ok: true, token };
}

export async function regenerateGalleryToken(galleryId) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };

  const token = genToken();
  const { error } = await supabaseAdmin.from("galleries").update({ token }).eq("id", galleryId);
  if (error) return { ok: false, message: error.message };

  return { ok: true, token };
}

// détail complet pour la modale d'édition : infos de la galerie + toutes
// ses photos, chacune avec son propre prix
export async function getGalleryDetail(galleryId) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };

  const { data, error } = await supabaseAdmin
    .from("galleries")
    .select("id, nom, categorie, lieu, date, visibilite, token, pin, photos(id, numero, src, prix)")
    .eq("id", galleryId)
    .single();
  if (error) return { ok: false, message: error.message };

  const photos = [...data.photos].sort((a, b) => a.numero - b.numero);
  return {
    ok: true,
    gallery: {
      id: data.id,
      nom: data.nom,
      categorie: data.categorie,
      lieu: data.lieu,
      date: data.date,
      visibilite: data.visibilite,
      token: data.token,
      pin: data.pin,
    },
    photos,
  };
}

// modifie les infos de la galerie ; le prix se règle photo par photo via
// updatePhotoPrice, pin n'est appliqué que si la galerie est privée
export async function updateGallery(galleryId, { nom, date, lieu, categorie, pin, visibilite }) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };
  if (!nom?.trim()) return { ok: false, message: "Indiquez le nom de la course." };
  if (visibilite === "privee" && pin != null && !PIN_RE.test(pin)) {
    return { ok: false, message: "Le code PIN doit comporter 4 chiffres." };
  }

  const update = { nom: nom.trim(), date, lieu: lieu?.trim() || "", categorie };
  if (visibilite === "privee" && pin != null) update.pin = pin;

  const { error: galError } = await supabaseAdmin.from("galleries").update(update).eq("id", galleryId);
  if (galError) return { ok: false, message: galError.message };

  revalidatePath("/galerie");
  revalidateTag("public-galleries");
  return { ok: true };
}

// prix d'une photo individuelle
export async function updatePhotoPrice(photoId, prix) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };
  const value = Number(prix);
  if (!Number.isFinite(value) || value < 0) return { ok: false, message: "Prix invalide." };

  const { error } = await supabaseAdmin.from("photos").update({ prix: value }).eq("id", photoId);
  if (error) return { ok: false, message: error.message };

  revalidatePath("/galerie");
  revalidateTag("public-galleries");
  return { ok: true };
}

// réserve des URLs signées pour ajouter des photos à une galerie existante,
// en poursuivant la numérotation après la dernière photo en place
export async function prepareAddPhotos(galleryId, photoCount) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };
  if (!photoCount) return { ok: false, message: "Aucune photo à ajouter." };

  const { data: last } = await supabaseAdmin
    .from("photos")
    .select("numero")
    .eq("gallery_id", galleryId)
    .order("numero", { ascending: false })
    .limit(1);
  const start = (last?.[0]?.numero || 0) + 1;

  const results = await Promise.all(
    Array.from({ length: photoCount }, (_, i) => start + i).map(async (numero) => {
      const path = `${galleryId}/${numero}.jpg`;
      const [{ data: webSigned, error: webErr }, { data: origSigned, error: origErr }] = await Promise.all([
        supabaseAdmin.storage.from("gallery-web").createSignedUploadUrl(path),
        supabaseAdmin.storage.from("gallery-originals").createSignedUploadUrl(path),
      ]);
      return { numero, path, webSigned, origSigned, error: webErr || origErr };
    })
  );

  const failed = results.find((r) => r.error);
  if (failed) return { ok: false, message: failed.error.message };

  const uploads = results.map((r) => ({ numero: r.numero, path: r.path, webToken: r.webSigned.token, originalToken: r.origSigned.token }));

  return { ok: true, uploads };
}

// retire une photo (fichiers Storage + ligne photos) — échoue si elle fait
// partie d'une commande existante (order_items en restreint la suppression,
// pour ne jamais perdre l'historique d'une vente)
export async function deletePhoto(galleryId, photoId, numero) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };

  const { error } = await supabaseAdmin.from("photos").delete().eq("id", photoId);
  if (error) {
    return { ok: false, message: "Cette photo fait partie d'une commande et ne peut pas être supprimée." };
  }

  const path = `${galleryId}/${numero}.jpg`;
  await supabaseAdmin.storage.from("gallery-web").remove([path]);
  await supabaseAdmin.storage.from("gallery-originals").remove([path]);

  revalidatePath("/galerie");
  revalidateTag("public-galleries");
  return { ok: true };
}

// accès public à une galerie privée (voir src/app/galerie-privee/[token]) :
// pas d'authentification requise, juste le token de l'URL + le code PIN
// transmis au client par l'admin — via supabaseAdmin car la policy RLS
// publique sur galleries ne couvre que visibilite = 'publique'
export async function unlockPrivateGallery(token, pin) {
  if (!token || !PIN_RE.test(pin || "")) return { ok: false, message: "Code PIN incorrect." };

  const { data, error } = await supabaseAdmin
    .from("galleries")
    .select("id, nom, categorie, lieu, date, pin, photos(id, numero, src, prix)")
    .eq("token", token)
    .eq("visibilite", "privee")
    .maybeSingle();

  if (error || !data || data.pin !== pin) {
    return { ok: false, message: "Code PIN incorrect." };
  }

  const photos = [...data.photos]
    .sort((a, b) => a.numero - b.numero)
    .map((p) => ({ id: p.id, src: p.src, prix: p.prix }));

  return {
    ok: true,
    gallery: { id: data.id, nom: data.nom, categorie: data.categorie, lieu: data.lieu, date: data.date, photos },
  };
}

// supprime entièrement une galerie : fichiers Storage puis ligne galleries
// (cascade sur photos) — échoue si une de ses photos fait partie d'une
// commande existante
export async function deleteGallery(galleryId) {
  const admin = await getAdminUser();
  if (!admin) return { ok: false, message: "Accès refusé." };

  const { error } = await supabaseAdmin.from("galleries").delete().eq("id", galleryId);
  if (error) {
    return { ok: false, message: "Cette galerie a des photos vendues et ne peut pas être supprimée." };
  }

  for (const bucket of ["gallery-web", "gallery-originals"]) {
    const { data: files } = await supabaseAdmin.storage.from(bucket).list(galleryId);
    if (files?.length) {
      await supabaseAdmin.storage.from(bucket).remove(files.map((f) => `${galleryId}/${f.name}`));
    }
  }

  revalidatePath("/galerie");
  revalidateTag("public-galleries");
  return { ok: true };
}
