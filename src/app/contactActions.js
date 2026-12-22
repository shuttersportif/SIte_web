"use server";

import { Resend } from "resend";
import { getContent } from "../lib/getContent";

const resend = new Resend(process.env.RESEND_API_KEY);

// expéditeur par défaut fourni par Resend, utilisable sans domaine vérifié ;
// à remplacer par une adresse sur un domaine vérifié une fois celui-ci ajouté
// sur resend.com/domains
const FROM = "Formulaire de contact <onboarding@resend.dev>";

export async function sendContactMessage({ nom, email, tel, message, interests }) {
  if (!nom?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email?.trim() || "") || !message?.trim()) {
    return { ok: false, message: "Champs invalides." };
  }

  const content = await getContent();
  const to = content.settings.email;

  const { error } = await resend.emails.send({
    from: FROM,
    to,
    replyTo: email.trim(),
    subject: `Nouveau message de contact — ${nom.trim()}`,
    text: [
      `Nom : ${nom.trim()}`,
      `E-mail : ${email.trim()}`,
      tel?.trim() ? `Téléphone : ${tel.trim()}` : null,
      interests?.length ? `Intéressé par : ${interests.join(", ")}` : null,
      "",
      message.trim(),
    ]
      .filter(Boolean)
      .join("\n"),
  });

  if (error) {
    return { ok: false, message: error.message || "Échec de l'envoi." };
  }

  return { ok: true };
}
