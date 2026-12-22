"use server";

import { getContent } from "../lib/getContent";
import { resend, EMAIL_FROM } from "../lib/resend";

export async function sendContactMessage({ nom, email, tel, message, interests }) {
  if (!nom?.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email?.trim() || "") || !message?.trim()) {
    return { ok: false, message: "Champs invalides." };
  }

  const content = await getContent();
  const to = content.settings.email;

  const { error } = await resend.emails.send({
    from: EMAIL_FROM,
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
