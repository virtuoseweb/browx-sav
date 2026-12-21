// Réunion du 21/12 (« débloquer la consultation des anciennes données pendant l'actualisation ») : « Tout actualiser » ne mène plus à un écran
// d'attente. Tant qu'un passage est en cours (lancé depuis moins d'une heure), une ligne discrète en haut de chaque page dit l'étape et la durée ;
// tout le reste de l'application reste ouvert sur les données d'avant. La ligne se relit avec la page (components/rafraichir-auto.tsx, chaque minute).
// Lecture en échec : rien (jamais une erreur sur toutes les pages).
import Link from 'next/link';
import { and, desc, eq, sql } from 'drizzle-orm';
import { base } from '../lib/base.ts';
import { ETAPES_ECRAN, progressionDe } from '../lib/progression.ts';
import { journalReglages, passages } from '../../store/schema.ts';
import { CLE_LANCEMENT } from '../../store/reglages.ts';

export async function ActualisationEnCours() {
  const maintenant = new Date();
  const [p] = await base().db.select({ statut: passages.statut, etape: passages.etape, debut: passages.debut, fin: passages.fin }).from(passages)
    .where(and(eq(passages.statut, 'en_cours'), sql`${passages.debut} >= ${new Date(maintenant.getTime() - 3_600_000).toISOString()}::timestamptz`))
    .orderBy(desc(passages.debut)).limit(1).catch(() => []);
  if (p === undefined) {
    // Lancé à l'instant mais pas encore démarré (file d'attente de GitHub, une à deux minutes) : dit aussi, pour ne pas relancer.
    const [l] = await base().db.select({ le: journalReglages.le }).from(journalReglages)
      .where(and(eq(journalReglages.cle, CLE_LANCEMENT), eq(journalReglages.apres, 'courant'), sql`${journalReglages.le} >= ${new Date(maintenant.getTime() - 5 * 60_000).toISOString()}::timestamptz`))
      .orderBy(desc(journalReglages.le)).limit(1).catch(() => []);
    const [apres] = l === undefined ? [] : await base().db.select({ id: passages.id }).from(passages).where(sql`${passages.debut} >= ${l.le.toISOString()}::timestamptz`).limit(1).catch(() => [{ id: 0 }]);
    if (l === undefined || apres !== undefined) return null;
    return (
      <p className="message-etat etat-envoi marge-nulle" role="status" data-actualisation-en-cours="attente">
        Actualisation demandée : elle démarre dans une minute ou deux. Vous pouvez continuer à travailler en attendant.
      </p>
    );
  }
  const pr = progressionDe(p);
  const etape = ETAPES_ECRAN.find((e) => e.cle === pr.etape)?.libelle ?? ETAPES_ECRAN[0].libelle;
  const minutes = Math.max(0, Math.round((maintenant.getTime() - p.debut.getTime()) / 60_000));
  return (
    <p className="message-etat etat-envoi marge-nulle" role="status" data-actualisation-en-cours>
      Actualisation en cours depuis {minutes < 1 ? 'moins d’une minute' : `${minutes} min`} ({etape.charAt(0).toLocaleLowerCase('fr-FR')}{etape.slice(1)}).
      {' '}Vous pouvez continuer à travailler : les demandes affichées sont celles d’avant et se mettent à jour à la fin.
      {' '}<Link href={`/actualisation?depuis=${encodeURIComponent(p.debut.toISOString())}`}>Voir l’avancement</Link>
    </p>
  );
}
