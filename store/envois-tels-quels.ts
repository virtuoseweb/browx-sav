// Réponses types envoyées telles quelles (COPILOTE-1218, idée 4 de l'audit IA, « ok » de Brow.X du 2026-12-18) : quand l'équipe envoie à la cliente,
// sans y toucher, la réponse type que le service aurait choisie à ce moment (carte « Le service aurait… », table simulations), cela compte comme un
// « C'est juste » sur cette carte. La mesure de la mise en service (part jugée juste par flux et par type de réponse, store/mesure-simulations.ts) en
// tient compte, ce qui rapproche ce type de réponse de son ouverture en automatique. L'ouverture reste une décision de Simon (H13) : rien d'autre
// n'est écrit ici, ni réglage, ni position, ni envoi.
// Auteur fixe (AUTEUR_TEL_QUEL) : jamais celui d'une personne. Un « À corriger » d'une personne sur la même carte l'emporte toujours (verdictDeCible).
// Texte de l'équipe lu dans la conversation gardée (fils_gardes), historique cité retiré ; comparé au texte en vigueur de la réponse type, variables
// remplies par des valeurs de leur forme seulement (core/tel-quel.ts). Une réponse retouchée, même d'un mot, ne compte pas.
import { sql } from 'drizzle-orm';
import type { Db } from './db.ts';
import { lireFilsGardes } from './fils-gardes.ts';
import { contenuActif } from './modeles.ts';
import { ecrireAvis } from './revue-simulations.ts';
import { stripQuoted } from '../core/anonymize.ts';
import { estCodeModele } from '../core/modeles.ts';
import { texteTelQuel } from '../core/tel-quel.ts';
import { SIGNATURE_CODE } from '../core/filtre-texte-ia.ts';

export const AUTEUR_TEL_QUEL = 'envoi-tel-quel@service';
export const JOURS_TELS_QUELS = 30;
export const SIMULATIONS_TELLES_QUELLES_MAX = 300;

// Variantes du texte d'une réponse type telles que l'équipe peut l'envoyer : salutation sans prénom (repli de remplir), valeur à renseigner remplie,
// signature de l'équipe ajoutée par le champ Répondre ou non.
export function variantesTelQuel(modele: string): string[] {
  const corps = modele.replace(/\{A_RENSEIGNER:([a-z_]+)\}/g, '{$1}').trim();
  const sansPrenom = corps.replace(/^Bonjour \{prenom\}\s*,/m, 'Bonjour,');
  const bases = [...new Set([corps, sansPrenom])];
  return bases.flatMap((b) => [b, `${b}\n\n${SIGNATURE_CODE}`]);
}

export const envoiTelQuel = (modele: string, texteEquipe: string): boolean => {
  const t = stripQuoted(texteEquipe).trim();
  return t !== '' && variantesTelQuel(modele).some((v) => texteTelQuel(v, t));
};

const blocModele = (contenu: string): string | null => /```\n([^]*?)\n```/.exec(contenu)?.[1] ?? null;

// Simulations récentes avec une réponse de l'équipe relevée, dont le service aurait envoyé une réponse type, sans avis de l'envoi tel quel.
export async function jugerEnvoisTelsQuels(db: Db, maintenant: Date = new Date()): Promise<Record<string, number>> {
  const comptes: Record<string, number> = {};
  const compter = (cle: string): void => { comptes[cle] = (comptes[cle] ?? 0) + 1; };
  const depuis = new Date(maintenant.getTime() - JOURS_TELS_QUELS * 86_400_000).toISOString();
  const lignes = (await db.execute(sql`
    select s.id, s.fil_id, s.code_message, s.reponse_equipe_gmail_id from simulations s
    where s.reponse_equipe_gmail_id is not null and s.code_message ~ '^T[0-9]{1,3}$' and s.reponse_equipe_le >= ${depuis}::timestamptz
      and not exists (select 1 from avis_simulations a where a.simulation_id = s.id and a.auteur = ${AUTEUR_TEL_QUEL})
    order by s.reponse_equipe_le desc limit ${SIMULATIONS_TELLES_QUELLES_MAX}`)) as unknown as { id: number; fil_id: string; code_message: string; reponse_equipe_gmail_id: string }[];
  if (lignes.length === 0) return comptes;
  const fils = await lireFilsGardes(db, [...new Set(lignes.map((l) => l.fil_id))]);
  const modeles = new Map<string, string | null>();
  for (const l of lignes) {
    compter('tel_quel_vues');
    const message = fils.get(l.fil_id)?.fil.messages.find((m) => m.id === l.reponse_equipe_gmail_id);
    if (message === undefined) { compter('tel_quel_sans_texte'); continue; }
    if (!estCodeModele(l.code_message)) continue;
    if (!modeles.has(l.code_message)) modeles.set(l.code_message, blocModele(await contenuActif(db, l.code_message).catch(() => '')));
    const modele = modeles.get(l.code_message);
    if (modele == null) continue;
    if (!envoiTelQuel(modele, message.texte)) continue;
    await ecrireAvis(db, { auteur: AUTEUR_TEL_QUEL, cible: { genre: 'simulation', id: Number(l.id) }, verdict: 'juste' });
    compter('tel_quel_juste');
  }
  return comptes;
}
