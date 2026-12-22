import Hero from "../components/Hero";
import { getContent } from "../lib/getContent";
import { getPublicCourses } from "../lib/getPublicCourses";
import { CATEGORY_NAMES, fmt } from "../lib/galleryData";

export default async function Home() {
  const [content, courses] = await Promise.all([getContent(), getPublicCourses()]);

  // déjà triées par date décroissante : les 2 premières sont les dernières
  // galeries mises en ligne
  const latest = [...courses]
    .sort((a, b) => b.date.localeCompare(a.date))
    .slice(0, 2)
    .map((c) => ({
      id: c.id,
      nom: c.nom,
      cat: CATEGORY_NAMES[c.categorie] || c.categorie,
      date: fmt(c.date),
      src: c.photos[0]?.src,
    }));

  return <Hero content={content.hero} latest={latest} />;
}
