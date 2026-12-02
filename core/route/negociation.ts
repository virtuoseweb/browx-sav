// NEGO-1201 (2026-12-01, décisions 17 et 25 de Simon) : lecture d'une demande commerciale (négociation) sur la partie écrite d'un message, pour les réponses
// T160 à T165 du routeur (core/route.ts, bloc « NEGO-1201 »). Pratique de l'équipe relevée sur 39 fils, rien au-delà : cinq familles, une seule à la fois.
// Échec fermé : deux familles lues, un mot d'offre de service, une demande de formateur déjà documentée ou un mot de litige rendent `null` (l'équipe garde la
// demande). Aucun seuil, aucun pourcentage, aucun prix : la lecture ne retient que des mots, jamais des valeurs.
import { motif, plier } from './texte.ts';
import {
  DEBUTANTE, DEBUTANTE_DEMANDE, DEBUTANTE_HORS, DISTRIBUTION_MARQUE, partenariatEcrit, partenariatPositif, PORTEUR_DEMANDE, PORTEUR_ELEVES, PORTEUR_STRUCTURE,
  PORTEUR_VOLUMES, PRO_MARQUEUR, PRO_PRIX, PRO_PRIX_ANGLAIS, propositionPartenariat, vocabulaireFerme, VOCABULAIRE_PRO_ANGLAIS, VOCABULAIRE_T18,
} from './lexiques.ts';

export type FamilleNegociation = 'ambassadrice' | 'revendeur' | 'code_premiere_commande' | 'geste_commercial' | 'formateur';

// Texte replié (lettres doublées réduites : « grossiste » → « grosiste », « commande » → « comande ») ; un jeton finit par « * » pour un préfixe.
const lu = (replie: string, sources: readonly string[]): boolean => sources.some((s) => new RegExp(motif(s).source).test(replie));
// Lexiques déjà compilés (core/route/lexiques.ts, PRO-PARTENARIAT-1202).
const luDe = (replie: string, re: readonly RegExp[]): boolean => re.some((r) => new RegExp(r.source).test(replie));

// PRO-PARTENARIAT-1202 : « distribu* » n'y est plus. Distribuer la marque est lu par lecturePartenariat (T69 par le moteur, jamais T161) ; « distribuez-vous
// en Belgique ? » est une question de livraison, pas une revente.
const REVENTE = ['revend*', 'revente', 'grossiste*', 'dropship*', 'drop shipping', 'referenc*'];
const TARIF_PRO = [
  'tarif* professionnel*', 'tarif pro', 'tarifs pro', 'prix pro', 'prix professionnel*', 'prix de gros', 'tarif* de gros', 'en gros', 'ingros', 'achat* en gros', 'compte pro',
  'tarif* preferentiel*', 'conditions professionnel*', 'prix revendeur*',
];
const FORMATION = ['formateur*', 'formatrice*', 'centre de formation', 'organisme de formation', 'ecole', 'academie', 'mes eleves', 'nos eleves', 'stagiaire*', 'formation*'];
const CODE = [
  'code promo*', 'code de reduction', 'code reduc*', 'code promotionnel*', 'coupon*', 'code de bienvenue', 'code bienvenue', 'bon de reduction', 'promo code', 'discount code',
];
const PREMIERE_COMMANDE = ['premiere commande', 'premier achat', 'first order'];
const REMISE = ['remise*', 'reduction*', 'promo*', 'code*', 'rabais', 'discount*'];
// Un code qui ne fonctionne pas est un problème de panier (fiche T98 du moteur), pas une négociation.
const CODE_EN_ECHEC = ['marche pas', 'fonctionne pas', 'passe pas', 'accepte pas', 'pas accepte*', 'refus*', 'invalide*', 'expire*', 'applique pas', 'pas applique*', 'pas pris en compte', 'erreur*'];
const GESTE = ['geste commercia*', 'geste* commercia*', 'faire un geste', 'un petit geste', 'un geste', 'geste de bonne volonte', 'rabais', 'remise exceptionnele', 'remise commerciale', 'remise supplementaire'];
// Une faute alléguée (colis, produit, retard, erreur) fait de la demande un litige ou une réclamation : jamais un geste sans preuve.
const FAUTE = [
  'endomage*', 'abime*', 'casse*', 'defectueu*', 'defaut*', 'manquant*', 'manque', 'perdu*', 'perte', 'retard*', 'pas recu*', 'non recu*', 'jamais recu*', 'erreur*', 'mauvais*',
  'rembours*', 'dedomag*', 'indemni*', 'faute*', 'responsable*', 'transporteur*', 'livreur*', 'colis', 'allergi*', 'reaction*', 'irritat*', 'brulure*',
];
// Offre de service ou de vente à Brow.X (démarchage) : ce n'est pas une demande de cliente.
const OFFRE = ['nous proposons', 'nous vous proposons', 'je vous propose', 'nous offrons', 'nous vous offrons', 'prestataire*', 'devis', 'agence*', 'notre societe', 'nos services', 'notre offre', 'nos offres', 'agency', 'nous pouvons vous'];
// Vocabulaire fermé de T18 élargi de deux mots outils (« pour recevoir vos produits » : la créatrice qui demande des produits en échange de contenu reçoit la
// même réponse, aucun produit offert) ; tout autre mot hors liste garde l'exception d'avant.
const VOCABULAIRE_AMBASSADRICE: ReadonlySet<string> = new Set([...VOCABULAIRE_T18, 'pour', 'recevoir']);
// Formateur : éléments demandés par T164.
const PROGRAMME = ['programme*', 'cursus', 'module*', 'syllabus', 'contenu de la formation', 'contenu de nos formations'];
const MARQUES = ['marque*', 'utilise*', 'utilisons', 'je travaille avec', 'nous travaillons avec'];
const RELANCE = [
  'reconsider*', 'negoci*', 'dernier prix', 'meilleur prix', 'effort*', 'insist*', 'revenir sur', 'tarif* preferentiel*', 'remise*', 'rabais', 'geste*', 'reduction*', 'tarif*', 'prix', 'code*',
];

const replie = (texte: string): string => plier(texte.normalize('NFKC'));

// Texte sans la demande de geste commercial : les familles (remboursement) de ce qui reste ne doivent rien lire d'autre.
export const sansGesteCommercial = (texte: string): string => texte.replace(/geste[s]?\s+commercia\w*/giu, ' ').replace(/\bun\s+(?:petit\s+)?geste\b/giu, ' ');

// Nombre d'élèves par an (ou par session) : un chiffre devant « élèves », « stagiaires » ou « personnes ».
const ELEVES_CHIFFRES = /(?:\d+|dix|vingt|trente|quarante|cinquante|cent)\s+(?:eleves?|stagiaires?|apprenant\w*|personnes?|participant\w*)/;

// Formateur qui a déjà donné les éléments que T164 demande (deux des trois : programme, nombre d'élèves, marques) : la demande revient à l'équipe.
export function formateurADocumente(texte: string): boolean {
  const r = replie(texte);
  const trois = [lu(r, PROGRAMME), ELEVES_CHIFFRES.test(r) || (lu(r, ['eleves', 'stagiaires']) && /\d/.test(r)), lu(r, MARQUES)];
  return trois.filter(Boolean).length >= 2;
}

// Famille de la demande, ou null (aucune famille lue, deux familles lues, offre de service, faute alléguée pour le geste).
export function familleNegociation(texte: string, nomsAdmis: readonly (string | null)[] = []): FamilleNegociation | null {
  const r = replie(texte);
  if (lu(r, OFFRE)) return null;
  const revente = lu(r, REVENTE);
  // PRO-PARTENARIAT-1202 (décision 38, fil 25) : un catalogue, une grille ou « vos tarifs » demandés par une professionnelle (salon, institut, compte pro).
  const tarifPro = lu(r, TARIF_PRO) || (luDe(r, PRO_MARQUEUR) && luDe(r, PRO_PRIX));
  const formation = lu(r, FORMATION);
  const code = lu(r, CODE) || (lu(r, PREMIERE_COMMANDE) && lu(r, REMISE));
  const geste = lu(r, GESTE);
  // Ambassadrice : la proposition affirmée de T18 (créatrice qui se présente, sans négation, sans argent, sans revente, vocabulaire fermé) ; tout autre message
  // sur la collaboration (fin de collaboration, impayé, contrat, arnaque, candidature, mineure…) reste à l'équipe.
  const ambassadrice = partenariatEcrit(texte) && partenariatPositif(texte) && propositionPartenariat(texte) && vocabulaireFerme(texte, VOCABULAIRE_AMBASSADRICE, nomsAdmis);
  const familles: FamilleNegociation[] = [];
  // Un code de bienvenue demandé en même temps qu'un tarif professionnel ou une revente : deux demandes, l'équipe.
  if (code) familles.push('code_premiere_commande');
  if (geste) familles.push('geste_commercial');
  if (formation && tarifPro && !revente) familles.push('formateur');
  else if (revente || tarifPro) familles.push(formation ? 'formateur' : 'revendeur');
  if (ambassadrice && !revente && !tarifPro) familles.push('ambassadrice');
  if (familles.length !== 1) return null;
  const famille = familles[0]!;
  // Formation avec revente (« je forme et je veux revendre ») : ni revendeur ni formateur, l'équipe.
  if (formation && revente) return null;
  if (famille === 'formateur' && !formation) return null;
  if (famille === 'code_premiere_commande' && lu(r, CODE_EN_ECHEC)) return null;
  if (famille === 'geste_commercial' && lu(r, FAUTE)) return null;
  // Revendeur : « tarifs de gros » sans aucune demande de revente est lu revendeur ; une question de formation seule n'est jamais une famille.
  return famille;
}

// Relance d'une négociation : la cliente reprend un sujet de prix, de remise, de code ou de geste (ou reste dans la famille déjà traitée), sans faute alléguée.
export function relanceNegociation(texte: string, nomsAdmis: readonly (string | null)[] = []): boolean {
  const r = replie(texte);
  if (lu(r, OFFRE) || lu(r, FAUTE)) return false;
  return familleNegociation(texte, nomsAdmis) !== null || lu(r, RELANCE);
}

// PRO-PARTENARIAT-1202 (2026-12-02, décision 38 de Simon : « Professionnels et partenariats », fils 1, 11, 12 et 25) : lecture lue AVANT les familles, dans
// cet ordre, sur la partie écrite d'un message français. `porteur` : partenariat porteur (structure de formation possédée, élèves comptés ou volumes, et une
// demande de partenariat, de tarifs ou d'équipement) : l'équipe, signalé. `distribution` : distribuer la marque : jamais T161, l'exception d'avant (le moteur
// y choisit T69 si les gammes ouvertes sont renseignées, sinon T70). `debutante` : ambassadrice, partenariat simple ou revente d'une personne qui vient de se
// former ou qui débute : T160. Aucune lecture : null (les familles de familleNegociation, inchangées). Échec fermé : une offre de service, une faute alléguée,
// un mot de contrat ou d'argent rendent null pour la débutante ; un code ou un geste demandé en même temps rend `deux_demandes` (l'exception d'avant).
// `deux_demandes` : débutante qui demande aussi un code ou un geste : aucune famille, l'exception d'avant (l'équipe).
export type LecturePartenariat = 'porteur' | 'distribution' | 'debutante' | 'deux_demandes';
export function lecturePartenariat(texte: string): LecturePartenariat | null {
  const r = replie(texte);
  if (lu(r, OFFRE)) return null;
  const structure = luDe(r, PORTEUR_STRUCTURE) || luDe(r, PORTEUR_VOLUMES) || PORTEUR_ELEVES.test(r);
  if (structure && luDe(r, PORTEUR_DEMANDE)) return 'porteur';
  if (luDe(r, DISTRIBUTION_MARQUE)) return 'distribution';
  if (luDe(r, DEBUTANTE) && luDe(r, DEBUTANTE_DEMANDE) && !lu(r, FAUTE) && !luDe(r, DEBUTANTE_HORS)) {
    const f = familleNegociation(texte);
    if (f === 'code_premiere_commande' || f === 'geste_commercial') return 'deux_demandes';
    return 'debutante';
  }
  return null;
}

// PRO-PARTENARIAT-1202 (décision 38, fil 25 : « professional pricing », « wholesale account ») : un message détecté anglais qui demande des prix
// professionnels, un compte de gros ou la revente, chaque mot dans le vocabulaire fermé VOCABULAIRE_PRO_ANGLAIS (aucune négation, aucun mot de litige,
// de remboursement, de distribution ni de formation) : la famille `revendeur` (T161). Tout autre message anglais : null (l'exception d'avant).
export function familleProAnglaise(texte: string, nomsAdmis: readonly (string | null)[] = []): FamilleNegociation | null {
  const r = replie(texte);
  return luDe(r, PRO_PRIX_ANGLAIS) && vocabulaireFerme(texte, VOCABULAIRE_PRO_ANGLAIS, nomsAdmis) ? 'revendeur' : null;
}
