// Semis de démonstration de la vue client façon CRM (CRM-AUDIT-VISUEL-1203) sur une base LOCALE : dix clientes fictives (adresses en
// @exemple.test, jamais écrites : seule leur empreinte HMAC va en base, comme au passage), dossiers à divers états, décisions, un envoi, une
// réclamation Futurlog, une campagne SAV et un brouillon de campagne marketing. Écritures par les vraies fonctions du store : enregistrerEtRattacher
// (décision, état du fil, dossier, lien, identité Shopify), creerCampagneEnBase, changerReglage (module marketing ouvert, envoi marketing laissé
// coupé), creerBrouillon ; l'envoi et le ticket sont des lignes de la base écrites par le schéma du store, comme store/vue-client-base.test.ts.
// Aucun appel réseau, aucune lecture de .env : l'URL est donnée en argument et doit viser localhost ou 127.0.0.1 ; SAV_CLE_HACHAGE doit être la
// clé du serveur local de démonstration (sinon les empreintes ne se rejoignent pas).
// Usage : SAV_CLE_HACHAGE=<clé fictive de 32 caractères ou plus> node scripts/semer-crm-demo.ts postgres://utilisateur@localhost:5432/base_locale
// Le semis vide d'abord les tables qu'il remplit (base jetable seulement). Code de sortie : 0 semé, 2 usage ou URL refusée.
import { eq } from 'drizzle-orm';
import type { Base, Db, DecisionEntree } from '../store/db.ts';
import { hacherDemandeur, ouvrir } from '../store/db.ts';
import { enregistrerEtRattacher } from '../store/dossiers.ts';
import { creerCampagneEnBase, CRITERES_VIDES } from '../store/campagnes.ts';
import { changerReglage } from '../store/reglages.ts';
import { creerBrouillon } from '../store/marketing.ts';
import * as s from '../store/schema.ts';
import type { CodeAction, CodeMessage, EtatFil, Intention, Route, Sortie, SortieClassifieur } from '../core/route/types.ts';
import { urlLocale } from './semer-logistique-demo.ts';

export { urlLocale };

const JOUR = 86_400_000;
const AUTEUR = 'semis-demo@exemple.test';
const VERSION = 'v-demo-crm';

// Une demande semée : la cliente (adresse fictive, hachée à l'écriture), le fil, le message, la route et le jour de son message.
export interface DemandeDemo {
  cliente: string; // adresse fictive en @exemple.test, jamais écrite en base
  fil: string;
  message: string;
  il: number; // jours avant maintenant
  route: Route;
  code: CodeMessage | null;
  intention: Intention;
  commande: string | null;
  motif: string;
  urgente?: boolean;
  actions?: CodeAction[];
  etat?: EtatFil;
  clientShopifyId?: string; // identité retrouvée par l'adresse (relie deux adresses d'une même cliente)
  envoye?: boolean; // réponse type partie (ligne envois « envoye »)
  ticketF1?: string; // réclamation Futurlog ouverte (n° fictif)
}

const c = (n: number): string => `cliente${String(n).padStart(2, '0')}@exemple.test`;

// Dix clientes. Cliente 1 : trois demandes sur deux commandes (la première close par inactivité, une suite tardive, une autre commande).
// Cliente 2 : deux adresses reliées par le même client Shopify fictif.
export const DEMANDES_DEMO: readonly DemandeDemo[] = [
  { cliente: c(1), fil: 'demo-f01a', message: 'demo-m01a', il: 45, route: 'flux_1_A2', code: 'T1', intention: 'suivi_colis', commande: '#90101', motif: 'colis_en_chemin' },
  { cliente: c(1), fil: 'demo-f01b', message: 'demo-m01b', il: 2, route: 'exception', code: null, intention: 'livre_non_recu', commande: '#90101', motif: 'livre_non_recu_a_verifier', urgente: false },
  { cliente: c(1), fil: 'demo-f01c', message: 'demo-m01c', il: 0, route: 'exception', code: null, intention: 'produit_defectueux', commande: '#90102', motif: 'produit_defectueux_photos' },
  { cliente: c(2), fil: 'demo-f02a', message: 'demo-m02a', il: 6, route: 'flux_1_A2', code: 'T1', intention: 'suivi_colis', commande: '#90201', motif: 'colis_en_chemin', clientShopifyId: '9100000002', envoye: true },
  { cliente: 'cliente02.pro@exemple.test', fil: 'demo-f02b', message: 'demo-m02b', il: 1, route: 'exception', code: null, intention: 'retractation', commande: '#90202', motif: 'retractation_hors_delai', clientShopifyId: '9100000002' },
  { cliente: c(3), fil: 'demo-f03', message: 'demo-m03', il: 0, route: 'exception', code: null, intention: 'annulation', commande: '#90301', motif: 'annulation_expediee', urgente: true },
  { cliente: c(4), fil: 'demo-f04', message: 'demo-m04', il: 3, route: 'flux_1_C', code: 'T2', intention: 'suivi_colis', commande: '#90401', motif: 'colis_immobile', actions: ['F1'], ticketF1: '700401' },
  { cliente: c(5), fil: 'demo-f05', message: 'demo-m05', il: 10, route: 'exception', code: null, intention: 'erreur_preparation', commande: '#90501', motif: 'erreur_preparation_photos' },
  { cliente: c(6), fil: 'demo-f06', message: 'demo-m06', il: 1, route: 'modele_brow_x', code: 'T15', intention: 'hors_perimetre', commande: null, motif: 'question_produit_attente' },
  { cliente: c(7), fil: 'demo-f07', message: 'demo-m07', il: 20, route: 'flux_1_A2', code: 'T1', intention: 'suivi_colis', commande: '#90701', motif: 'colis_en_chemin', etat: 'CLOS', envoye: true },
  { cliente: c(8), fil: 'demo-f08', message: 'demo-m08', il: 4, route: 'modele_brow_x', code: 'T12', intention: 'suivi_colis', commande: '#90801', motif: 'colis_au_point_relais', envoye: true },
  { cliente: c(9), fil: 'demo-f09', message: 'demo-m09', il: 5, route: 'flux_3', code: 'T4', intention: 'erreur_preparation', commande: '#90901', motif: 'erreur_preparation_flux_3' },
  { cliente: c(10), fil: 'demo-f10', message: 'demo-m10', il: 0, route: 'exception', code: null, intention: 'point_relais', commande: '#91001', motif: 'point_relais_a_changer' },
];

const classifieur = (intention: Intention, numero: string | null): SortieClassifieur => ({
  intention, sousType: null, numero, langue: 'fr', mixed: false, precisionRequise: null, instructionDetectee: false, signaux: [], articlesCites: [], passages: [],
});

export function sortieDe(d: DemandeDemo): Sortie {
  return {
    route: d.route, routeAujourdhui: d.route, modele: d.code, codeMessage: d.code, actions: d.actions ?? [], urgente: d.urgente ?? false, motif: d.motif, regle: 'demo',
    prenom: null, variante: null, envoiAuPlusTot: null,
    diagnostic: { etape: 'demo', sansClassifieur: false, numerosStricts: d.commande === null ? [] : [d.commande], numeroRetenu: d.commande, numeroFaible: false, familles: [], signaux: [], identiteConfirmee: null },
  };
}

// Tables remplies par ce semis (et celles qui en dépendent) : vidées avant, la base est jetable.
const TABLES = 'campagnes_cibles, campagnes, marketing_campagnes, envois, tickets, decisions, dossiers_fils, dossiers, fils, passages, journal_reglages, parametres';

export interface Bilan { dossiers: number; decisions: number; envois: number; tickets: number; campagneSav: number; brouillonMarketing: number }

export async function semer(base: Base, maintenant: Date): Promise<Bilan> {
  await base.sql.unsafe(`set client_min_messages = warning; truncate ${TABLES} restart identity cascade`);
  const db: Db = base.db;
  const [p] = await db.insert(s.passages).values({ statut: 'reussi', mode: 'ombre', debut: maintenant, fin: maintenant, comptes: {} }).returning({ id: s.passages.id });
  const passageId = p!.id;
  let envoisN = 0;
  let ticketsN = 0;
  // Plus ancien d'abord : le rattachement voit les dossiers dans l'ordre où le passage les aurait vus.
  for (const d of [...DEMANDES_DEMO].sort((a, b) => b.il - a.il)) {
    const quand = new Date(maintenant.getTime() - d.il * JOUR);
    const hache = hacherDemandeur(d.cliente);
    const entree: DecisionEntree = {
      passageId, filId: d.fil, messageGmail: d.message, versionRouteur: VERSION, sortie: sortieDe(d), A: classifieur(d.intention, d.commande), B: classifieur(d.intention, d.commande),
      tokens: null, demandeurHache: hache, numerosExtraits: d.commande === null ? [] : [d.commande],
    };
    const decisionId = await enregistrerEtRattacher(db, entree, d.etat ?? 'AUTO', {
      maintenant: quand, eluFilId: null,
      ...(d.clientShopifyId === undefined ? {} : { clientConnu: true, identite: { clientShopifyId: d.clientShopifyId, commandesRetrouvees: d.commande === null ? [] : [d.commande], retrouvePar: 'adresse' as const } }),
    });
    await db.update(s.decisions).set({ decideLe: quand }).where(eq(s.decisions.id, decisionId)); // la décision date du message, comme au passage
    const [lien] = await db.select({ dossierId: s.decisions.dossierId }).from(s.decisions).where(eq(s.decisions.id, decisionId));
    const dossierId = lien!.dossierId!;
    if (d.envoye === true && d.code !== null) {
      await db.insert(s.envois).values({
        passageId, decisionId, filId: d.fil, messageGmail: d.message, codeMessage: d.code, modele: d.code, messageId: `<${d.message}@demo.exemple.test>`, statut: 'envoye',
        commande: d.commande, demandeurHache: hache, dossierId, creeLe: quand, envoyeLe: new Date(quand.getTime() + 3_600_000),
      });
      envoisN++;
    }
    if (d.ticketF1 !== undefined && d.commande !== null) {
      await db.insert(s.tickets).values({ passageId, decisionId, commande: d.commande, codeAction: 'F1', ticketFuturlog: d.ticketF1, statut: 'cree', dossierId, creeLe: quand });
      ticketsN++;
    }
  }
  const nDossiers = (await db.select({ id: s.dossiers.id }).from(s.dossiers)).length;
  const nDecisions = (await db.select({ id: s.decisions.id }).from(s.decisions)).length;
  // Campagne SAV : relance du flux sur deux dossiers à l'exception (aucun envoi : la campagne et ses cibles seulement ; un « message » porterait
  // l'empreinte d'un texte de l'équipe).
  const cibles = await db.select({ dossierId: s.decisions.dossierId, filId: s.decisions.filId }).from(s.decisions).where(eq(s.decisions.route, 'exception'));
  const camp = await creerCampagneEnBase(db, {
    type: 'relance', auteur: AUTEUR, criteres: { ...CRITERES_VIDES, exception: 'oui' }, empreinte: null,
    cibles: cibles.slice(0, 2).map((x) => ({ dossierId: x.dossierId!, filId: x.filId })),
  });
  // Module marketing ouvert pour voir ses écrans ; l'envoi marketing (marketing_envoi) reste à sa valeur par défaut, coupé.
  await changerReglage(db, { auteur: AUTEUR, role: 'admin', cle: 'marketing_actif', valeur: 'oui', confirme: true, verifie: false });
  const brouillon = await creerBrouillon(db, {
    role: 'admin', auteur: AUTEUR, liste: 'reachat', intitule: 'Démo : relance réachat', sujet: 'Votre routine sourcils vous attend', contenu: 'Bonjour {prenom},\n\nTexte de démonstration, jamais envoyé.\n',
  });
  return { dossiers: nDossiers, decisions: nDecisions, envois: envoisN, tickets: ticketsN, campagneSav: camp.id, brouillonMarketing: brouillon.ok ? brouillon.id : 0 };
}

if (import.meta.main) {
  const url = urlLocale(process.argv[2]);
  if (url === null) {
    console.error('usage : SAV_CLE_HACHAGE=<clé fictive> node scripts/semer-crm-demo.ts postgres://utilisateur@localhost:5432/base_locale (localhost ou 127.0.0.1 seulement)');
    process.exit(2);
  }
  const base = ouvrir(url);
  try {
    const b = await semer(base, new Date());
    console.log(`semé : ${b.dossiers} dossiers, ${b.decisions} décisions, ${b.envois} envois, ${b.tickets} ticket, campagne SAV n° ${b.campagneSav}, brouillon marketing n° ${b.brouillonMarketing} ; ouvrir /clients?vue=sav, /dossiers, /campagnes`);
  } finally {
    await base.fermer();
  }
}
