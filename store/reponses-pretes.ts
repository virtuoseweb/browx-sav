// Réponses prêtes (migration 0092, core/reponse-prete.ts) : demandes à préparer, conversation gardée, écriture par le passage, lecture par la page
// d'une demande, purge. Le gabarit garde ses variables ({prenom}, {numero_commande}…) : ni prénom ni n° en base.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { reponsesPretes } from './schema-fils.ts';
import type { PassageAVerifier } from './schema-fils.ts';
import { lireFilsGardes } from './fils-gardes.ts';
import { stripQuoted } from '../core/anonymize.ts';
import type { DemandeAPreparer, MessageConversation } from '../core/reponse-prete.ts';
import { VERSION_REPONSE_PRETE } from '../core/reponse-prete.ts';

export const JOURS_DEMANDES = 10; // dernier message de la cliente lu depuis au plus ce nombre de jours

// Demandes qui attendent l'équipe : dossier ouvert, dernière décision en exception ou fil repris par l'équipe, dernier message de la cliente,
// aucune réponse (manuelle ou du service) depuis. Les plus récentes d'abord.
export async function demandesAPreparer(db: Db, limite: number, maintenant: Date = new Date()): Promise<DemandeAPreparer[]> {
  const depuis = new Date(maintenant.getTime() - JOURS_DEMANDES * 86_400_000).toISOString();
  const lignes = await db.execute(sql`
    select d.id as dossier_id, x.fil_id, e.empreinte as enquete_empreinte, e.faits, e.etat, e.prochaine_action, e.modele_conseille, r.empreinte as derniere
    from dossiers d
    join lateral (select id, fil_id, route from decisions where decisions.dossier_id = d.id order by decide_le desc, id desc limit 1) x on true
    join fils f on f.id = x.fil_id
    left join lateral (select * from enquetes where enquetes.dossier_id = d.id order by version desc, id desc limit 1) e on true
    left join reponses_pretes r on r.dossier_id = d.id
    where d.clos_le is null and (x.route = 'exception' or f.etat = 'HUMAIN')
      and f.dernier_auteur = 'cliente' and f.dernier_message_le >= ${depuis}::timestamptz
      and not exists (select 1 from envois_manuels m where (m.fil_id = x.fil_id or m.dossier_id = d.id) and m.statut <> 'annule' and m.cree_le >= f.dernier_message_le)
      and not exists (select 1 from envois v where v.fil_id = x.fil_id and v.statut <> 'annule' and v.cree_le >= f.dernier_message_le)
    order by f.dernier_message_le desc
    limit ${limite}`);
  return (lignes as unknown as Record<string, unknown>[]).map((l) => ({
    dossierId: Number(l.dossier_id), filId: String(l.fil_id),
    enquete: l.enquete_empreinte == null ? null : {
      empreinte: String(l.enquete_empreinte), faits: (l.faits as string[] | null) ?? [], etat: String(l.etat), prochaineAction: String(l.prochaine_action),
      modeleConseille: String(l.modele_conseille),
    },
    derniere: (l.derniere as string | null) ?? null,
  }));
}

// Conversation gardée par le passage (fils_gardes) : messages hors brouillons, du plus ancien au plus récent, historique cité retiré.
// `boite` : adresse du SAV (ses messages sont ceux de l'équipe). `noms` : nom de l'expéditrice, pour le filtre seulement, jamais gardé.
export async function conversationGardee(db: Db, filId: string, boite: string): Promise<{ messages: MessageConversation[]; dernierId: string; noms: string[] } | null> {
  const g = (await lireFilsGardes(db, [filId])).get(filId);
  if (g === undefined) return null;
  const nous = boite.trim().toLowerCase();
  const lus = g.fil.messages.filter((m) => !m.labelIds.includes('DRAFT')).sort((a, b) => a.date - b.date);
  if (lus.length === 0) return null;
  const messages = lus.map((m): MessageConversation => ({
    auteur: m.de.adresse.trim().toLowerCase() === nous ? 'equipe' : 'cliente', date: m.date, objet: m.objet, texte: stripQuoted(m.texte),
  }));
  const noms = [...new Set(lus.filter((m) => m.de.adresse.trim().toLowerCase() !== nous).flatMap((m) => [m.de.nom, m.repondreA?.nom ?? '']).filter((n) => n.trim() !== ''))];
  return { messages, dernierId: lus.at(-1)!.id, noms };
}

export async function ecrireReponsePrete(db: Db, r: { dossierId: number; filId: string; empreinte: string; gabarit: string; aVerifier: PassageAVerifier[]; passageId: number | null }): Promise<void> {
  const valeurs = { filId: r.filId, empreinte: r.empreinte, gabarit: r.gabarit, aVerifier: r.aVerifier, version: VERSION_REPONSE_PRETE, passageId: r.passageId, creeLe: new Date() };
  await db.insert(reponsesPretes).values({ dossierId: r.dossierId, ...valeurs }).onConflictDoUpdate({ target: reponsesPretes.dossierId, set: valeurs });
}

