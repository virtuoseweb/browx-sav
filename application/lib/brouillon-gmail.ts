// Brouillon Gmail de l'équipe sur une demande (BROUILLON-PREVENIR-1222, Brow.X, 2026-12-22, « Prévenir sans bloquer ») : montré avant d'écrire, il
// n'empêche plus d'envoyer. Seul compte un brouillon plus récent que le dernier message de la demande (reçu ou envoyé) : un plus ancien est périmé.
// Nos propres brouillons (essai du service, réponse en attente de départ) ne sont jamais montrés ici.
import { estNotreBrouillon } from './envoi-manuel.ts';
import type { FilsAffiches, MessageAffiche } from './lecture-directe.ts';

export const BROUILLON_GMAIL = {
  titre: 'Un brouillon Gmail existe déjà pour cette cliente.',
  suite: 'Vous pouvez envoyer votre réponse quand même. Le brouillon reste dans Gmail.',
  voir: 'Voir le brouillon',
} as const;

export function brouillonDeLEquipe(lus: Pick<FilsAffiches, 'fils'>): Pick<MessageAffiche, 'date' | 'texte'> | null {
  const messages = lus.fils.flatMap((f) => f.messages);
  const dernier = Math.max(0, ...messages.filter((m) => !m.brouillon).map((m) => m.date));
  return messages
    .filter((m) => m.brouillon && m.date > dernier && !estNotreBrouillon(m.texte))
    .sort((a, b) => b.date - a.date)[0] ?? null;
}
