// E-mails automatiques selon un évènement de commande Shopify (EMAILS-AUTO-1222, Brow.X : « définir les e-mails automatiques qu'on veut selon les
// évènements possibles de Shopify »). Fonctions PURES, sans lecture ni envoi : liste fermée des évènements, date de chacun, variables, contrôle du
// texte, rendu (texte et HTML). Le texte est écrit par l'équipe ; une variable inconnue pour une commande retient l'e-mail, jamais une valeur inventée.
import { porteUnMarqueur } from './a-personnaliser.ts';
import type { TypeDocument } from './facture.ts';

export const EVENEMENTS = [
  'commande_passee', 'paiement_attendu', 'expediee_en_partie', 'commande_expediee', 'en_livraison', 'livraison_echouee', 'commande_livree', 'commande_annulee', 'commande_remboursee',
] as const;
export type Evenement = (typeof EVENEMENTS)[number];
export const estEvenement = (v: string): v is Evenement => (EVENEMENTS as readonly string[]).includes(v);

export const VARIABLES_EMAIL = ['prenom', 'numero', 'total', 'transporteur', 'numero_suivi', 'lien_suivi', 'montant_rembourse'] as const;
export type VariableEmail = (typeof VARIABLES_EMAIL)[number];
const TOUJOURS: readonly VariableEmail[] = ['prenom', 'numero', 'total'];
const SUIVI: readonly VariableEmail[] = ['transporteur', 'numero_suivi', 'lien_suivi'];
export function variablesDe(e: Evenement): readonly VariableEmail[] {
  if (['expediee_en_partie', 'commande_expediee', 'en_livraison', 'livraison_echouee', 'commande_livree'].includes(e)) return [...TOUJOURS, ...SUIVI];
  return e === 'commande_remboursee' ? [...TOUJOURS, 'montant_rembourse'] : TOUJOURS;
}
// Documents joignables : l'avoir seulement après un remboursement ou une annulation.
export function piecesDe(e: Evenement): readonly TypeDocument[] {
  if (e === 'commande_remboursee') return ['avoir', 'facture'];
  if (e === 'commande_annulee' || e === 'paiement_attendu') return [];
  return e === 'commande_passee' ? ['facture', 'recu'] : ['facture', 'recu', 'bon_livraison', 'retour'];
}

export const LIMITES_EMAIL = { intitule: 80, sujet: 150, contenu: 5000, delaiMax: 30 } as const;
export interface TexteEmail { intitule: string; evenement: Evenement; delaiJours: number; sujet: string; contenu: string; piece: TypeDocument | null }
export type RefusEmail = 'evenement_inconnu' | 'intitule_vide' | 'intitule_long' | 'delai_invalide' | 'sujet_vide' | 'sujet_long' | 'contenu_vide' | 'contenu_long' | 'piece_invalide' | 'variable_inconnue' | 'a_personnaliser';

const VARIABLE = /\{([^{}\n]*)\}/g;
export const variablesUtilisees = (t: string): string[] => [...new Set([...t.matchAll(VARIABLE)].map((m) => m[1]!))];
const longueur = (t: string): number => [...t].length;

export function validerEmail(b: { intitule: string; evenement: string; delaiJours: string; sujet: string; contenu: string; piece: string }):
  { ok: true; email: TexteEmail } | { ok: false; refus: RefusEmail; detail?: string } {
  const non = (refus: RefusEmail, detail?: string) => ({ ok: false as const, refus, detail });
  if (!estEvenement(b.evenement)) return non('evenement_inconnu');
  const intitule = b.intitule.replace(/\s+/g, ' ').trim();
  const sujet = b.sujet.replace(/\s+/g, ' ').trim();
  const contenu = b.contenu.replace(/\r\n?/g, '\n').trim();
  if (intitule === '') return non('intitule_vide');
  if (longueur(intitule) > LIMITES_EMAIL.intitule) return non('intitule_long');
  if (!/^\d{1,2}$/.test(b.delaiJours) || Number(b.delaiJours) > LIMITES_EMAIL.delaiMax) return non('delai_invalide');
  if (sujet === '') return non('sujet_vide');
  if (longueur(sujet) > LIMITES_EMAIL.sujet) return non('sujet_long');
  if (contenu === '') return non('contenu_vide');
  if (longueur(contenu) > LIMITES_EMAIL.contenu) return non('contenu_long');
  const piece = b.piece === '' ? null : piecesDe(b.evenement).find((p) => p === b.piece);
  if (piece === undefined) return non('piece_invalide');
  const permises = variablesDe(b.evenement) as readonly string[];
  const inconnue = variablesUtilisees(`${sujet}\n${contenu}`).find((v) => !permises.includes(v));
  if (inconnue !== undefined) return non('variable_inconnue', `{${inconnue}}`.slice(0, 40));
  if (/\[[^\]\n]+\]/.test(`${sujet}\n${contenu}`) || porteUnMarqueur(sujet) || porteUnMarqueur(contenu)) return non('a_personnaliser'); // tout crochet : le texte part seul
  return { ok: true, email: { intitule, evenement: b.evenement, delaiJours: Number(b.delaiJours), sujet, contenu, piece } };
}

// --- Commande lue et date de l'évènement ---
export interface SuiviLu { transporteur: string | null; numero: string | null; url: string | null }
export interface ExpeditionLue { annulee: boolean; creeeLe: Date | null; majLe: Date | null; livreeLe: Date | null; statut: string; suivi: SuiviLu | null }
export interface CommandeEvenement {
  numero: string;
  creeeLe: Date | null;
  annuleeLe: Date | null;
  paiement: string; // displayFinancialStatus
  expedition: string; // displayFulfillmentStatus
  total: number | null; // centimes ; null : illisible
  devise: string;
  expeditions: ExpeditionLue[];
  remboursements: { le: Date | null; total: number }[]; // dans l'ordre de Shopify (du plus ancien au plus récent) : le rang fait le n° de l'avoir
}
// `cle` : une occurrence par commande, sauf le remboursement (un e-mail par remboursement, `r1`, `r2`…).
export interface Occurrence { cle: string; le: Date; suivi: SuiviLu | null; rembourse: number | null; rang: number | null }

const plusTard = (dates: (Date | null)[]): Date | null => (dates.length === 0 || dates.some((d) => d === null) ? null : new Date(Math.max(...dates.map((d) => d!.getTime()))));

export function occurrencesDe(e: Evenement, c: CommandeEvenement): Occurrence[] {
  const une = (le: Date | null, suivi: SuiviLu | null = null): Occurrence[] => (le === null ? [] : [{ cle: 'unique', le, suivi, rembourse: null, rang: null }]);
  if (e === 'commande_annulee') return une(c.annuleeLe);
  if (e === 'commande_remboursee') {
    return c.remboursements.flatMap((r, i) => (r.le === null || r.total <= 0 ? [] : [{ cle: `r${i + 1}`, le: r.le, suivi: null, rembourse: r.total, rang: i + 1 }]));
  }
  // Une commande annulée ou remboursée en entier ne reçoit plus « merci », « expédiée » ni « livrée ».
  if (c.annuleeLe !== null || c.paiement === 'REFUNDED' || c.paiement === 'VOIDED') return [];
  if (e === 'commande_passee') return ['PAID', 'AUTHORIZED', 'PARTIALLY_REFUNDED'].includes(c.paiement) ? une(c.creeeLe) : [];
  if (e === 'paiement_attendu') return c.paiement === 'PENDING' ? une(c.creeeLe) : [];
  const actives = c.expeditions.filter((x) => !x.annulee);
  const dernier = [...actives].sort((a, b) => (b.creeeLe?.getTime() ?? 0) - (a.creeeLe?.getTime() ?? 0))[0];
  if (dernier === undefined) return [];
  if (e === 'expediee_en_partie') return c.expedition === 'PARTIALLY_FULFILLED' ? une(dernier.creeeLe, dernier.suivi) : [];
  if (c.expedition !== 'FULFILLED' && e !== 'en_livraison' && e !== 'livraison_echouee') return [];
  if (e === 'commande_expediee') return une(plusTard(actives.map((x) => x.creeeLe)), dernier.suivi);
  if (e === 'commande_livree') return une(plusTard(actives.map((x) => x.livreeLe)), dernier.suivi); // livrée : tous les colis le sont
  const etats = e === 'en_livraison' ? ['OUT_FOR_DELIVERY'] : ['ATTEMPTED_DELIVERY', 'NOT_DELIVERED', 'FAILURE'];
  const x = actives.find((y) => etats.includes(y.statut));
  return x === undefined ? [] : une(x.majLe, x.suivi);
}

export const JOURS_RATTRAPES = 7; // un e-mail dû depuis plus longtemps (service en pause) ne part plus
const JOUR = 86_400_000;
export type Echeance = 'avant_ouverture' | 'pas_encore' | 'trop_tard' | 'due';
export function echeance(le: Date, delaiJours: number, ouvertDepuis: Date, maintenant: Date): Echeance {
  if (le.getTime() < ouvertDepuis.getTime()) return 'avant_ouverture';
  const du = le.getTime() + delaiJours * JOUR;
  if (maintenant.getTime() < du) return 'pas_encore';
  return maintenant.getTime() - du > JOURS_RATTRAPES * JOUR ? 'trop_tard' : 'due';
}

// Commande à zéro euro (renvoi gratuit) : ni « merci pour votre commande », ni paiement attendu, ni facture.
export const sansMontant = (e: Evenement, piece: TypeDocument | null, total: number | null): boolean =>
  (total === null || total <= 0) && (e === 'commande_passee' || e === 'paiement_attendu' || piece === 'facture' || piece === 'recu');

// --- Rendu ---
const euros = (centimes: number, devise = 'EUR'): string => (centimes / 100).toLocaleString('fr-FR', { style: 'currency', currency: devise });
export type ValeursEmail = Partial<Record<VariableEmail, string | null>>;
const PRENOM_SUR = /^[\p{L}][\p{L}\p{M} '’-]{0,39}$/u;
const URL_SURE = /^https:\/\/[^\s<>"'{}]{4,1000}$/;
export function valeursDe(c: CommandeEvenement, o: Occurrence, prenom: string | null): ValeursEmail {
  const s = o.suivi;
  const url = s?.url ?? null;
  return {
    prenom: prenom !== null && PRENOM_SUR.test(prenom.trim()) ? prenom.trim() : null, numero: c.numero, total: c.total === null ? null : euros(c.total, c.devise),
    transporteur: s?.transporteur ?? null, numero_suivi: s?.numero ?? null, lien_suivi: url !== null && URL_SURE.test(url) ? url : null,
    montant_rembourse: o.rembourse === null ? null : euros(o.rembourse, c.devise),
  };
}
// Prénom inconnu : retiré avec l'espace qui le précède (« Bonjour {prenom}, » → « Bonjour, »). Toute autre valeur absente : `manque`, l'e-mail attend.
export function rendreEmail(t: string, v: ValeursEmail): { texte: string; manque: string[] } {
  const manque: string[] = [];
  const texte = t.replace(/[ \u00a0]?\{([^{}\n]*)\}/g, (tout, nom: string) => {
    const x = v[nom as VariableEmail] ?? null;
    if (x !== null && x !== '') return tout.replace(`{${nom}}`, () => x);
    if (nom !== 'prenom') manque.push(nom);
    return '';
  });
  return { texte, manque };
}

const echapper = (t: string): string => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const LIEN = /https:\/\/[^\s<>"]+/g;
const lienHtml = (url: string, libelle: string): string => `<a href="${echapper(url)}" style="color:#911d2e">${echapper(libelle)}</a>`;
function ligneHtml(l: string): string {
  let r = '';
  let i = 0;
  for (const m of l.matchAll(LIEN)) {
    const url = m[0].replace(/[.,;:!?)]+$/, '');
    r += echapper(l.slice(i, m.index)) + lienHtml(url, url);
    i = m.index + url.length;
  }
  return r + echapper(l.slice(i));
}
const BOUTON = 'display:inline-block;padding:12px 24px;background:#911d2e;color:#ffffff;text-decoration:none;border-radius:6px;font-weight:600';
// Mise en page Brow.X, sans image distante ni script : le même HTML pour l'aperçu et l'envoi. Une ligne qui n'est que le lien de suivi devient un bouton.
export function htmlEmail(texte: string, lienSuivi: string | null = null): string {
  const paragraphes = texte.split(/\n{2,}/).map((p) => {
    if (lienSuivi !== null && p.trim() === lienSuivi) return `<p style="margin:0 0 20px"><a href="${echapper(lienSuivi)}" style="${BOUTON}">Suivre mon colis</a></p>`;
    return `<p style="margin:0 0 16px">${p.split('\n').map(ligneHtml).join('<br>')}</p>`;
  }).join('');
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"></head><body style="margin:0;background:#fdf4f3">`
    + `<div style="max-width:560px;margin:0 auto;padding:24px 16px;font-family:Helvetica,Arial,sans-serif;font-size:16px;line-height:24px;color:#171717">`
    + `<div style="padding:0 0 16px;text-align:center;font-size:24px;line-height:32px;font-weight:700;color:#911d2e">Brow.X <span style="font-weight:400">Professionnel</span></div>`
    + `<div style="background:#ffffff;border-radius:8px;padding:24px;overflow-wrap:anywhere">${paragraphes}</div></div></body></html>`;
}

// Valeurs d'exemple de l'aperçu (fictives).
export const EXEMPLE: Required<ValeursEmail> = {
  prenom: 'Camille', numero: '#12345', total: euros(4990), transporteur: 'Colissimo', numero_suivi: '6A00000000000', lien_suivi: 'https://suivi.exemple.fr/6A00000000000', montant_rembourse: euros(1990),
};

// Texte de départ de chaque évènement, proposé dans un nouvel e-mail et modifiable. Aucune date promise.
const FIN = '\n\nUne question ? Répondez simplement à cet e-mail.\n\nBelle journée,\nL’équipe Brow.X Professionnel ✨';
export const TEXTES_DEPART: Readonly<Record<Evenement, { sujet: string; contenu: string; piece: TypeDocument | null }>> = {
  commande_passee: { sujet: 'Merci pour votre commande {numero}', contenu: `Bonjour {prenom},\n\nMerci pour votre commande {numero} ! 💗 Nous la préparons.${FIN}`, piece: null },
  paiement_attendu: { sujet: 'Votre commande {numero} attend votre paiement', contenu: `Bonjour {prenom},\n\nNous avons bien reçu votre commande {numero}. Nous la préparerons dès que votre paiement de {total} nous sera parvenu.${FIN}`, piece: null },
  expediee_en_partie: { sujet: 'Une partie de votre commande {numero} est en route', contenu: `Bonjour {prenom},\n\nUn premier colis de votre commande {numero} est parti. Le reste suivra dans un autre envoi.${FIN}`, piece: null },
  commande_expediee: { sujet: 'Votre facture Brow.X, commande {numero}', contenu: `Bonjour {prenom},\n\nMerci pour votre commande ! 💗\n\nVotre commande {numero} a été préparée. Vous trouverez votre facture en pièce jointe.${FIN}`, piece: 'facture' },
  en_livraison: { sujet: 'Votre colis arrive, commande {numero}', contenu: `Bonjour {prenom},\n\nVotre commande {numero} est en cours de livraison.\n\n{lien_suivi}${FIN}`, piece: null },
  livraison_echouee: { sujet: 'Votre colis n’a pas pu être livré, commande {numero}', contenu: `Bonjour {prenom},\n\nLe transporteur n’a pas pu livrer votre commande {numero}. Vous pouvez voir la suite sur le suivi.\n\n{lien_suivi}${FIN}`, piece: null },
  commande_livree: { sujet: 'Votre commande {numero} est arrivée', contenu: `Bonjour {prenom},\n\nVotre commande {numero} a été livrée. Nous espérons qu’elle vous plaît ! 💗\n\nSi quelque chose ne va pas, répondez à cet e-mail : nous nous en occupons.\n\nBelle journée,\nL’équipe Brow.X Professionnel ✨`, piece: null },
  commande_annulee: { sujet: 'Votre commande {numero} est annulée', contenu: `Bonjour {prenom},\n\nVotre commande {numero} a bien été annulée.${FIN}`, piece: null },
  commande_remboursee: { sujet: 'Votre remboursement, commande {numero}', contenu: `Bonjour {prenom},\n\nNous avons remboursé {montant_rembourse} pour votre commande {numero}. Vous trouverez votre avoir en pièce jointe.\n\nLe délai d’affichage sur votre compte dépend de votre banque.${FIN}`, piece: 'avoir' },
};
