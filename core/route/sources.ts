// Sources des variables du moteur de conversation (lot 3, tranche 3b ; docs/agent-ia.md « Moteur de conversation ») : chaque variable d'une fiche du
// catalogue (core/route/catalogue.ts) nomme une source de ce registre, et c'est le CODE qui en tire la valeur, sur l'entrée du routeur et les faits de
// reprise. L'IA ne fournit aucune valeur (son schéma, core/moteur.ts schemaChoix, n'a pas de champ pour cela). Une variable dont la source n'est pas ici
// rend la fiche non admissible ; une source qui ne rend rien (null) refuse le choix (moteur_variable_absente), sauf le prénom, dont l'absence donne
// « Bonjour, » (repli de core/modeles.ts).
// Lot D (tranche 7) : pays de livraison (shippingAddress.countryCodeV2, table fixe des noms avec article, PAYS_LIVRAISON) est une source. Sources NON
// construites, nommées en suite dans tasks/todo.md (aucune valeur inventée) : titre d'un produit reconnu dans le message (`nom_produit` : produit du
// catalogue, tranche 6 ; LineItem.title est lu par le connecteur mais un titre de ligne n'est pas « le produit dont parle la cliente »), phrases fixes
// qui dépendent d'un fait absent de l'entrée (nombre d'articles manquants, type du ticket ouvert, commandes citées au pluriel, objet d'un remboursement).
import { lienSuiviConforme } from './lien-suivi.ts';
import type { CommandeLue, Entree, FaitsReprise } from './types.ts';

export const SOURCES = ['prenom_voie1', 'numero_commande_ancre', 'order_number_ancre', 'lien_suivi_conforme', 'pays_livraison_ancre', 'numero_commande_voie1'] as const;

// Noms des pays de livraison avec leur article (gabarits T51, T52 : « à destination de {pays_livraison} »). Table fermée, celle du réglage
// pays_tiers_douane du registre (docs/decisions-delegation.md : « contient la Suisse ; l'équipe ajoute d'autres pays ») : un code absent ne donne
// aucune valeur, la demande va à l'équipe. Étendre la table suit l'écran du réglage (suite PAYS-TIERS-REGLAGE).
export const PAYS_LIVRAISON: Readonly<Record<string, string>> = { CH: 'la Suisse' };
// Nom avec article d'un code pays (countryCodeV2) de la table fermée ; null hors table. Partagé par le routeur et l'exécuteur, qui relit le pays à l'envoi
// (SOURCE-PAYS-ENVOI, 2026-11-23 : aucun pays gardé sur la ligne d'envoi, aucune adresse en base).
export const nomDuPays = (code: unknown): string | null => typeof code === 'string' && Object.hasOwn(PAYS_LIVRAISON, code) ? PAYS_LIVRAISON[code]! : null;
export type SourceVariable = (typeof SOURCES)[number];

// Ce que dit chaque source, en clair (documentation et rapport).
export const DESCRIPTION_SOURCE: Readonly<Record<SourceVariable, string>> = {
  prenom_voie1: 'prénom de la commande retenue, voie 1 de R13, cité dans le message ou le nom affiché (core/route.ts prenomPour)',
  numero_commande_ancre: 'n° de la commande ancrée par l\'extracteur strict (R5), identité confirmée, forme #12345',
  order_number_ancre: 'le même n°, sans « # » (tickets Futurlog)',
  lien_suivi_conforme: 'lien de suivi de la commande ancrée, validé par core/route/lien-suivi.ts (hôte de la liste fermée, un seul lien)',
  pays_livraison_ancre: 'pays de l\'adresse de livraison de la commande ancrée (countryCodeV2), nom avec article de la table fermée PAYS_LIVRAISON',
  numero_commande_voie1: 'n° de la commande ancrée (R5), relue, non annulée, voie 1 de R13 (même adresse, expéditeur authentifié, sans Reply-To différent), identité jamais infirmée',
};

// Argent, annulation et retour (ouvarg, 2026-11-23) : commande de la voie 1 SEULE (registre H10 : « Identité par la voie 1 seule : même adresse que la
// commande, expéditeur authentifié, sans Reply-To différent ; en voie 2 ou 3, la demande va à l'équipe »). Une exception rendue avant la lecture de
// l'identité (R13) porte identiteConfirmee null : la voie 1 la prouve ici (même lecture que core/recours.ts commandeAncree) ; un refus (false) ferme.
export function commandeVoie1(e: Entree, f: FaitsReprise): CommandeLue | null {
  const n = f.identiteConfirmee !== false && f.numeroFaible === false && typeof f.numeroRetenu === 'string' && /^#\d{4,7}$/.test(f.numeroRetenu) ? f.numeroRetenu : null;
  const c = n === null ? undefined : e.commandes[n];
  if (c === undefined || c.etatRelu !== true || c.annulee !== false) return null;
  return c.emailIdentique === true && e.expediteur.authentifie === true && e.expediteur.replyToDifferent === false ? c : null;
}

// Commande ancrée et identité confirmée : condition commune à toute source qui révèle une donnée de la commande (règle 3 de la conception).
const ancree = (f: FaitsReprise): string | null =>
  f.identiteConfirmee === true && f.numeroFaible === false && typeof f.numeroRetenu === 'string' && /^#\d{4,7}$/.test(f.numeroRetenu) ? f.numeroRetenu : null;

// Valeur d'une source ; null : rien de sûr (jamais une valeur devinée).
export function valeurDe(source: string, e: Entree, f: FaitsReprise | undefined): string | null {
  if (f === undefined || f === null) return null;
  try {
    switch (source) {
      case 'prenom_voie1': return typeof f.prenom === 'string' && f.prenom.trim() !== '' ? f.prenom : null;
      case 'numero_commande_ancre': return ancree(f);
      case 'order_number_ancre': return ancree(f)?.slice(1) ?? null;
      case 'lien_suivi_conforme': {
        const n = ancree(f);
        if (n === null) return null;
        const l = lienSuiviConforme(e.commandes[n]?.colisSuivi);
        return l.ok ? l.lien : null;
      }
      case 'numero_commande_voie1': return commandeVoie1(e, f) === null ? null : f.numeroRetenu;
      case 'pays_livraison_ancre': {
        const n = ancree(f);
        return n === null ? null : nomDuPays(e.commandes[n]?.pays);
      }

      default: return null;
    }
  } catch {
    return null;
  }
}

export const estSource = (s: string): s is SourceVariable => (SOURCES as readonly string[]).includes(s);
