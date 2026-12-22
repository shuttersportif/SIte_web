"use client";

import { useEffect, useRef } from "react";
import { usePathname } from "next/navigation";
import { trackVisit } from "../lib/trackVisit";

// enregistre une visite par changement de page, hors admin/espace client
export default function VisitTracker() {
  const pathname = usePathname();
  const last = useRef(null);

  useEffect(() => {
    if (!pathname || pathname.startsWith("/admin") || pathname.startsWith("/mon-espace")) return;
    if (last.current === pathname) return;
    last.current = pathname;
    trackVisit({ path: pathname });
  }, [pathname]);

  return null;
}
