// Campagnes SAV (lot L9, docs/application.md §3) : liste des campagnes, plus récentes d'abord, issues comptées par campagne (une requête).
// Une campagne agit sur une sélection de dossiers existants, chacun dans son fil ; la création est réservée à l'administration.
import Link from 'next/link';
import { base } from '../../../lib/base.ts';
import { ReglagesEcran } from '../../../components/reglages-ecran.tsx';
import { exigerAdmin } from '../../../lib/role.ts';
import { NOM_CAMPAGNES } from '../../../lib/noms-ecrans.ts';
import { EnTete, EtatVide, Section, StatutMarqueur, dateParis } from '../../../lib/affichage.tsx';
import { TYPE_CAMPAGNE, statutCampagneAffiche } from '../../../lib/libelles.ts';
import { Issues } from './issues.tsx';
import { requeteCampagnes } from '../../../../store/campagnes.ts';
import './campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${NOM_CAMPAGNES} · SAV Brow.X` };

const LIGNES = 50;

export default async function Campagnes({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const q = await searchParams;
  const liste = await requeteCampagnes(base().db, LIGNES);
  return (
    <>
      <div className="entete-reglages">
        <EnTete
          titre={NOM_CAMPAGNES}
          phrase="Un message de l'équipe ou une relance du flux, sur une sélection de dossiers existants. Chaque dossier reçoit dans son propre fil, jamais deux réponses."
        />
        <ReglagesEcran ecran="campagnes" q={q} />
      </div>
      <Section titre={`${liste.length} campagne${liste.length > 1 ? 's' : ''}`} id="titre-campagnes"
        action={<Link href="/campagnes/nouvelle" className="bouton bouton-principal">Nouvelle campagne</Link>}>
        {liste.length === 0
          ? <EtatVide variante="ligne">Aucune campagne.</EtatVide>
          : (
            <div className="tableau-cadre">
              <table className="empilable compacte">
                <caption className="masque">Campagnes, les plus récentes d&apos;abord</caption>
                <thead><tr><th>Campagne</th><th>Type</th><th>Auteur</th><th>Créée le</th><th className="nombre">Cibles</th><th>Statut</th><th>Issues</th></tr></thead>
                <tbody>
                  {liste.map((c) => (
                    <tr key={c.id} data-campagne={c.id}>
                      <td data-libelle="Campagne" data-rang="1" className="td-court"><Link href={`/campagnes/${c.id}`} className="code fort">n°&nbsp;{c.id}</Link></td>
                      <td data-libelle="Type" data-rang="2" title={c.type}>{TYPE_CAMPAGNE[c.type]}</td>
                      <td data-libelle="Auteur" data-rang="2"><span className="code coupe">{c.auteur}</span></td>
                      <td data-libelle="Créée le" data-rang="1" className="code td-souple">{dateParis(c.creeLe)}</td>
                      <td data-libelle="Cibles" data-rang="2" className="nombre">{c.nbCibles}</td>
                      <td data-libelle="Statut" data-rang="1" className="td-court"><StatutMarqueur s={statutCampagneAffiche(c.statut, c.enAttente)} /></td>
                      <td data-libelle="Issues" data-rang="3"><Issues issues={c.issues} /></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Section>
    </>
  );
}
