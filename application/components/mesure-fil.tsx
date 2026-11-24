// Section « Mesure par conversation entière » de « Mise en service » (rejeu par fil, migration 0068) : dernière mesure réussie (date, étiquette,
// population, verdicts en mots, causes de rupture, première étape qui diffère, sujets), puis l'évolution sur les dernières mesures réussies, chiffres
// seulement. Sans lecture : la page lui passe la lecture (lib/mesure-fil-base.ts lectureMesureFil). Aucune conversation n'est montrée autrement que par
// compte. Rendue seule par lib/mesure-fil.spec.ts.
import type { ReactNode } from 'react';
import { EtatVide, Section, dateParis } from '../lib/affichage.tsx';
import { part, verdictsNonNuls } from '../lib/mesure-fil.ts';
import type { Comptes, ResumeExecution } from '../lib/mesure-fil.ts';
import type { LectureMesureFil } from '../lib/mesure-fil-base.ts';
import { FLUX_EQUIPE } from '../lib/vocabulaire-equipe.ts';
import { MESURE_FIL as F } from '../lib/vocabulaire-simulations.ts';
import { VERDICTS_FIL_BASE } from '../../store/schema-mesure.ts';

const pc = (a: number, n: number): string => part(a, n) ?? F.nonEstimable;
const sujet = (flux: string | null): string => (flux === null ? F.sansSujet : Object.hasOwn(FLUX_EQUIPE, flux) ? FLUX_EQUIPE[flux]! : flux);
const repartition = (c: Comptes): string => verdictsNonNuls(c).map(([v, n]) => `${F.verdicts[v]} ${n}`).join(', ');

// Une paire libellé, valeur (patron de « Passages » : div.compte dans dl.comptes, un compte par cellule de la grille).
function Compte({ libelle, children }: { libelle: string; children: ReactNode }) {
  return <div className="compte"><dt>{libelle}</dt><dd className="nombre">{children}</dd></div>;
}

function Derniere({ r }: { r: ResumeExecution }) {
  return (
    <>
      <p className="caption" data-mesure-fil="derniere">{F.derniere(dateParis(r.fin), r.etiquette)}</p>
      <dl className="comptes" data-mesure-fil="population">
        <Compte libelle={F.population.fils}>{r.fils}</Compte>
        <Compte libelle={F.population.mesure}>{r.mesure}</Compte>
        <Compte libelle={F.population.controle}>{r.controle}</Compte>
        <Compte libelle={F.population.accord}>{r.controle === 0 ? F.nonEstimable : F.accord(r.accords, r.controle, pc(r.accords, r.controle))}</Compte>
      </dl>
      <h3 className="dm-etiquette">{F.verdictsTitre}</h3>
      <div className="tableau-cadre" data-mesure-fil="verdicts">
        <table className="empilable">
          <thead><tr>{F.verdictsColonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{VERDICTS_FIL_BASE.map((v) => (
            <tr key={v} data-verdict={v}>
              <th scope="row" className="cle-code">{F.verdicts[v]}</th>
              <td className="code" data-libelle={F.verdictsColonnes[1]}>{r.verdicts[v]}</td>
              <td className="code" data-libelle={F.verdictsColonnes[2]}>{pc(r.verdicts[v], r.mesure)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      <h3 className="dm-etiquette">{F.causesTitre}</h3>
      <p className="caption secondaire">{F.causesNote}</p>
      {r.causes.length === 0 ? <EtatVide variante="ligne">{F.causesVide}</EtatVide> : (
        <div className="tableau-cadre" data-mesure-fil="causes">
          <table className="empilable">
            <thead><tr>{F.causesColonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{r.causes.map((c) => (
              <tr key={c.cause ?? 'aucune'} data-cause={c.cause ?? 'aucune'}>
                <th scope="row" className="cle-code">{c.cause === null ? F.causeInconnue : F.causes[c.cause]}</th>
                <td className="code" data-libelle={F.causesColonnes[1]}>{c.n}</td>
                <td data-libelle={F.causesColonnes[2]}>{repartition(c.verdicts)}</td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}
      {r.etapes.length > 0 && (
        <>
          <h3 className="dm-etiquette">{F.etapesTitre}</h3>
          <dl className="comptes" data-mesure-fil="etapes">
            {r.etapes.map((e) => <Compte key={e.etape} libelle={F.etape(e.etape)}>{e.n}</Compte>)}
          </dl>
        </>
      )}
      <h3 className="dm-etiquette">{F.sujetsTitre}</h3>
      <div className="tableau-cadre" data-mesure-fil="sujets">
        <table className="empilable">
          <thead><tr>{F.sujetsColonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{r.sujets.map((s) => (
            <tr key={s.flux ?? 'sans'} data-sujet={s.flux ?? 'sans'}>
              <th scope="row" className="cle-code">{sujet(s.flux)}</th>
              <td className="code" data-libelle={F.sujetsColonnes[1]}>{s.n}</td>
              <td className="code" data-libelle={F.sujetsColonnes[2]}>{s.verdicts.vert}</td>
              <td data-libelle={F.sujetsColonnes[3]}>{repartition(s.verdicts)}</td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

function Evolution({ evolution }: { evolution: readonly ResumeExecution[] }) {
  const colonnes = [...F.evolutionTete, ...VERDICTS_FIL_BASE.map((v) => F.verdicts[v])];
  return (
    <>
      <h3 className="dm-etiquette">{F.evolutionTitre}</h3>
      <div className="tableau-cadre" data-mesure-fil="evolution">
        <table className="empilable">
          <thead><tr>{colonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
          <tbody>{evolution.map((r) => (
            <tr key={r.id} data-execution={r.id}>
              <th scope="row" className="cle-code">{r.etiquette}</th>
              <td className="code" data-libelle={colonnes[1]}>{dateParis(r.fin)}</td>
              <td className="code" data-libelle={colonnes[2]}>{r.mesure}</td>
              {VERDICTS_FIL_BASE.map((v) => <td key={v} className="code" data-libelle={F.verdicts[v]}>{r.verdicts[v]}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

export function MesureParFil({ lecture }: { lecture: LectureMesureFil }) {
  return (
    <Section titre={F.titre} id="mes-fil">
      <p className="caption secondaire">{F.note}</p>
      {lecture.etat === 'vide' ? <EtatVide variante="ligne">{F.vide}</EtatVide>
        : lecture.etat === 'indisponible' ? <EtatVide variante="ligne">{F.indisponible}</EtatVide>
          : (
            <div data-mesure-fil="lue">
              <Derniere r={lecture.mesure.derniere} />
              <Evolution evolution={lecture.mesure.evolution} />
            </div>
          )}
    </Section>
  );
}
