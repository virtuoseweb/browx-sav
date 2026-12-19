'use server';
// Aide IA du ticket Futurlog (AIDE-FUTURLOG-1219, core/brouillon-futurlog.ts) : « Rédiger avec l'IA » dans « Échanges avec Futurlog » remplit le titre
// et le message (nouveau ticket) ou le message (réponse dans un ticket). L'action relit la session (équipe et administration) et le dossier en base
// (conversation gardée, état Futurlog gardé, enquête du passage, messages du ticket) ; elle n'appelle ni Futurlog ni Gmail et n'envoie rien : le texte
// revient dans les champs, modifiable, et l'envoi reste le clic « Envoyer à Futurlog » (commandes-futurlog.ts). Coût écrit dans appels_ia sous l'usage
// `enquete` (même modèle) : aucune migration.
import Anthropic from '@anthropic-ai/sdk';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { desc, eq } from 'drizzle-orm';
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../../auth.ts';
import { base } from '../../../../lib/base.ts';
import { boiteSav } from '../../../../lib/lecture-directe.ts';
import { DOSSIER_MODELES_APP } from '../../../../lib/dossier-modeles.ts';
import { AIDE_FUTURLOG } from '../../../../lib/vocabulaire-aide-futurlog.ts';
import type { ClientEnquete } from '../../../../../core/enquete.ts';
import { CONSIGNE_FUTURLOG_MAX, MODELE_BROUILLON_FUTURLOG, TEXTE_FUTURLOG_MAX, exempleDuModele, redigerPourFuturlog } from '../../../../../core/brouillon-futurlog.ts';
import type { DossierFuturlog, MessageLu } from '../../../../../core/brouillon-futurlog.ts';
import { enregistrerAppel } from '../../../../../store/appels-ia.ts';
import { etatsFuturlogDe } from '../../../../../store/etats-futurlog.ts';
import { ticketsDuDossier } from '../../../../../store/messages-portail.ts';
import { roleDe } from '../../../../../store/reglages.ts';
import { lireFilsGardes } from '../../../../../store/fils-gardes.ts';
import { stripQuoted } from '../../../../../core/anonymize.ts';
import { enquetes } from '../../../../../store/schema.ts';
import { dossier, lecteurSql } from '../../../../../store/vue-client.ts';
import { commandeParEmailDuDossier } from '../../../../../store/enquetes.ts';
import { identiteDuDossier } from '../../../../../store/identite.ts';

async function commandesRetrouvees(db: ReturnType<typeof base>['db'], dossierId: number): Promise<string[]> {
  const identite = await identiteDuDossier(db, dossierId).catch(() => null);
  if (identite?.retrouvePar === 'adresse' && identite.commandes.length > 0) return identite.commandes.slice(0, 2);
  const n = await commandeParEmailDuDossier(db, dossierId).catch(() => null);
  return n === null ? [] : [n];
}

async function membre(): Promise<void> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  if (roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN) === null) redirect('/connexion');
}

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};

const clientAnthropic = (): ClientEnquete | null => {
  const cle = process.env.ANTHROPIC_API_KEY?.trim() ?? '';
  if (cle === '' || cle.startsWith('REMPLACER_')) return null;
  return new Anthropic({ apiKey: cle, maxRetries: 1 }) as unknown as ClientEnquete;
};

// Modèles Futurlog de Brow.X montrés en exemple (ton et forme) ; un fichier illisible est sauté.
const MODELES_EXEMPLES = ['futurlog-livre-non-recu.md', 'futurlog-erreur-preparation-relance.md', 'futurlog-ticket-modification-adresse.md'];
let exemplesLus: Promise<string[]> | null = null;
const exemples = (): Promise<string[]> => (exemplesLus ??= Promise.all(MODELES_EXEMPLES.map(async (n) => {
  try { return exempleDuModele(await readFile(fileURLToPath(new URL(n, DOSSIER_MODELES_APP)), 'utf8')); } catch { return null; }
})).then((l) => l.filter((x): x is string => x !== null)));

export interface EtatAideFuturlog { statut: 'repos' | 'ok' | 'refus'; sujet: string; texte: string; message: string; version: number }

export async function redigerFuturlog(avant: EtatAideFuturlog, f: FormData): Promise<EtatAideFuturlog> {
  await membre();
  const version = avant.version + 1;
  const refus = (message: string): EtatAideFuturlog => ({ statut: 'refus', sujet: '', texte: '', message, version });
  const brutDossier = champ(f, 'dossier');
  const ticket = champ(f, 'ticket');
  if (!/^\d{1,9}$/.test(brutDossier) || (ticket !== '' && !/^\d{1,12}$/.test(ticket))) return refus(AIDE_FUTURLOG.indisponible);
  const brouillon = champ(f, 'texte');
  if ([...brouillon].length > TEXTE_FUTURLOG_MAX) return refus(AIDE_FUTURLOG.tropLong);
  const client = clientAnthropic();
  if (client === null) return refus(AIDE_FUTURLOG.indisponible);
  const dossierId = Number(brutDossier);
  const { db } = base();
  try {
    const [vue, [enquete]] = await Promise.all([
      dossier(lecteurSql(db), dossierId),
      db.select({ faits: enquetes.faits }).from(enquetes).where(eq(enquetes.dossierId, dossierId)).orderBy(desc(enquetes.version)).limit(1),
    ]);
    if (vue === null) return refus(AIDE_FUTURLOG.indisponible);
    const d = vue.dossier;
    // Sans n° cité : les commandes retrouvées par l'adresse e-mail (passage, puis enquête), comme le formulaire de la page les propose.
    const commandes = d.commandes.length > 0 ? d.commandes : await commandesRetrouvees(db, dossierId);
    const tickets = await ticketsDuDossier(db, dossierId, commandes).catch(() => []);
    const vise = ticket === '' ? null : tickets.find((t) => t.ticket === ticket) ?? null;
    if (ticket !== '' && vise === null) return refus(AIDE_FUTURLOG.indisponible);
    const commande = vise?.commande ?? (/^#\d{5}$/.test(champ(f, 'commande')) && commandes.includes(champ(f, 'commande')) ? champ(f, 'commande') : commandes[0] ?? '');
    if (!/^#\d{5}$/.test(commande)) return refus(AIDE_FUTURLOG.sansCommande);
    const boite = boiteSav(process.env) ?? '';
    // Conversation gardée par le passage (fils_gardes), brouillons exclus, historique cité retiré ; le SAV est l'équipe, toute autre adresse la cliente.
    const nous = boite.trim().toLowerCase();
    const gardes = await lireFilsGardes(db, vue.fils.slice(0, 10)).catch(() => new Map());
    const conversation: MessageLu[] = [...gardes.values()].flatMap((g) => g.fil.messages)
      .filter((m) => !m.labelIds.includes('DRAFT'))
      .map((m): MessageLu => ({ auteur: m.de.adresse.trim().toLowerCase() === nous ? 'equipe' : 'cliente', date: new Date(m.date), texte: stripQuoted(m.texte) }))
      .sort((a, b) => a.date.getTime() - b.date.getTime());
    const etats = await etatsFuturlogDe(db, [commande]).catch(() => null);
    const expeditions = etats?.lignes.find((l) => l.commande === commande)?.expeditions ?? [];
    const dossierIa: DossierFuturlog = {
      commande, ticket: vise?.ticket ?? null,
      etatFuturlog: expeditions.length === 0 ? null : expeditions.map((e) => `${e.etat ?? 'état inconnu'}${e.codeEtat !== null ? ` (code ${e.codeEtat})` : ''}`).join(' ; '),
      colis: expeditions.flatMap((e) => e.colis.map((c) => ({ transporteur: c.transporteur, numeroSuivi: c.numeroSuivi, etat: c.etat, dateExpedition: c.dateExpedition }))),
      faits: enquete?.faits ?? [],
      conversation,
      ticketMessages: (vise?.messages ?? []).map((m) => ({ auteur: m.auteur === 'futurlog' ? 'futurlog' : 'nous', date: m.le, texte: m.texte })),
      brouillon,
      consigne: champ(f, 'consigne').slice(0, CONSIGNE_FUTURLOG_MAX),
    };
    const r = await redigerPourFuturlog(client, dossierIa, await exemples());
    await enregistrerAppel(db, { usage: 'enquete', modele: MODELE_BROUILLON_FUTURLOG, jetons: r.usage }).catch(() => false);
    if (r.issue === 'ok') return { statut: 'ok', sujet: r.sujet, texte: r.texte, message: AIDE_FUTURLOG.fait, version };
    return refus(r.issue === 'garde' ? AIDE_FUTURLOG.gardeRefusee : AIDE_FUTURLOG.indisponible);
  } catch {
    return refus(AIDE_FUTURLOG.indisponible);
  }
}
