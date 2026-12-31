// FACTURE-SERVICE-0101 (Simon, 2026-12-31 : « le service l'enverrait seul si la commande est certaine et l'adresse e-mail identique. Une correction de facture […] doit être automatisée ») :
// la cliente demande sa facture, une facture refaite avec ses informations, ou le justificatif d'un remboursement. Le CODE reconnaît la demande et la commande, l'équipe n'a rien à faire.
// Le PDF est celui de l'application (core/facture.ts, core/facture-pdf.ts), refait au moment de l'envoi depuis Shopify ; ni lui ni les informations corrigées ne sont gardés en base.
// Module PUR. Au moindre doute, null : la demande suit la rédaction ordinaire, comme avant.
import { lire } from './route/lexiques.ts';
import { plier } from './anonymize.ts';
import type { CommandeDocument, CorrectionFacture } from './facture.ts';
import type { Entree } from './route/types.ts';

export const FAIT_FACTURE = 'facture_envoyee';
export const FAIT_FACTURE_CORRIGEE = 'facture_corrigee';
export const FAIT_AVOIR = 'avoir_envoye';
const PREFIXE_COMMANDE = 'document_de_';
export const DOCUMENTS_MAX = 5; // borne de `redactions.faits_cites` : une famille et cinq commandes
export type FamilleFacture = 'facture' | 'corrigee' | 'avoir';
export interface DocumentsAEnvoyer { famille: FamilleFacture; commandes: string[] }
const FAIT_DE: Readonly<Record<FamilleFacture, string>> = { facture: FAIT_FACTURE, corrigee: FAIT_FACTURE_CORRIGEE, avoir: FAIT_AVOIR };

export const faitsDesDocuments = (d: DocumentsAEnvoyer): string[] => [FAIT_DE[d.famille], ...d.commandes.map((n) => `${PREFIXE_COMMANDE}${n.replace('#', '')}`)];
export function documentsDesFaits(faits: readonly string[] | null | undefined): DocumentsAEnvoyer | null {
  const famille = (Object.keys(FAIT_DE) as FamilleFacture[]).find((f) => faits?.includes(FAIT_DE[f]) === true);
  const commandes = (faits ?? []).filter((f) => /^document_de_\d{4,7}$/.test(f)).map((f) => `#${f.slice(PREFIXE_COMMANDE.length)}`);
  return famille === undefined || commandes.length === 0 ? null : { famille, commandes };
}

const net = (t: string): string => ` ${plier(t.replace(/<?https?:\/\/\S+/g, ' ')).replace(/[^a-z0-9€$]+/g, ' ').trim()} `;
const FACTURE = / (?:factur\w*|invoices?|recu d achat|rechnung(?:en)?|fattura|fatture) /;
const AVOIR = / (?:justificatifs? (?:de|du) (?:mon |ce |votre )?remboursement|(?:facture d |note d )avoir|notes? de credit|credit notes?|preuve (?:de|du) remboursement|justificante (?:de|del) reembolso|nota de credito|factura rectificativa de abono) /;
const CORRECTION = / (?:corrig\w*|correct\w*|rectif\w*|modif\w*|chang\w*|refaire|reediter|retablir|au nom d\w*|a l ordre de|a nombre de|raison sociale|ma societe|mon entreprise|mon institut|razon social|empresa|company|firma|rechnungsadresse|adresse de facturation|datos (?:fiscales|de facturacion)|tva|vat|nif|cif|iva|siret|siren|intracom\w*|ust|autonom[ao]) /;
// Toute autre demande, un avantage fiscal, une mention à établir ou des montants à changer : une personne ou la rédaction ordinaire.
const AUTRE = / (?:douan\w*|aduanas?|customs|zoll|exoner\w*|exempt\w*|autoliquid\w*|reverse charge|hors taxes?|sans tva|ht|detax\w*|tax free|proforma|pro forma|devis|toutes|todas|all (?:my|the|of|invoices)|alle|acompte|litige|plainte|avocat|banque|arnaque|annul\w*|cancel\w*|echang\w*|colis|paquet\w*|package|parcel|livr\w*|recu (?:mon|ma|le|la|les)|manqu\w*|casse\w*|retard|quand|pourquoi|code promo|remise|reduction|allerg\w*|avant de commander|voudrais commander|realizar un pedido|prochaines? commandes?|a l avenir|desormais) /;
const REMBOURSER = / rembours\w* | reembols\w* | refund\w* /;
// Elle écrit ses informations sans dire « corrigez » (769) : n° fiscal, code postal. Un n° de commande ou de téléphone n'en est pas un.
const DONNEES = /\b(?:[A-Z]\d{7,8}|\d{7,8}[A-Z]|[A-Z]{2}[A-Z0-9]{2}?\d{8,11}|\d{5})\b(?!\d)/i;
const EXEMPLE_NON_REMPLI = /\[[^\]]{2,40}\]|\bx{3,}\b/i;
const MOTS_MAX = 140;
// Elle la demande : « ci-joint la facture de ma commande » (826) n'en demande aucune.
const DEMANDE = / (?:besoin|envo\w*|obtenir|recevoir|avoir|souhait\w*|voudr\w*|aimer\w*|pouvez|pourri\w*|peux|possible|svp|sil vous plait|s il vous plait|merci de|faut|refaire|reediter|retablir|etablir|mettez|mettre|corrig\w*|rectif\w*|pas (?:recu|trouve)|need|send|could|can you|please|not received|haven t received|necesit\w*|solicit\w*|quisiera|enviar\w*|no he recibido|brauch\w*|schicken|zukommen|bitte|vorrei|inviar\w*) /;
const DEJA_LA = / (?:ci joint\w*|ci dessous|ci dessus|je (?:vous )?joins|en piece jointe|vous trouverez|attached|adjunt\w*|adjunto|anbei|incomprehension|exemplaires?|il est (?:note|ecrit|indique)|comme indique) /;

const sansLesCommandes = (t: string, n: readonly string[]): string => n.reduce((x, c) => x.replaceAll(c, ' ').replaceAll(c.replace('#', ''), ' '), t);
export function lireDemandeDeFacture(texte: string, intentions: readonly (string | null | undefined)[], ecrites: readonly string[] = []): FamilleFacture | null {
  if (intentions.length < 2 || !intentions.every((i) => i === 'facture') || EXEMPLE_NON_REMPLI.test(texte)) return null;
  const t = net(texte.replace(/adresse de livraison (?:reste )?inchang\w*/giu, ' '));
  if (t.trim().split(' ').length > MOTS_MAX || !DEMANDE.test(t) || DEJA_LA.test(t) || AUTRE.test(t) || lire(texte).signaux.size > 0) return null;
  if (AVOIR.test(t)) return CORRECTION.test(t.replace(AVOIR, ' ')) ? null : 'avoir';
  if (!FACTURE.test(t) || REMBOURSER.test(t)) return null;
  return CORRECTION.test(t) || DONNEES.test(sansLesCommandes(texte, ecrites).replace(/(?<=\d)[ .-](?=\d)/g, '')) ? 'corrigee' : 'facture';
}

// Son n° fiscal n'est pas le n° d'un autre colis (685) : retiré avant de chercher si elle parle d'une autre commande (core/commande-seule.ts indiceContraire).
export const sansNumeroFiscal = (t: string): string => t.replace(/(?<![A-Za-z0-9])(?:[A-Za-z]{2}[ -]?)?(?:[A-Za-z]-?)?\d(?:[ .-]?\d){6,13}-?[A-Za-z]?(?![A-Za-z0-9])/g, ' ');

// Commandes dont les documents partent : écrites dans le message, retenue par les faits, lue sur la pièce, sinon la seule de l'adresse. Chacune relue dans Shopify avec l'adresse de
// l'expéditrice ; l'envoi la relit encore (documentPourLAdresse). Une commande absente ou d'une autre adresse : rien pour aucune.
// `non` : la raison, comptée par le passage (`redaction_facture_non_<raison>`).
export function documentsAEnvoyer(d: { entree: Readonly<Entree>; texte: string; intentions: readonly (string | null | undefined)[]; ecrites: readonly string[]; retenue: string | null; seule: string | null; suite: boolean }): DocumentsAEnvoyer | { non: string } {
  const { entree: e } = d;
  if (!e.expediteur.authentifie || e.expediteur.replyToDifferent || e.A === null || e.B === null) return { non: 'expediteur' };
  if ([e.A, e.B].some((c) => c === null || c.intentionSeconde != null || c.signaux.length > 0 || c.instructionDetectee === true)) return { non: 'lecture' };
  const famille = lireDemandeDeFacture(d.texte, d.intentions, d.ecrites);
  if (famille === null) return { non: 'demande' };
  // Une correction ne se garde pas : après un premier échange, ou écrite en plusieurs messages, la facture refaite perdrait ce qu'elle a dit avant. L'équipe la refait.
  if (famille !== 'avoir' && (d.suite || e.fil.messagesSortants > 0 || e.messages.length !== 1)) return { non: 'plusieurs_messages' };
  const commandes = [...new Set(d.ecrites.length > 0 ? d.ecrites : d.retenue !== null ? [d.retenue] : d.seule !== null ? [d.seule] : [])];
  if (commandes.length === 0 || commandes.length > (famille === 'facture' ? DOCUMENTS_MAX : 1) || !commandes.every((n) => /^#\d{4,7}$/.test(n))) return { non: commandes.length === 0 ? 'sans_commande' : 'commandes' };
  const connue = (n: string): boolean => n === d.seule || e.commandes[n]?.emailIdentique === true;
  if (!commandes.every(connue)) return { non: 'autre_adresse' };
  if (famille === 'avoir' && e.commandes[commandes[0]!] !== undefined && e.commandes[commandes[0]!]!.remboursement !== true) return { non: 'jamais_remboursee' };
  return { famille, commandes };
}

// --- À l'envoi ---
const memeAdresse = (a: string | null, b: string): boolean => a !== null && a.trim().toLowerCase() === b.trim().toLowerCase();
// Invariant : un document ne part qu'à l'adresse e-mail de SA commande, relue dans Shopify à cet instant.
export function documentPourLAdresse(c: CommandeDocument | null, destinataire: string, famille: FamilleFacture): c is CommandeDocument {
  return c !== null && memeAdresse(c.client.email, destinataire) && c.total > 0 && (famille !== 'avoir' || c.remboursements.length > 0);
}
// Correction complète : ce que la cliente a écrit et qui n'a pas été relevé (n° fiscal, code postal) rend la demande à l'équipe, jamais une facture à moitié corrigée.
export function correctionComplete(texte: string, c: CorrectionFacture, commandes: readonly string[]): boolean {
  if ([c.nom, c.societe, c.adresse, c.tva].every((v) => v == null || v.trim() === '')) return false;
  const t = sansLesCommandes(texte, commandes);
  if (/ (?:au nom d\w*|a nombre de|raison sociale|razon social|(?:ma|notre) societe|mon entreprise|mi empresa) /.test(net(t)) && !c.nom && !c.societe) return false;
  if ((/\b(?:n\.?\s?i\.?\s?f|c\.?i\.?f|tva|vat|iva|ust|siret|siren)\b/iu.test(t) && /\d{6,}|\b[a-z]?\d{7,8}[a-z]?\b/iu.test(t.replace(/(?<=\d)[ .](?=\d)/g, ''))) && !c.tva) return false;
  return !(/\b\d{5}\b(?!\s*€)/u.test(c.tva ? t.replaceAll(c.tva, ' ') : t) && !c.adresse);
}

export const GABARIT_FACTURE = 'Bonjour {prenom},\n\nMerci pour votre message.';
const liste = (n: readonly string[]): string => (n.length < 2 ? n.join('') : `${n.slice(0, -1).join(', ')} et ${n.at(-1)}`);
export function paragrapheFacture(d: DocumentsAEnvoyer): string {
  const une = d.commandes.length === 1;
  const de = `${une ? 'votre commande' : 'vos commandes'} n° ${liste(d.commandes.map((n) => n.slice(1)))}`;
  if (d.famille === 'avoir') return `Vous trouverez en pièce jointe la note de crédit de ${de}. Elle justifie le remboursement pour votre comptabilité.`;
  if (d.famille === 'corrigee') return `Vous trouverez en pièce jointe la facture de ${de}, refaite avec les informations que vous nous avez indiquées.\n\nMerci de les vérifier. Si un point reste à corriger, répondez simplement à cet e-mail.`;
  return `Vous trouverez en pièce${une ? '' : 's'} jointe${une ? '' : 's'} ${une ? 'la facture' : 'les factures'} de ${de}.\n\nSi une information est à corriger, répondez simplement à cet e-mail.`;
}
