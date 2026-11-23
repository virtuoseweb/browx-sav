// Lecture de la réponse de Futurlog à un ticket F1 (colis non arrivé) ou F3 (livré non reçu), décision de délégation « lecture de la réponse Futurlog »
// (Simon, 2026-11-23 : la réponse de Futurlog au ticket est une raison d'écrire, à transformer en étape du parcours ; docs/decisions-delegation.md).
// Classifieur FERMÉ par lexiques, fonction pure : le dernier commentaire de Futurlog (texte au-dessus du séparateur de l'historique réglé, comme les constats
// lus V3a de core/futurlog-mail.ts) donne UN constat de la liste, sinon `autre`. Sens sûr partout :
//  - sans séparateur réglé, ou séparateur absent du mail : rien n'est lu (null) ; Zendesk recopie l'historique, donc le texte du ticket créé par le service et
//    le message de la cliente, où « perdu » ou « enquête » se liraient ;
//  - deux constats trouvés, ou une expression niée (« n'est pas perdu », « aucune preuve de livraison ») : `autre` ;
//  - les lexiques sont des expressions de plusieurs mots, repliées (minuscules, sans accent) ; aucun chiffre, aucun nom, aucune phrase réelle relevée :
//    ils sont à compléter sur des réponses réelles (suite A2-LEXIQUES-REELS).
// Aucun texte n'est gardé ni rendu ; seul le code du constat sort d'ici.
import { MARQUEUR_ZENDESK, replier } from './futurlog-mail.ts';

// Liste fermée (brief des actions A, 2026-11-23). `autre` : rien de sûr, la réponse reste à lire par l'équipe.
export const CONSTATS_FUTURLOG = [
  'colis_retrouve', 'perte_confirmee', 'livre_avec_preuve', 'retour_expediteur', 'adresse_a_corriger', 'demande_pieces', 'enquete_en_cours', 'autre',
] as const;
export type ConstatFuturlog = (typeof CONSTATS_FUTURLOG)[number];
// Tickets dont la réponse se lit ici : F1 (enquête transporteur) et F3 (réclamation livré non reçu). F2 et F7 gardent les constats lus V3a.
export const TICKETS_CONSTAT_FUTURLOG = ['F1', 'F3'] as const;

// Expressions repliées (core/futurlog-mail.ts replier) : plusieurs mots chacune, pour qu'un mot seul (« perdu », « livré ») ne décide jamais.
export const LEXIQUES_CONSTAT: Readonly<Record<Exclude<ConstatFuturlog, 'autre'>, readonly string[]>> = {
  colis_retrouve: ['colis a ete retrouve', 'colis a bien ete retrouve', 'avons retrouve le colis', 'colis a ete reexpedie', 'colis est reparti', 'remis en livraison'],
  perte_confirmee: ['colis est perdu', 'colis a ete perdu', 'declare perdu', 'considere comme perdu', 'perte du colis est confirmee', 'perte confirmee'],
  livre_avec_preuve: ['preuve de livraison', 'livre contre signature', 'bon de livraison signe', 'photo de la livraison'],
  retour_expediteur: ['retour a l\'expediteur', 'retourne a l\'expediteur', 'colis est revenu', 'revenu a notre entrepot', 'en retour vers notre entrepot'],
  adresse_a_corriger: ['adresse est incomplete', 'adresse incomplete', 'adresse est erronee', 'adresse erronee', 'adresse incorrecte', 'corriger l\'adresse'],
  demande_pieces: ['merci de nous fournir', 'merci de nous transmettre', 'pouvez-vous nous transmettre', 'pouvez-vous nous fournir', 'attestation de non reception'],
  enquete_en_cours: ['enquete est en cours', 'enquete en cours', 'avons ouvert une enquete', 'ouverture d\'une enquete', 'en attente du retour du transporteur'],
};

// Négation dans les quelques mots qui précèdent une expression : l'expression ne compte pas, et le message entier devient `autre` (sens sûr).
const NEGATION = /(?:^|[\s'])(?:pas|non|ni|jamais|aucun|aucune|sans)(?:\s|$)/;
const FENETRE_NEGATION = 24;

// Constat d'un texte déjà replié. Une expression trouvée deux fois ne compte qu'une fois ; deux constats différents : `autre`.
export function constatDuTexte(texte: string): ConstatFuturlog {
  const trouves = new Set<Exclude<ConstatFuturlog, 'autre'>>();
  for (const [constat, expressions] of Object.entries(LEXIQUES_CONSTAT) as [Exclude<ConstatFuturlog, 'autre'>, readonly string[]][]) {
    for (const e of expressions) {
      for (let i = texte.indexOf(e); i >= 0; i = texte.indexOf(e, i + 1)) {
        if (NEGATION.test(texte.slice(Math.max(0, i - FENETRE_NEGATION), i))) return 'autre';
        trouves.add(constat);
      }
    }
  }
  return trouves.size === 1 ? [...trouves][0]! : 'autre';
}

// Constat du dernier commentaire d'un e-mail Futurlog (corps entier, avec le marqueur Zendesk). null : rien n'est lisible sans risque (pas de marqueur,
// séparateur non réglé ou absent du mail).
export function constatDuCorps(corps: string, separateur: string | null): ConstatFuturlog | null {
  if (separateur === null) return null;
  const debut = corps.indexOf(MARQUEUR_ZENDESK);
  if (debut < 0) return null;
  const apres = replier(corps.slice(debut + MARQUEUR_ZENDESK.length));
  const coupe = apres.indexOf(replier(separateur));
  if (coupe < 0) return null;
  return constatDuTexte(apres.slice(0, coupe));
}

// Réglage (page Réglages, administration) : absent ou `oui` = la lecture joue en ombre (mesure seule) ; `non` coupe. Aucun envoi n'existe encore pour ces
// constats (suite A2-ENVOI) : la réponse de Futurlog reste à lire par l'équipe dans tous les cas.
export const CLE_CONSTAT_FUTURLOG = 'constat_futurlog_actif';
export const constatFuturlogOuvertDeValeur = (brute: string | null): boolean => brute === null || brute === 'oui';
