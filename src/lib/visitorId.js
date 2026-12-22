const KEY = "visitor_id";

// identifiant anonyme persistant par navigateur, utilisé pour compter les
// visites côté tableau de bord admin — jamais relié à un compte client
export function getVisitorId() {
  if (typeof window === "undefined") return null;
  try {
    let id = localStorage.getItem(KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}
