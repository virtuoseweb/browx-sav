// Réponses prêtes (migration 0092, core/reponse-prete.ts) : demandes à préparer, conversation gardée, écriture par le passage, lecture par la page
// d'une demande, purge. Le gabarit garde ses variables ({prenom}, {numero_commande}…) : ni prénom ni n° en base.
import { and, eq, isNotNull, sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { reponsesPretes } from './schema-fils.ts';
import { listerReponses } from './reponses-equipe.ts';
import { CLE_REPONSES_EXEMPLES } from './reglages.ts';
import type { PassageAVerifier } from './schema-fils.ts';
import { decisions, enquetesExamens, modelesVersions, parametres } from './schema.ts';
import { depotEnqueteReel } from './enquetes.ts';
import { lireFilsGardes } from './fils-gardes.ts';
import { nosReponsesEnFrancais } from './traductions.ts'; // LANGUE-CLIENTE-1230
import { ticketsDuDossier } from './messages-portail.ts';
import { stripQuoted } from '../core/anonymize.ts';
import { estFormulaire, parserFormulaire } from '../eval/extract.ts';
import { MODELES_CATALOGUE } from '../core/catalogue-modeles.ts';
import { DOSSIER_MODELES, lireMd } from '../core/modeles.ts';
import { construireFaits } from '../core/enquete.ts';
import type { ReponseEquipeLue } from '../core/exemples-equipe.ts';
import type { DemandeAPreparer, EchangeFuturlog, EtatCommande, GesteConseille, MessageConversation, PratiqueEquipe, ReponseTypeLue } from '../core/reponse-prete.ts';
import { GESTES_CONSEILLES, VERSION_REPONSE_PRETE, etatCommandeDuContexte } from '../core/reponse-prete.ts';

export const JOURS_DEMANDES = 10; // dernier message de la cliente lu depuis au plus ce nombre de jours

// Demandes qui attendent l'équipe : dossier ouvert, dernière décision en exception ou fil repris par l'équipe, dernier message de la cliente,
// aucune réponse (manuelle ou du service) depuis. Les plus récentes d'abord.
export async function demandesAPreparer(db: Db, limite: number, maintenant: Date = new Date()): Promise<DemandeAPreparer[]> {
  const depuis = new Date(maintenant.getTime() - JOURS_DEMANDES * 86_400_000).toISOString();
  const lignes = await db.execute(sql`
    select d.id as dossier_id, x.fil_id, e.empreinte as enquete_empreinte, e.faits, e.etat, e.prochaine_action, e.modele_conseille, r.empreinte as derniere,
      d.commande, x.id as decision_id, x.motif, x.intention_a, ex.shopify_codes, to_jsonb(ex) ->> 'commande_par_email' as commande_par_email
    from dossiers d
    join lateral (select id, fil_id, route, motif, (case when motif = 'piece_jointe_inattendue' then null else intention_a end) as intention_a from decisions where decisions.dossier_id = d.id order by decide_le desc, id desc limit 1) x on true
    join fils f on f.id = x.fil_id
    left join lateral (select * from enquetes where enquetes.dossier_id = d.id order by version desc, id desc limit 1) e on true
    left join enquetes_examens ex on ex.dossier_id = d.id
    left join reponses_pretes r on r.dossier_id = d.id
    where d.clos_le is null and (x.route = 'exception' or f.etat = 'HUMAIN')
      and f.dernier_auteur = 'cliente' and f.dernier_message_le >= ${depuis}::timestamptz
      and not exists (select 1 from envois_manuels m where (m.fil_id = x.fil_id or m.dossier_id = d.id) and m.statut <> 'annule' and m.cree_le >= f.dernier_message_le)
      and not exists (select 1 from envois v where v.fil_id = x.fil_id and v.statut <> 'annule' and v.cree_le >= f.dernier_message_le)
    order by f.dernier_message_le desc
    limit ${limite}`);
  // ETAT-COMMANDE-1219 : faits du dossier recalculés ici, sans appel externe : la commande du dossier (ou celle retrouvée par l'adresse e-mail), ses faits
  // Shopify gardés par l'enquête, son état Futurlog gardé par le passage, les tickets et e-mails Futurlog du dossier.
  const lecture = depotEnqueteReel(db);
  const demandes: DemandeAPreparer[] = [];
  for (const l of lignes as unknown as Record<string, unknown>[]) {
    const dossierId = Number(l.dossier_id);
    const parEmail = (l.commande_par_email as string | null) ?? null;
    const duDossier = (l.commande as string | null) ?? null;
    const commande = duDossier ?? parEmail;
    const codes = Array.isArray(l.shopify_codes) ? (l.shopify_codes as string[]) : null;
    const lues = await lecture.donnees({
      dossierId, commande, decisionId: Number(l.decision_id), filId: String(l.fil_id), motif: String(l.motif), intention: (l.intention_a as string | null) ?? null,
      dernierFaitLe: null, shopify: null, tentative: null,
    });
    const faits = construireFaits({
      ...lues, decision: { motif: String(l.motif), intention: (l.intention_a as string | null) ?? null },
      shopify: commande === null ? null : codes === null ? 'indisponible' : { codes }, maintenant: maintenant.getTime(),
      ...(duDossier === null && parEmail !== null ? { parEmail: 'seule' as const } : {}),
    }).map((f) => f.id);
    demandes.push({
      dossierId, filId: String(l.fil_id), faits,
      enquete: l.enquete_empreinte == null ? null : {
        empreinte: String(l.enquete_empreinte), faits: (l.faits as string[] | null) ?? [], etat: String(l.etat), prochaineAction: String(l.prochaine_action),
        modeleConseille: String(l.modele_conseille),
      },
      derniere: (l.derniere as string | null) ?? null,
    });
  }
  return demandes;
}

// Conversation gardée par le passage (fils_gardes) : messages hors brouillons, du plus ancien au plus récent, historique cité retiré.
// `boite` : adresse du SAV (ses messages sont ceux de l'équipe). `noms` : nom de l'expéditrice, pour le filtre seulement, jamais gardé.
export async function conversationGardee(db: Db, filId: string, boite: string): Promise<{ messages: MessageConversation[]; dernierId: string; noms: string[] } | null> {
  const g = (await lireFilsGardes(db, [filId])).get(filId);
  if (g === undefined) return null;
  const nous = boite.trim().toLowerCase();
  const lus = (await nosReponsesEnFrancais(db, g.fil)).messages.filter((m) => !m.labelIds.includes('DRAFT')).sort((a, b) => a.date - b.date);
  if (lus.length === 0) return null;
  const messages = lus.map((m): MessageConversation => ({
    auteur: m.de.adresse.trim().toLowerCase() === nous ? 'equipe' : 'cliente', date: m.date, objet: m.objet, texte: stripQuoted(m.texte),
    pieces: m.pieces?.length ?? (m.piecesJointes ? 1 : 0),
  }));
  // Formulaire de la boutique : son expéditeur affiché est « Brow.X Professionnel » ou « Formulaire de contact », pas la cliente. Le filtre refusait donc
  // tout brouillon portant « professionnel » ou « contact » (862), et ne connaissait pas le nom écrit dans le formulaire, lu ici à la place.
  const noms = [...new Set(lus.filter((m) => m.de.adresse.trim().toLowerCase() !== nous)
    .flatMap((m) => [estFormulaire(m) ? parserFormulaire(m.texte)?.nom ?? '' : m.de.nom, m.repondreA?.nom ?? '']).filter((n) => n.trim() !== ''))];
  return { messages, dernierId: lus.at(-1)!.id, noms };
}

export async function ecrireReponsePrete(db: Db, r: { dossierId: number; filId: string; empreinte: string; gabarit: string; aVerifier: PassageAVerifier[]; gestes?: readonly GesteConseille[]; passageId: number | null }): Promise<void> {
  const valeurs = { filId: r.filId, empreinte: r.empreinte, gabarit: r.gabarit, aVerifier: r.aVerifier, gestes: [...(r.gestes ?? [])], version: VERSION_REPONSE_PRETE, passageId: r.passageId, creeLe: new Date() };
  await db.insert(reponsesPretes).values({ dossierId: r.dossierId, ...valeurs }).onConflictDoUpdate({ target: reponsesPretes.dossierId, set: valeurs });
}

// REPONSE-PRETE-1219 : texte effectif (version active en base, sinon fichier) de chaque réponse type destinée aux clientes (codes T, hors tickets), avec
// son nom pour l'équipe. Un modèle illisible ou sans corps est laissé de côté : il manque au brouillon, il ne le fait jamais échouer.
const CORPS = /```\n([^]*?)\n```/;
export async function reponsesTypesActives(db: Pick<Db, 'select'>, dossier: URL = DOSSIER_MODELES): Promise<ReponseTypeLue[]> {
  const actives = new Map((await db.select({ code: modelesVersions.code, contenu: modelesVersions.contenu }).from(modelesVersions)
    .where(eq(modelesVersions.active, true))).map((v) => [v.code, v.contenu]));
  return MODELES_CATALOGUE.filter((m) => /^T\d{1,3}$/.test(m.code) && m.role !== 'ticket').flatMap((m) => {
    let md: string;
    try { md = actives.get(m.code) ?? lireMd(m.fichier, dossier); } catch { return []; }
    const texte = CORPS.exec(md)?.[1] ?? null;
    return texte === null ? [] : [{ code: m.code, nom: m.nom, texte }];
  });
}

// REPONSE-PRETE-1219 : échanges publics avec Futurlog sur les tickets du dossier (rattachés par le relevé, ou portant une commande retenue par une
// décision du dossier), du plus ancien au plus récent. Lecture de la base seule : aucun appel au portail.
export async function echangesFuturlogDuDossier(db: Pick<Db, 'select' | 'selectDistinct'>, dossierId: number): Promise<EchangeFuturlog[]> {
  const retenues = (await db.selectDistinct({ n: decisions.numeroRetenu }).from(decisions)
    .where(and(eq(decisions.dossierId, dossierId), isNotNull(decisions.numeroRetenu)))).map((l) => l.n!);
  // ENQUETE-COMMANDE-EMAIL-1219 : et la commande retrouvée par l'adresse de l'expéditrice, quand le dossier n'en porte pas.
  const [parEmail] = await db.select({ n: enquetesExamens.commandeParEmail }).from(enquetesExamens).where(eq(enquetesExamens.dossierId, dossierId));
  const commandes = [...new Set([...retenues, ...(parEmail?.n == null ? [] : [parEmail.n])])].slice(0, 10);
  const tickets = await ticketsDuDossier(db, dossierId, commandes);
  return tickets.flatMap((t) => t.messages.map((m) => ({ le: m.le.getTime(), auteur: m.auteur, texte: m.texte }))).sort((x, y) => x.le - y.le);
}

// REPONSE-PRETE-1219 : pratique de l'équipe, en codes seuls. Une ligne par réponse jugée (la simulation la plus récente de chaque message), groupée par
// type de demande lu par le service et par présence d'une pièce jointe (motif `piece_jointe_inattendue` ou texte lu à côté d'une pièce) ; pour chaque
// groupe, le nombre de réponses, celles sans aucun geste, et chaque geste (remboursement fait ou annoncé réunis). `avant` : seulement les réponses de
// l'équipe antérieures (mesure honnête : apprendre sur le passé, juger sur la suite).
const GESTE_DU_JUGE: Readonly<Record<string, GesteConseille>> = {
  ticket_transporteur: 'ticket_transporteur', remboursement_fait: 'remboursement', remboursement_annonce: 'remboursement', annulation: 'annulation',
  modification_adresse: 'modification_adresse', renvoi: 'renvoi', geste_commercial: 'geste_commercial', facture: 'facture',
};
export async function pratiqueEquipe(db: Pick<Db, 'execute'>, avant: Date | null = null): Promise<PratiqueEquipe[]> {
  const lignes = await db.execute(sql`
    select distinct on (s.fil_id, s.rang) s.intention_a as intention, (s.motif = 'piece_jointe_inattendue' or s.texte_inattendu is not null) as piece, co.gestes_equipe as gestes,
      s.contexte_cas as contexte
    from concordances co join simulations s on s.id = co.simulation_id
    where co.gestes_equipe is not null ${avant === null ? sql`` : sql`and co.reponse_equipe_le < ${avant.toISOString()}::timestamptz`}
    order by s.fil_id, s.rang, co.juge_le desc`);
  const groupes = new Map<string, PratiqueEquipe>();
  // Deux lectures de la même réponse : par type de demande et pièce jointe (quand le type est lu), et par état de la commande (quand il est connu).
  for (const l of lignes as unknown as { intention: string | null; piece: boolean; gestes: string[]; contexte: string | null }[]) {
    const faits = new Set(l.gestes.map((x) => GESTE_DU_JUGE[x]).filter((x): x is GesteConseille => x !== undefined));
    const etat: EtatCommande = etatCommandeDuContexte(l.contexte);
    const cles: [string, PratiqueEquipe][] = [];
    if (l.intention !== null) cles.push([`${l.intention}|${l.piece ? 1 : 0}`, { intention: l.intention, piece: l.piece === true, reponses: 0, sansGeste: 0, gestes: {} }]);
    if (etat !== 'inconnu') cles.push([`etat|${etat}`, { intention: '', piece: false, reponses: 0, sansGeste: 0, gestes: {}, etat }]);
    for (const [cle, vide] of cles) {
      const g = groupes.get(cle) ?? vide;
      g.reponses += 1;
      if (faits.size === 0) g.sansGeste += 1;
      for (const x of GESTES_CONSEILLES) if (faits.has(x)) g.gestes[x] = (g.gestes[x] ?? 0) + 1;
      groupes.set(cle, g);
    }
  }
  return [...groupes.values()];
}

// REPONSES-EXEMPLE-IA-1219 : réponses enregistrées par l'équipe (table lue par ce module seulement, hors l'application : tests d'isolement de
// store/reponses-equipe.test.ts), remises à la réponse préparée comme exemples de ton. Réglage `reponses_exemples_ia` : absent = ouvert ; toute autre
// valeur que `oui` coupe (`null`, aucune lecture de la table). Une réponse non validée par l'équipe sert aussi : le brouillon est relu et envoyé par une personne.
export async function reponsesEquipePourExemples(db: Pick<Db, 'select'>): Promise<ReponseEquipeLue[] | null> {
  const [l] = await db.select({ valeur: parametres.valeur }).from(parametres).where(eq(parametres.cle, CLE_REPONSES_EXEMPLES));
  if (l !== undefined && l.valeur !== 'oui') return null;
  return (await listerReponses(db)).map((r) => ({ id: r.id, titre: r.titre, texte: r.texte }));
}
