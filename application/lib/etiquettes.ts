// Toutes les étiquettes d'une demande (ETIQUETTES-1225, Simon, 2026-12-25 : « les étiquettes même s'il y en a plusieurs doivent bien tout exposer » ; #890 disait « Suivi d'un retour » alors
// que la cliente parle aussi de remboursement et de santé). Le sujet principal ne change pas (lib/demandes-base.ts sujetEnBase : filtre, chiffres, réponses) ; s'y ajoutent :
//  - les sujets lus à un autre moment de la demande (chaque décision du routeur, une pièce jointe comprise quand les deux lectures sont d'accord) ;
//  - ce que ses messages disent en toutes lettres : remboursement, santé, produit abîmé, annulation (lexiques du routeur, mots ambigus retirés).
// Affichage seulement : aucune route, aucune garde ne lit ces étiquettes. « Autre » ne s'affiche que s'il n'y a rien de plus précis.
import { and, asc, inArray, notLike } from 'drizzle-orm';
import type { FilGmail, MessageGmail } from '../../connectors/gmail.ts';
import { stripQuoted } from '../../core/anonymize.ts';
import { lire, temoinsDeLecture } from '../../core/route/lexiques.ts';
import { estAdresseBrowX, retirerCitationFinale } from '../../jobs/entree.ts';
import { MOTIF_PIECE_NON_DEMANDEE } from '../../store/categories.ts';
import type { Db } from '../../store/db.ts';
import { lireFilsGardes } from '../../store/fils-gardes.ts';
import { decisions, dossiersFils } from '../../store/schema.ts';
import { cleSujet, INTENTIONS_AUTRE, SUJET_AUTRE_CLE, libelleSujet, sansLectureEnPanne } from './demandes.ts';
import { auteurAffiche } from './lecture-directe.ts';
import { ETIQUETTES_PLUS } from './vocabulaire-equipe.ts';

export const etiquetteAffichee = (cle: string): string => (Object.hasOwn(ETIQUETTES_PLUS, cle) ? ETIQUETTES_PLUS[cle as keyof typeof ETIQUETTES_PLUS] : libelleSujet(cle));

// Mots repliés (sans accent ni lettre double) des lexiques du routeur : larges, ils servent de frein ; ici, ceux qui ne disent que cela (« ouvert », « médecin », « reacted » retirés).
const REMBOURSEMENT = /(?:^| )(?:[ldjnsmt]?r[ae][mn]bou?r[cs][a-z]*|dedomag[a-z]*|indemni[a-z]*)(?= |$)/;
const ARGENT_AMBIGU = /(?:^| )(?:[ld]?argent|restitu[a-z]*|bons? dachat|(?:un|mon) avoir|geste comercial)(?= |$)/; // seuls, ils ne disent pas un remboursement (« perdre de l'argent », « mon avoir »)
const parleDeRemboursement = (l: { replie: string; remboursement: boolean }): boolean => REMBOURSEMENT.test(l.replie) || (l.remboursement && !ARGENT_AMBIGU.test(l.replie));
const SANTE = /^[ld]?(?:irit|alerg|reac(?:tion|cion|ion)|brul|rougeur|gonfl|demange|infection|picot|eczema|urticaire|oedeme|enfl|burn|rash|swol|itch)/;
const DEFAUT = /^(?!ouvert|opened|dry|coule|case$)/;
const ANNULATION = /^[ld]?(?:anul|cancel|storn)/;
export function motsDitsParElle(texte: string): string[] {
  const { jetons, temoins } = temoinsDeLecture(texte);
  const dit = (cle: 'sante' | 'defaut' | 'annulMod', re: RegExp): boolean => (temoins[cle] ?? []).some((p) => re.test(jetons.slice(p.debut, p.fin + 1).join(' ')));
  return [
    ...(dit('sante', SANTE) ? ['sante'] : []), ...(parleDeRemboursement(lire(texte)) ? ['remboursement'] : []),
    ...(dit('defaut', DEFAUT) ? ['produit_defectueux'] : []), ...(dit('annulMod', ANNULATION) ? ['annulation'] : []),
  ];
}

// Le sujet principal d'abord, puis les autres, sans doublon.
export function rangerEtiquettes(principal: string | null, autres: readonly string[]): string[] {
  const cles = [...new Set([...(principal === null ? [] : [principal]), ...autres])].filter((c) => c !== SUJET_AUTRE_CLE && !INTENTIONS_AUTRE.includes(c));
  return cles.length > 0 ? cles : [principal ?? SUJET_AUTRE_CLE];
}

// Étiquettes de plusieurs demandes, en trois lectures de la base. Ne lève jamais : sans conversation gardée, le sujet principal seul.
export async function etiquettesDesDemandes(db: Pick<Db, 'select'>, demandes: readonly { id: number; sujet: string | null }[], boite: string | null): Promise<Map<number, string[]>> {
  const ids = [...new Set(demandes.map((d) => d.id))];
  const seules = () => new Map(demandes.map((d) => [d.id, rangerEtiquettes(d.sujet, [])] as const));
  if (ids.length === 0) return new Map();
  try {
    const [lues, liens] = await Promise.all([
      db.select({ dossier: decisions.dossierId, motif: decisions.motif, a: decisions.intentionA, b: decisions.intentionB }).from(decisions)
        .where(and(inArray(decisions.dossierId, ids), notLike(decisions.versionRouteur, '%-rejeu'))).orderBy(asc(decisions.id)),
      db.select({ dossier: dossiersFils.dossierId, fil: dossiersFils.filId }).from(dossiersFils).where(inArray(dossiersFils.dossierId, ids)),
    ]);
    const gardes = await lireFilsGardes(db, liens.map((l) => l.fil));
    return new Map(demandes.map((d) => {
      const intentions = lues.filter((x) => x.dossier === d.id).flatMap((x) => {
        const { a, b } = sansLectureEnPanne(x);
        const i = x.motif === MOTIF_PIECE_NON_DEMANDEE ? (a === b ? a : null) : a ?? b;
        return cleSujet(null, i) ?? [];
      });
      const messages = liens.filter((l) => l.dossier === d.id).flatMap((l) => (gardes.get(l.fil)?.fil as FilGmail | undefined)?.messages ?? [])
        .filter((m: MessageGmail) => !m.labelIds.includes('SENT') && !m.labelIds.includes('DRAFT') && (boite === null || !estAdresseBrowX(auteurAffiche(m).adresse.trim(), boite)));
      return [d.id, rangerEtiquettes(d.sujet, [...intentions, ...messages.flatMap((m) => motsDitsParElle(retirerCitationFinale(stripQuoted(m.texte))))])] as const;
    }));
  } catch {
    return seules();
  }
}
