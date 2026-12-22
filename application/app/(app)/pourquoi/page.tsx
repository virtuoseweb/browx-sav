// « Pourquoi laissées » (POURQUOI-1216, demande de Brow.X du 2026-12-16) : chaque cause pour laquelle le service vous a laissé des demandes, regroupée
// sur la période, la plus fréquente d'abord. Pour chacune : ce qui l'a arrêté, ce qui manque, ce qu'il faudrait changer pour qu'il le fasse seul,
// combien de demandes, le sujet lu et des exemples à ouvrir. Lecture seule (store/causes-laissees.ts) ; les mots viennent de lib/explications-motifs.ts.
import Link from 'next/link';
import { EnTete, EtatVide, Section } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { explicationDe } from '../../../lib/explications-motifs.ts';
import { libelleIntention, libelleMotif } from '../../../lib/libelles.ts';
import { POURQUOI, derriereCourt, periodePourquoi } from '../../../lib/pourquoi-laissees.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { causesLaissees } from '../../../../store/causes-laissees.ts';
import './pourquoi.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: `${POURQUOI.titre} · SAV Brow.X` };

export default async function PagePourquoi({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const jours = periodePourquoi((await searchParams).jours);
  const causes = await causesLaissees(base().db, new Date(Date.now() - jours * 86_400_000)).catch(() => null);
  const periodes = (
    // Le même contrôle segmenté que les onglets de Demandes (période = un choix parmi trois, pas trois boutons d'action).
    <nav className="segmente pq-periodes" aria-label={POURQUOI.periode}>
      {[7, 30, 90].map((j) => <Link key={j} href={`/pourquoi?jours=${j}`} aria-current={j === jours ? 'page' : undefined}>{POURQUOI.jours(j)}</Link>)}
    </nav>
  );
  if (causes === null) return <><EnTete titre={POURQUOI.titre} phrase={POURQUOI.intro} />{periodes}<EtatVide>{POURQUOI.indisponible}</EtatVide></>;
  const total = causes.reduce((s, c) => s + c.decisions, 0);
  const commeEquipe = causes.reduce((s, c) => s + c.commeEquipe, 0);
  return (
    <>
      <EnTete titre={POURQUOI.titre} phrase={POURQUOI.intro} />
      {periodes}
      {causes.length === 0 ? <EtatVide>{POURQUOI.vide}</EtatVide> : (
        <Section titre={POURQUOI.total(total, jours)} id="pq-causes">
          <p className="marge-nulle" data-comme-equipe={commeEquipe}><span className="fort">{POURQUOI.commeEquipeTotal(commeEquipe, total)}</span></p>
          <ol className="pq-causes marge-nulle" data-causes={causes.length}>
            {causes.map((c) => {
              const e = explicationDe(c.motif);
              const sujets = c.intentions.map((i) => `${libelleIntention(i.intention) ?? i.intention} (${i.n})`);
              return (
                <li key={c.motif} className="pq-cause" data-motif={c.motif}>
                  <p className="marge-nulle"><span className="fort">{POURQUOI.compte(c.decisions, c.dossiers)}</span> {e?.arret ?? POURQUOI.nonDecrite}</p>
                  {c.reprises > 0 && !c.motif.startsWith('fil_humain') && <p className="caption secondaire marge-nulle" data-reprises={c.reprises}>{POURQUOI.reprises(c.reprises, c.decisions)}</p>}
                  {c.commeEquipe > 0 && <p className="caption marge-nulle" data-comme-equipe={c.commeEquipe}>{POURQUOI.commeEquipe(c.commeEquipe, c.decisions)}</p>}
                  {c.rattrapees > 0 && <p className="caption secondaire marge-nulle" data-rattrapees={c.rattrapees}>{POURQUOI.rattrapees(c.rattrapees, c.decisions)}</p>}
                  {c.motif !== 'piece_jointe_inattendue' && c.derriere.length > 0 && <p className="caption secondaire marge-nulle" data-avec-piece={c.derriere[0]!.n}>{POURQUOI.avecPiece(c.derriere[0]!.n, c.decisions)}</p>}
                  {c.motif === 'piece_jointe_inattendue' && c.derriere.length > 0 && <p className="marge-nulle" data-derriere={c.derriere.length}><span className="fort">{POURQUOI.derriere}</span> {c.derriere.map((x) => `${derriereCourt(x.motif, libelleMotif) ?? POURQUOI.nonDecrite} (${x.n})`).join(' · ')}</p>}
                  {e !== null && <p className="marge-nulle"><span className="fort">{POURQUOI.manque}</span> {e.manque}</p>}
                  {e !== null && <p className="marge-nulle"><span className="fort">{POURQUOI.automatiser}</span> {e.automatiser}</p>}
                  {sujets.length > 0 && <p className="caption secondaire marge-nulle">{POURQUOI.sujets} {sujets.join(' · ')}</p>}
                  <p className="caption marge-nulle">{c.exemples.length === 1 ? POURQUOI.exemple : POURQUOI.exemples} {c.exemples.map((id, i) => <span key={id}>{i > 0 && ' · '}<Link href={`/dossiers/${id}`}>{POURQUOI.dossier(id)}</Link></span>)}</p>
                </li>
              );
            })}
          </ol>
        </Section>
      )}
    </>
  );
}
