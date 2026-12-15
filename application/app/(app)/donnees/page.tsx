// Données (Espace Simon) : les messages Gmail gardés en base (fils_gardes, en clair) et leur purge par date. Seule cette table est purgée : les envois,
// décisions, tickets, gestes et le journal restent (« jamais deux réponses » et le doublon 7 jours les lisent). Administration seule.
import 'server-only';
import { EnTete, EtatVide, Section } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { PURGE_JOURS_MIN, compterFilsGardes, dateDePurge } from '../../../../store/fils-gardes.ts';
import type { RefusPurge } from '../../../../store/fils-gardes.ts';
import { purgerMessages } from './commandes-donnees.ts';

export const metadata = { title: 'Données · SAV Brow.X' };

type Recherche = Record<string, string | string[] | undefined>;
const un = (v: string | string[] | undefined): string | null => (typeof v === 'string' ? v : null);
const entier = new Intl.NumberFormat('fr-FR');
const taille = (octets: number): string => (octets < 1_048_576 ? `${entier.format(Math.ceil(octets / 1024))} Ko` : `${entier.format(Math.round(octets / 104_857.6) / 10)} Mo`);
const REFUS: Record<RefusPurge, string> = {
  reserve_admin: 'La purge est réservée à l’administration.',
  date_invalide: 'Choisissez une date.',
  date_recente: `Choisissez une date d’au moins ${PURGE_JOURS_MIN} jours.`,
  confirmation_requise: 'Cochez la confirmation pour supprimer.',
};

export default async function Donnees({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const r = await searchParams;
  const maintenant = new Date();
  const plafond = new Date(maintenant.getTime() - PURGE_JOURS_MIN * 86_400_000).toISOString().slice(0, 10);
  const saisie = un(r.avant) ?? '';
  const avant = saisie === '' ? null : dateDePurge(saisie, maintenant);
  const refus = un(r.refus) as RefusPurge | null;
  const retires = un(r.retires);
  const message = retires !== null ? `${entier.format(Number(retires))} fil(s) supprimé(s).` : refus !== null ? (REFUS[refus] ?? 'Refusé.') : typeof avant === 'string' ? REFUS[avant] : null;
  let total: { fils: number; octets: number } | null = null;
  let concernes: { fils: number; octets: number } | null = null;
  try {
    const db = base().db;
    total = await compterFilsGardes(db);
    if (avant instanceof Date) concernes = await compterFilsGardes(db, avant);
  } catch {
    total = null;
  }
  return (
    <>
      <EnTete titre="Données" phrase="Les messages Gmail gardés en base pour afficher les demandes sans attendre. Supprimer les anciens limite le coût de la base." />
      {message !== null && <p className={`message-etat ${retires !== null ? 'etat-envoi' : 'etat-echec'}`} role={retires !== null ? 'status' : 'alert'}>{message}</p>}
      {total === null ? (
        <EtatVide>Les données n&apos;ont pas pu être lues. Réessayez dans une minute.</EtatVide>
      ) : (
        <>
          <Section titre="Messages gardés" id="donnees-total">
            <dl className="paires-ligne" data-donnees="total">
              <div><dt>Fils</dt><dd className="nombre">{entier.format(total.fils)}</dd></div>
              <div><dt>Taille</dt><dd className="nombre">{taille(total.octets)}</dd></div>
            </dl>
          </Section>
          <Section titre="Supprimer les anciens messages" id="donnees-purge">
            <p className="caption">Seuls les messages gardés sont supprimés. Les réponses envoyées, les décisions, les tickets et le journal restent. Un fil supprimé est relu dans Gmail si on l&apos;ouvre.</p>
            <form method="get" className="form-ligne">
              <label>Fils dont le dernier message est avant le <input type="date" name="avant" max={plafond} defaultValue={saisie} required /></label>
              <button type="submit" className="bouton bouton-secondaire">Compter</button>
            </form>
            {concernes !== null && (
              <form action={purgerMessages} className="form-ligne" data-donnees="purge">
                <input type="hidden" name="avant" value={saisie} />
                <p><span className="valeur">{entier.format(concernes.fils)}</span> fil(s), {taille(concernes.octets)}.</p>
                {concernes.fils > 0 && (
                  <>
                    <label><input type="checkbox" name="confirme" value="oui" /> Je confirme la suppression définitive de ces {entier.format(concernes.fils)} fil(s).</label>
                    <button type="submit" className="bouton bouton-secondaire">Supprimer</button>
                  </>
                )}
              </form>
            )}
          </Section>
        </>
      )}
    </>
  );
}
