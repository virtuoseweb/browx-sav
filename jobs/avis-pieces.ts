// Lecture des pièces des clientes qui n'ont pas encore d'avis (AVIS-PIECES-1225), par la collecte qui suit chaque passage : le passage ne lit une pièce que si le routeur la demande,
// et s'arrête à la première qu'il ne sait pas ouvrir ; ici chaque photo ou PDF lisible d'une demande est lu une fois, la plus récente d'abord. Consigne neutre (aucun nom, aucun
// numéro attendu), sortie en codes fermés, aucun outil ; aucune décision, aucun envoi. Une panne passagère n'écrit rien : la collecte suivante reprend.
import { sql } from 'drizzle-orm';
import type { FilGmail } from '../connectors/gmail.ts';
import { budgetNeuf, lirePiecesDuFil, trierPieces } from '../core/lecture-pieces.ts';
import type { ClientPieces, ContexteLecture } from '../core/lecture-pieces.ts';
import { PIECE_MIN_KO } from '../core/route.ts';
import type { DescriptionPiece } from '../core/route/pieces.ts';
import { enregistrerAppel, lireCouts } from '../store/appels-ia.ts';
import { cleAvis, garderAvis, lireAvis } from '../store/avis-pieces.ts';
import type { Db } from '../store/db.ts';
import { lecturePiecesOuverte } from '../store/modeles.ts';
import { lireFilsGardes } from '../store/fils-gardes.ts';
import { estAdresseBrowX } from './entree.ts';

export const AVIS_MAX_PAR_COLLECTE = 25;
export const AVIS_JOURS = 30;
const CONTEXTE: ContexteLecture = { intention: 'non_demandee', carrierCode: null, prenom: null };

export interface SourcesAvis {
  boite: string; client: ClientPieces;
  lireOctets(messageId: string, attachmentId: string, max: number): Promise<Uint8Array>;
  lireFil(id: string): Promise<FilGmail>;
}

// Pièces des messages de la cliente (ni nous, ni un brouillon) ; une image collée de moins de 30 Ko est un logo de signature.
export function piecesALire(fil: Pick<FilGmail, 'messages'>, boite: string): DescriptionPiece[] {
  return fil.messages.filter((m) => !m.labelIds.includes('SENT') && !m.labelIds.includes('DRAFT') && !estAdresseBrowX(m.de.adresse.trim(), boite))
    .flatMap((m) => (m.pieces ?? []).filter((p) => !(p.enLigne && (p.taille === null || p.taille <= PIECE_MIN_KO * 1000)))
      .map((p) => ({ messageId: m.id, cle: p.cle, type: p.type, taille: p.taille, attachmentId: p.attachmentId, emailJoint: p.emailJoint })))
    .filter((p) => trierPieces([p]).nonLue === null).reverse();
}

export async function donnerAvisPieces(db: Db, s: SourcesAvis, lus: readonly FilGmail[] = [], maintenant = new Date(), max = AVIS_MAX_PAR_COLLECTE): Promise<{ lues: number; echecs: number }> {
  const bilan = { lues: 0, echecs: 0 };
  if (!await lecturePiecesOuverte(db)) return bilan; // « Lecture des pièces » coupée dans Réglages : aucune pièce n'est ouverte ici non plus
  if ((await lireCouts(db, maintenant)).etat === 'atteint') return bilan; // plafond de dépense IA
  const depuis = new Date(maintenant.getTime() - AVIS_JOURS * 86_400_000).toISOString();
  const ids = [...await db.execute<{ id: string }>(sql`select g.fil_id as id from fils_gardes g where g.dernier_message_le > ${depuis}::timestamptz
    and exists (select 1 from dossiers_fils df where df.fil_id = g.fil_id) and jsonb_path_exists(g.fil, '$.messages[*].pieces[*]') order by g.dernier_message_le desc limit 300`)].map((l) => l.id);
  const gardes = await lireFilsGardes(db, ids);
  const frais = new Map(lus.map((f) => [f.id, f] as const));
  const deja = await lireAvis(db, ids.flatMap((id) => { const g = gardes.get(id); return g === undefined ? [] : piecesALire(g.fil, s.boite); }));
  const budget = budgetNeuf();
  for (const id of ids) {
    const g = gardes.get(id);
    const manque = (f: Pick<FilGmail, 'messages'>) => piecesALire(f, s.boite).filter((p) => !deja.has(cleAvis(p)));
    if (g === undefined || manque(g.fil).length === 0) continue;
    // Relu dans Gmail quand il vient de la base : l'identifiant d'une pièce ne vaut que pour la lecture qui l'a donné.
    const fil = frais.get(id) ?? await s.lireFil(id).catch(() => null);
    if (fil === null) { bilan.echecs++; continue; }
    for (const p of manque(fil)) {
      if (budget.appels >= max) return bilan;
      const r = await lirePiecesDuFil([p], CONTEXTE, budget, {
        lireOctets: s.lireOctets, client: s.client, compter: () => {}, plafondPassage: max, budgetMs: 5 * 60_000,
        ecrireAppel: (a) => enregistrerAppel(db, { usage: 'pieces', modele: a.modele, jetons: a.jetons }),
      });
      if (r.type === 'reporte') { bilan.echecs++; continue; }
      const { lues, nonLue } = r.lecture;
      if (nonLue === 'arret' || nonLue === 'plafond' || nonLue === 'budget') return bilan;
      if (nonLue === 'lecture_gmail') { bilan.echecs++; continue; }
      if (await garderAvis(db, p, lues[0] === undefined ? { nonLue: nonLue ?? 'echec_modele' } : { codes: lues[0].codes }, maintenant)) bilan.lues++;
    }
  }
  return bilan;
}
