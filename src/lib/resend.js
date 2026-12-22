import { Resend } from "resend";

export const resend = new Resend(process.env.RESEND_API_KEY);

// expéditeur par défaut fourni par Resend, utilisable sans domaine vérifié ;
// à remplacer par une adresse sur un domaine vérifié une fois celui-ci ajouté
// sur resend.com/domains
export const EMAIL_FROM = "Théo — Photographe de course <onboarding@resend.dev>";
