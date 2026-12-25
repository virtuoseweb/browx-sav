// Carte de « À confirmer » (CARTE-LISIBLE-1225, Simon : « ce qui doit être à confirmer doit être scannable pour prendre une décision rapide avec toutes les informations utiles »).
// Fonctions pures : ce que la cliente et Futurlog ont écrit, nettoyé ; ce que le service a promis ; la décision à prendre, son bouton principal et son groupe. Affichage seulement :
// aucune route, aucun envoi, aucune garde ne lit ce fichier. Les textes montrés viennent d'une cliente ou de Futurlog : texte seul, jamais interprété.
import { EMAIL_RE, TEL_FR_RE, TEL_INTERNATIONAL_RE } from '../../core/anonymize.ts';
import type { PreuveDemandee } from '../../core/preuves-futurlog.ts';
import { annonceUneSuite } from '../../core/redaction.ts';
import { sansSignatureFuturlog, sorteReponseFuturlog } from '../../core/suite-portail.ts';
import { estFormulaire, exclusionDuMessage, parserFormulaire } from '../../eval/extract.ts';
import { lireTexteMessage } from '../../jobs/entree.ts';
import type { MessageGmail } from '../../connectors/gmail.ts';
import type { LigneEtatFuturlog, ObservationSuivie } from '../../store/etats-futurlog.ts';
import type { RetourDeCommande } from '../../store/logistique.ts';
import { FRAICHEUR_JOURS_DEMANDE, faitsVerifies, jour } from './demandes.ts';
import { texteFuturlog } from './fil-futurlog.ts';
import { A_CONFIRMER, ENQUETE_FAITS_EQUIPE } from './vocabulaire-equipe.ts';
import { A_DECIDER } from './vocabulaire-synthese.ts';

// --- Textes ---

// Adresse e-mail et téléphone : jamais sur la carte (ils servent dans la demande, pas pour décider). Un n° de suivi ou de commande reste : seules les formes d'un téléphone partent.
const TEL_LOCAL = /(?<![\p{L}\p{N}#])(?:0\d(?:[ .\-/]?\d){7,9}|[679]\d{2}[ .-]\d{2,3}[ .-]\d{2,3}(?:[ .-]\d{2,3})?)(?!\d)/gu;
const TEL_NOMME = /((?:t[ée]l(?:[ée]phone)?|tel[ée]fono|m[óo]vil|portable|phone|mobile|whatsapp)\.?\s*(?:est|es|is|:|n°)?\s*(?:le\s+)?)\+?\d[\d .\-/]{6,16}\d/giu;
const MENTIONS: readonly string[] = [A_CONFIRMER.emailRetire, A_CONFIRMER.telephoneRetire];
export function sansCoordonnees(texte: string): string {
  const t = texte.replace(EMAIL_RE, A_CONFIRMER.emailRetire).replace(TEL_NOMME, `$1${A_CONFIRMER.telephoneRetire}`).replace(TEL_INTERNATIONAL_RE, A_CONFIRMER.telephoneRetire)
    .replace(TEL_FR_RE, A_CONFIRMER.telephoneRetire).replace(TEL_LOCAL, A_CONFIRMER.telephoneRetire);
  return t.split('\n').filter((l) => !MENTIONS.includes(l.trim())).join('\n'); // une ligne de signature réduite à son téléphone
}

const PIED = /^\s*(?:envoy[ée] (?:depuis|de|à partir|avec|via)|t[ée]l[ée]charger outlook|sent (?:from|with|via)|get outlook|enviado (?:desde|con)|obtener outlook|inviato (?:da|con)|gesendet (?:von|mit)|verzonden vanaf)\b.{0,80}$/iu;
// La première phrase de l'e-mail du formulaire de la boutique, dans ses langues : un message qui commence par elle est un formulaire transféré, pas ce que la cliente a écrit.
const ENTETE_FORMULAIRE = /^\s*(?:vous avez reçu un nouveau message|you(?:['’]ve| have)? received a new message|has recibido un nuevo mensaje|hai ricevuto un nuovo messaggio|sie haben eine neue nachricht)/iu;
const SALUTATION = /^\s*(?:bonjour|bonsoir|coucou|salut|hello|hi|hey|good (?:morning|afternoon|evening)|hola|buen[oa]s (?:d[ií]as|tardes|noches)|buongiorno|buonasera|ciao|hallo|guten tag)(?![\p{L}])(?:\s+(?:[àa] (?:tous|vous)|madame|monsieur|l[’']équipe|myriam|cindy|there))?[\s,;:!.]*/iu;
const majuscule = (t: string): string => (t === '' ? t : t[0]!.toLocaleUpperCase('fr-FR') + t.slice(1));
const uneLigne = (t: string): string | null => { const x = t.replace(/\s+/g, ' ').trim(); return /[\p{L}\p{N}?!]/u.test(x) ? majuscule(x) : null; };

const FORMULE = /\s+(?:(?:bien|tr[eè]s)\s+)?(?:cordialement|best regards|kind regards|saludos|cordiali saluti)\b[^.!?]{0,40}$/iu;

// Ce que la cliente a écrit, seul : le champ Message d'un formulaire (français, anglais, espagnol, italien : eval/extract.ts), ou son e-mail sans citation, pied, salutation, adresse ni
// téléphone. Formulaire illisible, notification, réponse automatique, message de Futurlog : null, jamais le corps brut.
export function messageDeLaCliente(m: MessageGmail, boite: string): string | null {
  if (exclusionDuMessage(m) !== null) return null;
  // Un formulaire cité plus bas dans une réponse n'est pas lu : seule la réponse compte.
  const libre = estFormulaire(m) ? '' : lireTexteMessage(m, boite).texte;
  const lu = estFormulaire(m) || ENTETE_FORMULAIRE.test(libre) ? parserFormulaire(m.texte)?.message : libre;
  if (lu === undefined) return null;
  const lignes = lu.split('\n').filter((l) => !PIED.test(l));
  return uneLigne(sansCoordonnees(lignes.join('\n')).trim().replace(SALUTATION, '').replace(FORMULE, ''));
}

// Ce que Futurlog a écrit : sans salutation, signature ni Markdown.
const SALUTATION_FUTURLOG = /^\s*(?:bonjour|bonsoir|hello)(?:[ \t]+[^\s,.!?]+){0,3}[ \t]*(?:[,!]\s*|\n+)/iu;
export function messageDeFuturlog(texte: string): string | null {
  const t = texteFuturlog(sansSignatureFuturlog(texte)).replace(/\[([^\]\n]+)\]\(\s*https?:[^)\s]*\s*\)/g, '$1').replace(/^[ \t]*(?:#{1,6}|>|[-*+])[ \t]+/gm, '').replace(/(^|\s)[_*]([^_*\n]+)[_*](?=[\s.,;:!?]|$)/gm, '$1$2');
  return uneLigne(sansCoordonnees(t).replace(SALUTATION_FUTURLOG, ''));
}

// Début d'un texte : la fin d'une phrase si elle tombe assez loin, sinon un mot. `entier` : le texte complet quand il est plus long que ce qui est montré.
export const LONGUEUR_EXTRAIT = 200;
export interface Extrait { court: string; entier: string | null }
export function extrait(texte: string, max = LONGUEUR_EXTRAIT): Extrait {
  if (texte.length <= max + 20) return { court: texte, entier: null };
  const debut = texte.slice(0, max);
  const phrase = [...debut.matchAll(/[.!?…](?=\s)/g)].at(-1)?.index ?? -1;
  if (phrase >= max * 0.55) return { court: debut.slice(0, phrase + 1), entier: texte };
  return { court: `${debut.slice(0, Math.max(debut.lastIndexOf(' '), max - 40)).replace(/[\s,;:]+$/, '')}…`, entier: texte };
}

// Réponse du service : les phrases qui annoncent une suite (même règle que l'exécuteur, core/redaction.ts annonceUneSuite), deux au plus ; sinon son début.
export function promesse(texte: string): Extrait & { promis: boolean } {
  const dites = texte.split(/(?<=[.!?…])\s+/).filter((ph) => annonceUneSuite({ gabarit: ph, faitsCites: [], intention: null } as unknown as Parameters<typeof annonceUneSuite>[0]));
  if (dites.length === 0) return { ...extrait(texte), promis: false };
  const { court } = extrait(dites.slice(0, 2).join(' '), LONGUEUR_EXTRAIT + 60);
  return { court: majuscule(court), entier: court === texte ? null : texte, promis: true };
}

// --- Les faits ---

export interface FaitCarte { cle: 'commande' | 'produits' | 'colis' | 'renvoi' | 'retour' | 'reclamation' | 'fait' | 'photos'; texte: string; alerte?: boolean }
export interface EntreesFaits {
  commande: string | null; commandeLe: Date | null; produits: readonly { titre: string; quantite: number }[];
  observation: ObservationSuivie | null; etat: LigneEtatFuturlog | null; retours: readonly Pick<RetourDeCommande, 'annonceLe' | 'revenuLe'>[];
  reclamation: { ticket: string; creeLe: Date; resolue: boolean; citee: boolean } | null; // `citee` : son n° est déjà écrit à côté du message de Futurlog ; lue au portail de Futurlog
  tickets: readonly { commande: string; statut: string; le: Date }[]; // ouvertes par le service
  ecritLe: Date | null; // dernier message de l'équipe à Futurlog
  dejaFait: readonly { texte: string; le: Date }[]; photos: number;
}
const PRODUITS_MAX = 3;
const TITRE_MAX = 48;
const coupe = (t: string): string => (t.length <= TITRE_MAX ? t : `${t.slice(0, Math.max(t.lastIndexOf(' ', TITRE_MAX), TITRE_MAX - 12))}…`);

// Seulement ce que la base sait : une valeur inconnue ne s'affiche pas. L'état du colis passe par les mêmes règles que la page d'une demande (lib/demandes.ts faitsVerifies).
export function faitsDeLaCarte(e: EntreesFaits, maintenant: Date): FaitCarte[] {
  const F = A_CONFIRMER.faits;
  const faits: FaitCarte[] = [];
  if (e.commandeLe !== null) faits.push({ cle: 'commande', texte: F.commandeDu(jour(e.commandeLe, maintenant)) });
  if (e.produits.length > 0) {
    const montres = e.produits.slice(0, e.produits.length === PRODUITS_MAX + 1 ? PRODUITS_MAX + 1 : PRODUITS_MAX);
    const autres = e.produits.slice(montres.length).reduce((n, p) => n + p.quantite, 0);
    faits.push({ cle: 'produits', texte: `${montres.map((p) => F.produit(p.quantite, coupe(p.titre))).join(', ')}${autres === 0 ? '' : F.autres(autres)}` });
  }
  if (e.commande !== null) {
    const { renvoi, ...etat } = e.etat ?? { renvoi: undefined };
    if (renvoi !== undefined) faits.push({ cle: 'renvoi', texte: F.renvoyee(renvoi) });
    const lus = faitsVerifies({
      numeros: [e.commande], shopify: null, futurlog: e.etat === null ? [] : [etat as LigneEtatFuturlog], observations: e.observation === null ? [] : [e.observation], tickets: e.reclamation === null ? [...e.tickets] : [],
    }, maintenant)[0]!.faits.slice(0, -1); // la dernière dit seulement quand Futurlog a été vérifié
    const colis = lus.filter((f) => f.source === 'futurlog');
    const livre = e.observation?.etat === 90;
    faits.push(...(livre ? colis.slice(-1) : colis).map((f): FaitCarte => ({ cle: 'colis', texte: f.texte, ...(f.alerte === true ? { alerte: true } : {}) })));
    const o = e.observation;
    if (colis.length === 0 && o !== null && o.derniereVue.getTime() >= maintenant.getTime() - FRAICHEUR_JOURS_DEMANDE * 86_400_000) {
      const texte = ENQUETE_FAITS_EQUIPE.futurlog_etat?.[String(o.etat)] ?? null;
      if (texte !== null) faits.push({ cle: 'colis', texte });
    }
    const retour = e.retours[0];
    if (retour !== undefined) faits.push({ cle: 'retour', texte: retour.revenuLe === null ? F.retourAnnonce(jour(retour.annonceLe, maintenant)) : F.retourRevenu(jour(retour.revenuLe, maintenant)) });
    if (e.reclamation !== null) faits.push({ cle: 'reclamation', texte: e.reclamation.citee ? F.reclamationOuverte(jour(e.reclamation.creeLe, maintenant)) : (e.reclamation.resolue ? F.reclamationReglee : F.reclamation)(e.reclamation.ticket, jour(e.reclamation.creeLe, maintenant)) });
    const ticket = lus.filter((f) => f.source === 'service').at(-1);
    if (ticket !== undefined) faits.push({ cle: 'reclamation', texte: ticket.texte, ...(ticket.alerte === true ? { alerte: true } : {}) });
  }
  if (e.ecritLe !== null) faits.push({ cle: 'reclamation', texte: F.ecritAFuturlog(jour(e.ecritLe, maintenant)) });
  for (const f of e.dejaFait) faits.push({ cle: 'fait', texte: `${f.texte} le ${jour(f.le, maintenant)}` });
  if (e.photos > 0) faits.push({ cle: 'photos', texte: F.photos(e.photos) });
  return [...faits.filter((f) => f.alerte === true), ...faits.filter((f) => f.alerte !== true)]; // ce qui presse se lit en premier
}

// --- La décision ---

export type Principal = 'repondre' | 'rembourser' | 'futurlog' | 'shopify' | 'reclamation' | 'ouvrir';
export const GROUPES_A_CONFIRMER = ['futurlog', 'argent', 'colis', 'suite'] as const;
export type GroupeAConfirmer = (typeof GROUPES_A_CONFIRMER)[number];
export interface Decision { phrase: string; principal: Principal; groupe: GroupeAConfirmer }

export interface EntreesDecision {
  quoi: 'geste' | 'futurlog'; preuve: PreuveDemandee | null; sansPiece: boolean; futurlog: { texte: string | null } | null; mailFuturlog: boolean; commande: string | null; gestes: readonly string[]; sujet: string | null;
  montantRembourse: string | null; rembourse: boolean; reponse: unknown; filId: string | null; lienShopify: boolean;
}

// Dans cet ordre : ce qui change la commande d'abord (elle peut partir), puis l'argent, puis la réclamation et le renvoi. Le premier conseil donne le bouton principal.
const CONSEILS: readonly { geste: string; principal: Principal; groupe: GroupeAConfirmer }[] = [
  { geste: 'annulation', principal: 'shopify', groupe: 'colis' }, { geste: 'modification_adresse', principal: 'shopify', groupe: 'colis' }, { geste: 'remboursement', principal: 'rembourser', groupe: 'argent' },
  { geste: 'ticket_transporteur', principal: 'reclamation', groupe: 'colis' }, { geste: 'renvoi', principal: 'shopify', groupe: 'colis' },
  { geste: 'facture', principal: 'repondre', groupe: 'suite' }, { geste: 'geste_commercial', principal: 'repondre', groupe: 'argent' },
];
const GROUPE_DU_SUJET: Readonly<Record<string, GroupeAConfirmer>> = { erreur_preparation: 'colis', produit_defectueux: 'colis', livre_non_recu: 'colis', suivi_colis: 'colis', modification: 'colis', suivi_retour: 'argent', retractation: 'argent', annulation: 'argent' };

// Une seule fonction pour la phrase et le bouton : ils ne se contredisent jamais. Elle nomme la décision, la personne tranche.
export function decider(d: EntreesDecision): Decision {
  const D = A_CONFIRMER.decision;
  const ecrire: Principal = d.filId === null ? 'ouvrir' : 'repondre';
  if (d.rembourse && d.quoi === 'geste' && d.futurlog === null) return { phrase: D.direRemboursement(d.montantRembourse), principal: ecrire, groupe: 'argent' };
  if (d.mailFuturlog) return { phrase: D.mailFuturlog, principal: 'ouvrir', groupe: 'futurlog' };
  if (d.futurlog !== null) {
    if (d.preuve !== null && d.sansPiece) return { phrase: d.preuve === 'photos' ? D.demanderPhotos : D.demanderAttestation, principal: ecrire, groupe: 'futurlog' };
    const t = d.futurlog.texte;
    const phrase = d.preuve === 'photos' ? D.photos : d.preuve === 'attestation' ? D.attestation : t === null ? D.lireFuturlog : t.includes('?') ? D.questionFuturlog : D.futurlog[sorteReponseFuturlog(t, d.commande)];
    return { phrase, principal: 'futurlog', groupe: 'futurlog' };
  }
  const conseils = CONSEILS.filter((c) => d.gestes.includes(c.geste));
  const premier = conseils[0];
  if (premier !== undefined) {
    const possible = premier.principal === 'rembourser' ? d.commande !== null : premier.principal === 'shopify' ? d.lienShopify : premier.principal === 'reclamation';
    const dits = conseils.map((c) => D.conseils[c.geste as keyof typeof D.conseils]);
    const choix = d.gestes.includes('remboursement') && d.gestes.includes('renvoi');
    const phrase = dits.length === 1 ? (premier.geste === 'remboursement' ? D.rembourserOuNon : majuscule(dits[0]!)) : choix && dits.length === 2 ? D.choisir(dits[0]!, dits[1]!) : D.decider(dits);
    return { phrase, principal: possible ? premier.principal : ecrire, groupe: premier.groupe };
  }
  const sujet = d.sujet !== null && Object.hasOwn(A_DECIDER, d.sujet) ? d.sujet : null;
  if (sujet !== null) return { phrase: A_DECIDER[sujet]!.action.replace(/\.$/, ''), principal: ecrire, groupe: GROUPE_DU_SUJET[sujet] ?? 'suite' };
  return { phrase: d.reponse === null ? D.lire : D.tenir, principal: ecrire, groupe: 'suite' };
}

// Groupes non vides, dans l'ordre fixe ; dans chacun, l'attente la plus longue d'abord.
export function parGroupe<T extends { depuis: Date; id: number }>(demandes: readonly T[], groupe: (d: T) => GroupeAConfirmer): { groupe: GroupeAConfirmer; demandes: T[] }[] {
  const triees = [...demandes].sort((a, b) => a.depuis.getTime() - b.depuis.getTime() || a.id - b.id);
  return GROUPES_A_CONFIRMER.map((g) => ({ groupe: g, demandes: triees.filter((d) => groupe(d) === g) })).filter((x) => x.demandes.length > 0);
}
