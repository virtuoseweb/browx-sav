// Documents d'une commande, mêmes modèles que Simple Invoice (FACTURES-1219, Brow.X, 2026-12-19 : « reprend les mêmes template ») :
// facture, avoir (note de crédit), bon de livraison, reçu, formulaire de retour. Fonctions PURES : la commande lue (connectors/shopify-facture.ts)
// devient un document à dessiner (core/facture-pdf.ts). Aucune base, aucun appel. Montants en centimes.
//
// Numérotation (Brow.X : « les factures reprennent les numéros de commande Shopify ») : la facture porte le n° de la commande (#19749), comme
// Simple Invoice ; en mode simple, une facture corrigée garde ce numéro (comme Simple Invoice) ; en mode pro, c'est une FACTURE RECTIFICATIVE « #19749-R1 » qui fait référence à la facture
// d'origine (« annule et remplace ») ; un avoir porte « AV-19749-<n> », un par remboursement Shopify (dans l'ordre), ou un avoir total sans remboursement.
import { EMETTEUR } from './facture-emetteur.ts';

export interface AdresseDocument {
  nom: string | null;
  societe: string | null;
  lignes: string[]; // rue, complément, code postal et ville, pays
  telephone: string | null;
  email: string | null;
  pays: string | null; // code ISO (FR, BE…)
}

export interface LigneDocument {
  id: string | null;
  titre: string;
  variante: string | null;
  sku: string | null;
  quantite: number;
  prixUnitaire: number; // avant remise, TTC si taxesIncluses
  totalAvantRemise: number;
  total: number; // après remises
  taux: number | null; // % de TVA
  taxes: number;
}

export interface RemboursementDocument {
  le: string | null;
  total: number;
  lignes: { titre: string; variante: string | null; sku: string | null; quantite: number; total: number; taxes: number; taux: number | null }[];
}

export interface CommandeDocument {
  numero: string; // « #19749 »
  le: string; // ISO
  devise: string;
  taxesIncluses: boolean;
  exoneree: boolean;
  paiement: string[];
  codesRemise: string[];
  client: { nom: string | null; email: string | null; telephone: string | null };
  facturation: AdresseDocument | null;
  expedition: AdresseDocument | null;
  tvaCliente: string | null; // attribut vat_number de la commande (Simple Invoice, geste « n° de TVA »)
  lignes: LigneDocument[];
  titresLivraison: string[];
  sousTotal: number;
  remise: number;
  livraison: number;
  taxes: number;
  total: number;
  du: number;
  rembourse: number;
  remboursements: RemboursementDocument[];
}

// FACTURES-1219 (Brow.X : « un mode simple comme eux et un mode pro ») : simple = correction libre, même numéro, comme Simple Invoice ;
// pro = la correction donne une facture rectificative « -R1 » qui annule et remplace l'originale.
export type ModeFactures = 'simple' | 'pro';

export type TypeDocument = 'facture' | 'avoir' | 'bon_livraison' | 'recu' | 'retour';
export const TYPES_DOCUMENT: readonly TypeDocument[] = ['facture', 'avoir', 'bon_livraison', 'recu', 'retour'];

// Correction demandée par la cliente (ou l'équipe) : remplace les informations de facturation. Vide : facture d'origine.
export interface CorrectionFacture {
  nom?: string | null;
  societe?: string | null;
  adresse?: string | null; // plusieurs lignes
  tva?: string | null;
  remarque?: string | null; // texte libre imprimé sous les totaux (ne rend pas la facture rectificative)
}

export interface Bloc { titre: string; lignes: string[]; fort?: string | null }
export interface Colonne { titre: string; largeur: number; droite?: boolean }
export interface Cellule { texte: string; sous?: string | null; barre?: string | null }
export interface Document {
  type: TypeDocument;
  titre: string; // FACTURE, NOTE DE CRÉDIT…
  numero: string; // n° affiché du document
  nomFichier: string;
  infos: { titre: string; valeur: string }[]; // colonne de gauche sous le titre
  blocs: Bloc[]; // Expédition, Détails de la facturation, Client
  colonnes: Colonne[];
  lignes: Cellule[][];
  totaux: { titre: string; sous?: string | null; valeur: string; fort?: boolean }[];
  mentions: string[]; // références légales, rectificative, exonération
  encart: { titre: string; lignes: string[] } | null; // codes de raison du formulaire de retour
  termes: string;
}

export const TERMES = 'Merci pour votre précieuse entreprise. Nous apprécions grandement votre confiance et apprécions sincèrement votre fidélité à notre entreprise.';

// « € 19.47 », comme Simple Invoice ; négatif : « - € 44.34 ».
export function euros(centimes: number, devise = 'EUR'): string {
  const signe = centimes < 0 ? '- ' : '';
  const a = Math.abs(centimes);
  const symbole = devise === 'EUR' ? '€' : devise;
  return `${signe}${symbole} ${Math.floor(a / 100)}.${String(a % 100).padStart(2, '0')}`;
}

// « 19/12/2026 21:25:00 », heure de Paris, comme Simple Invoice.
export function dateHeure(iso: string, avecHeure = true): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const p = Object.fromEntries(new Intl.DateTimeFormat('fr-FR', {
    timeZone: 'Europe/Paris', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
  }).formatToParts(d).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year}${avecHeure ? ` ${p.hour}:${p.minute}:${p.second}` : ''}`;
}

const PASSERELLES: Record<string, string> = {
  shopify_payments: 'Carte bancaire', 'shopify payments': 'Carte bancaire', paypal: 'PayPal', manual: 'Manuel', bogus: 'Test',
  gift_card: 'Carte cadeau', 'cash on delivery (cod)': 'Paiement à la livraison', 'bank deposit': 'Virement bancaire', alma: 'Alma', klarna: 'Klarna',
};
export const modePaiement = (c: CommandeDocument): string =>
  c.paiement.length === 0 ? '—' : [...new Set(c.paiement.map((p) => PASSERELLES[p.toLowerCase()] ?? p))].join(', ');

const pourcent = (t: number | null): string => (t === null ? '' : `${Number.isInteger(t) ? t : t.toFixed(1)}%`);
const net = (t: string | null | undefined): string | null => (t == null || t.trim() === '' ? null : t.trim());
const sansDiese = (numero: string): string => numero.replace(/^#/, '');

function bloc(titre: string, a: AdresseDocument | null, email: string | null): Bloc {
  if (a === null) return { titre, lignes: email === null ? [] : [email] };
  return { titre, fort: a.nom, lignes: [...(a.societe ? [a.societe] : []), ...(email ? [email] : []), ...a.lignes, ...(a.telephone ? [a.telephone] : [])] };
}

// Bloc « Détails de la facturation », correction comprise.
function blocFacturation(c: CommandeDocument, corr: CorrectionFacture | null): Bloc {
  const b = bloc('DÉTAILS DE LA FACTURATION', c.facturation, c.facturation?.email ?? c.client.email);
  const tva = net(corr?.tva) ?? c.tvaCliente;
  if (corr === null) return tva === null ? b : { ...b, lignes: [...b.lignes, `N° TVA : ${tva}`] };
  const adresse = net(corr.adresse)?.split(/\r?\n/).map((l) => l.trim()).filter((l) => l !== '') ?? null;
  const societe = net(corr.societe) ?? c.facturation?.societe ?? null;
  const email = c.facturation?.email ?? c.client.email;
  const lignes = [
    ...(societe ? [societe] : []),
    ...(email ? [email] : []),
    ...(adresse ?? c.facturation?.lignes ?? []),
    ...(tva ? [`N° TVA : ${tva}`] : []),
  ];
  return { titre: b.titre, fort: net(corr.nom) ?? c.facturation?.nom ?? c.client.nom, lignes };
}

const estCorrection = (corr: CorrectionFacture | null | undefined): corr is CorrectionFacture =>
  corr != null && [corr.nom, corr.societe, corr.adresse, corr.tva].some((v) => net(v) !== null);

function enTeteCommun(c: CommandeDocument): { infos: Document['infos']; blocs: Bloc[] } {
  return {
    infos: [
      { titre: 'COMMANDE NO', valeur: c.numero },
      { titre: 'DATE DE COMMANDE', valeur: dateHeure(c.le) },
      { titre: 'MODE DE PAIEMENT', valeur: modePaiement(c) },
    ],
    blocs: [
      bloc('EXPÉDITION', c.expedition, c.expedition?.email ?? c.client.email),
      blocFacturation(c, null),
      bloc('CLIENT', c.expedition ?? c.facturation, c.client.email),
    ],
  };
}

const COLONNES_PRIX: Colonne[] = [
  { titre: 'PRODUIT', largeur: 0.38 }, { titre: 'SKU', largeur: 0.17 }, { titre: 'QUANTITÉ', largeur: 0.1, droite: true },
  { titre: 'TVA', largeur: 0.08, droite: true }, { titre: 'PRIX UNITAIRE', largeur: 0.14, droite: true }, { titre: 'TOTAL TTC', largeur: 0.13, droite: true },
];

function lignesPrix(c: CommandeDocument): Cellule[][] {
  return c.lignes.map((l) => {
    const unitaire = l.quantite > 0 ? Math.round(l.total / l.quantite) : l.total;
    const remisee = unitaire !== l.prixUnitaire;
    return [
      { texte: l.titre, sous: l.variante ? `› ${l.variante}` : null },
      { texte: l.sku ?? '' },
      { texte: String(l.quantite) },
      { texte: pourcent(l.taux) },
      { texte: euros(unitaire, c.devise), barre: remisee ? euros(l.prixUnitaire, c.devise) : null },
      { texte: euros(l.total, c.devise) },
    ];
  });
}

function totauxCommande(c: CommandeDocument): Document['totaux'] {
  const d = c.devise;
  return [
    { titre: 'SOUS TOTAL :', valeur: euros(c.sousTotal, d) },
    ...(c.remise > 0 ? [{ titre: 'REMISE :', sous: c.codesRemise.length > 0 ? `( ${c.codesRemise.join(', ')} )` : null, valeur: euros(-c.remise, d) }] : []),
    { titre: 'LIVRAISON :', valeur: euros(c.livraison, d) },
    { titre: 'TVA :', valeur: euros(c.taxes, d) },
    { titre: 'TOTAL TTC :', valeur: euros(c.total, d), fort: true },
    { titre: 'PAYÉ :', valeur: euros(c.total - c.du, d) },
    { titre: 'MONTANT DÛ :', valeur: euros(c.du, d) },
  ];
}

// Mentions de la facture : vendeur (obligatoires), exonération, client professionnel.
function mentionsFacture(c: CommandeDocument, pro: boolean): string[] {
  const m: string[] = [];
  if (c.exoneree || (c.taxes === 0 && (c.tvaCliente !== null || pro) && c.total > 0)) {
    m.push('Exonération de TVA, article 262 ter, I du CGI (livraison intracommunautaire, autoliquidation par le client).');
  }
  if (pro) m.push('Pénalités de retard : trois fois le taux d\'intérêt légal. Indemnité forfaitaire pour frais de recouvrement : 40 €. Pas d\'escompte pour paiement anticipé.');
  return m;
}

export interface OptionsDocument {
  correction?: CorrectionFacture | null;
  mode?: ModeFactures; // défaut : simple
  rang?: number; // rectificative : 1, 2… (défaut 1) ; avoir : n° du remboursement (1 = le premier)
  maintenant?: Date;
}

export function construireDocument(c: CommandeDocument, type: TypeDocument, o: OptionsDocument = {}): Document {
  const commun = enTeteCommun(c);
  const base = sansDiese(c.numero);
  const maintenant = o.maintenant ?? new Date();
  if (type === 'facture' || type === 'recu') {
    const corr = estCorrection(o.correction) ? o.correction : null;
    const rectificative = type === 'facture' && corr !== null && o.mode === 'pro';
    const numero = rectificative ? `${c.numero}-R${o.rang ?? 1}` : c.numero;
    const blocs = [commun.blocs[0]!, blocFacturation(c, corr), commun.blocs[2]!];
    const pro = blocs[1]!.lignes.some((l) => l.startsWith('N° TVA')) || net(corr?.societe) !== null || (c.facturation?.societe ?? null) !== null;
    const mentions = type === 'facture' ? mentionsFacture(c, pro) : [];
    const remarque = net(o.correction?.remarque);
    if (remarque !== null) mentions.unshift(`Remarque : ${remarque}`);
    if (rectificative) mentions.unshift(`Facture rectificative : annule et remplace la facture n° ${base} du ${dateHeure(c.le, false)}. Montants inchangés.`);
    return {
      type,
      titre: type === 'recu' ? 'REÇU' : rectificative ? 'FACTURE RECTIFICATIVE' : 'FACTURE',
      numero,
      nomFichier: `${type === 'recu' ? 'Recu' : 'Facture'}-${sansDiese(numero)}.pdf`,
      infos: [
        { titre: rectificative ? 'FACTURE NO' : 'COMMANDE NO', valeur: numero },
        ...(rectificative ? [{ titre: 'DATE DE FACTURE', valeur: dateHeure(maintenant.toISOString(), false) }] : []),
        ...commun.infos.slice(1),
      ],
      blocs,
      colonnes: COLONNES_PRIX,
      lignes: lignesPrix(c),
      totaux: totauxCommande(c),
      mentions,
      encart: null,
      termes: TERMES,
    };
  }
  if (type === 'avoir') {
    const d = c.devise;
    const rang = o.rang ?? (c.remboursements.length > 0 ? c.remboursements.length : 1);
    const r = c.remboursements[rang - 1] ?? null;
    const numero = `AV-${base}-${rang}`;
    let lignes: Cellule[][];
    let totaux: Document['totaux'];
    if (r === null) {
      // Aucun remboursement : avoir TOTAL, qui annule la facture (avant une facture corrigée, ou une annulation).
      lignes = lignesPrix(c);
      totaux = [
        { titre: 'SOUS TOTAL :', valeur: euros(c.sousTotal, d) },
        ...(c.remise > 0 ? [{ titre: 'REMISE :', sous: c.codesRemise.length > 0 ? `( ${c.codesRemise.join(', ')} )` : null, valeur: euros(-c.remise, d) }] : []),
        { titre: 'LIVRAISON :', valeur: euros(c.livraison, d) },
        { titre: 'TVA :', valeur: euros(c.taxes, d) },
        { titre: 'TOTAL AVOIR TTC :', valeur: euros(c.total, d), fort: true },
      ];
    } else {
      lignes = r.lignes.map((l) => [
        { texte: l.titre, sous: l.variante ? `› ${l.variante}` : null }, { texte: l.sku ?? '' }, { texte: String(l.quantite) }, { texte: pourcent(l.taux) },
        { texte: euros(l.quantite > 0 ? Math.round((l.total + (c.taxesIncluses ? 0 : l.taxes)) / l.quantite) : 0, d) },
        { texte: euros(l.total + (c.taxesIncluses ? 0 : l.taxes), d) },
      ]);
      const produits = r.lignes.reduce((s, l) => s + l.total + (c.taxesIncluses ? 0 : l.taxes), 0);
      const autre = r.total - produits;
      if (autre !== 0) lignes.push([{ texte: r.lignes.length === 0 ? 'Remboursement' : 'Livraison et ajustements' }, { texte: '' }, { texte: '' }, { texte: '' }, { texte: '' }, { texte: euros(autre, d) }]);
      totaux = [
        { titre: 'TVA :', valeur: euros(r.lignes.reduce((s, l) => s + l.taxes, 0), d) },
        { titre: 'TOTAL AVOIR TTC :', valeur: euros(r.total, d), fort: true },
        { titre: 'REMBOURSÉ :', valeur: euros(r.total, d) },
      ];
    }
    return {
      type, titre: 'NOTE DE CRÉDIT', numero, nomFichier: `Avoir-${numero.replace(/^AV-/, '')}.pdf`,
      infos: [
        { titre: 'AVOIR NO', valeur: numero },
        { titre: 'DATE DE L\'AVOIR', valeur: dateHeure(r?.le ?? maintenant.toISOString(), false) },
        { titre: 'COMMANDE NO', valeur: c.numero },
        { titre: 'MODE DE PAIEMENT', valeur: modePaiement(c) },
      ],
      blocs: commun.blocs,
      colonnes: COLONNES_PRIX,
      lignes,
      totaux,
      mentions: [r === null
        ? `Avoir total sur la facture n° ${base} du ${dateHeure(c.le, false)} : il l'annule.`
        : `Avoir sur la facture n° ${base} du ${dateHeure(c.le, false)}, pour le remboursement du ${dateHeure(r.le ?? maintenant.toISOString(), false)}.`],
      encart: null,
      termes: TERMES,
    };
  }
  const articles = c.lignes.reduce((s, l) => s + l.quantite, 0);
  if (type === 'bon_livraison') {
    return {
      type, titre: 'BON DE LIVRAISON', numero: c.numero, nomFichier: `Bon-de-livraison-${base}.pdf`, infos: commun.infos, blocs: commun.blocs,
      colonnes: [{ titre: 'PRODUIT', largeur: 0.55 }, { titre: 'SKU', largeur: 0.3 }, { titre: 'QUANTITÉ', largeur: 0.15, droite: true }],
      lignes: c.lignes.map((l) => [{ texte: l.titre, sous: l.variante ? `› ${l.variante}` : null }, { texte: l.sku ?? '' }, { texte: String(l.quantite) }]),
      totaux: [{ titre: 'NOMBRE TOTAL D\'ARTICLES :', valeur: String(articles) }],
      mentions: c.titresLivraison.length > 0 ? [`Mode de livraison : ${c.titresLivraison.join(', ')}`] : [],
      encart: null, termes: TERMES,
    };
  }
  return {
    type, titre: 'FORMULAIRE DE RETOUR', numero: c.numero, nomFichier: `Formulaire-de-retour-${base}.pdf`, infos: commun.infos, blocs: commun.blocs,
    colonnes: [
      { titre: 'PRODUIT', largeur: 0.36 }, { titre: 'SKU', largeur: 0.18 }, { titre: 'QUANTITÉ', largeur: 0.11, droite: true },
      { titre: 'ÉTIQUETTE DE RETOUR', largeur: 0.17 }, { titre: 'COMMENTAIRE', largeur: 0.18 },
    ],
    lignes: c.lignes.map((l) => [{ texte: l.titre, sous: l.variante ? `› ${l.variante}` : null }, { texte: l.sku ?? '' }, { texte: String(l.quantite) }, { texte: '' }, { texte: '' }]),
    totaux: [{ titre: 'NOMBRE TOTAL D\'ARTICLES :', valeur: String(articles) }],
    mentions: [],
    encart: { titre: 'CODES DE RAISON', lignes: ['A = Échange requis', 'B = Non requis', 'C = Endommagé / défectueux', 'D = Pas commandé'] },
    termes: TERMES,
  };
}

export const piedDePage = (): string =>
  `${EMETTEUR.raisonSociale} · ${EMETTEUR.forme} au capital de ${EMETTEUR.capital} · ${EMETTEUR.adresse.join(', ')} · SIREN ${EMETTEUR.siren} · RCS ${EMETTEUR.rcs} · TVA ${EMETTEUR.tva}`;
