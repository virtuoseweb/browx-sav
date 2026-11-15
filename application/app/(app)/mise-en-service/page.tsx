// Mise en service (Espace Simon) : la mesure des simulations « Le service aurait… » avant d'ouvrir l'envoi seul. Par flux et type de réponse : décisions
// vues, part jugée juste par l'équipe, liste « À corriger » avec liens vers la demande, seuils (100 par flux, 300 pour une écriture externe) et borne 3/n,
// les versions du routeur jamais mélangées. Puis les écarts avec ce que l'équipe a vraiment fait (juge aveugle, store/ecarts.ts) : concordance et justesse
// par flux, type de réponse et règle, écarts fréquents, évolution par version, export Markdown en codes. Lecture seule de la base : aucune écriture ici.
import 'server-only';
import Link from 'next/link';
import { Fragment } from 'react';
import { EnTete, EtatVide, Section, Vide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { MISE_EN_SERVICE as M } from '../../../lib/vocabulaire-simulations.ts';
import { comparaison, miseEnService } from '../../../../store/mesure-simulations.ts';
import type { Comparaison, Comptes, MesureEcarts, MiseEnService } from '../../../../store/mesure-simulations.ts';
import { lireLignesMesure } from '../../../../store/revue-simulations.ts';
import { ECARTS } from '../../../../store/schema-simulations.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Mise en service · SAV Brow.X' };

const pc = (v: number | null): string => (v === null ? M.nonEstimable : `${(100 * v).toFixed(1).replace('.', ',')} %`);
const borne = (c: Comptes): string => (c.borne3n === null ? M.borneAbsente : `${pc(c.borne3n)} (3/${c.jugees})`);
const ECARTS_AFFICHES = ECARTS.filter((e) => e !== 'concordant' && e !== 'non_comparable');

function TableauMiseEnService({ m }: { m: MiseEnService }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable" data-mise-en-service="tableau">
        <thead>
          <tr>{Object.values(M.colonnes).map((c) => <th key={c} scope="col">{c}</th>)}</tr>
        </thead>
        <tbody>
          {m.groupes.map((g) => (
            <Fragment key={g.groupe}>
              <tr data-groupe={g.groupe}>
                <th scope="row" className="cle-code">{g.groupe}</th><td>{M.tous}</td><td className="code">{g.vues}</td><td className="code">{g.jugees}</td><td className="code">{g.justes}</td>
                <td className="code">{g.aCorriger}</td><td className="code">{pc(g.partJuste)}</td><td className="code">{g.seuil}</td><td className="code">{g.resteAVoir}</td><td className="code">{g.resteAJuger}</td><td className="code">{borne(g)}</td>
              </tr>
              {g.types.map((t) => (
                <tr key={`${g.groupe}-${t.type}`} data-type={t.type}>
                  <th scope="row" className="secondaire cle-code">{g.groupe}</th><td className="code">{t.type}</td><td className="code">{t.vues}</td><td className="code">{t.jugees}</td><td className="code">{t.justes}</td>
                  <td className="code">{t.aCorriger}</td><td className="code">{pc(t.partJuste)}</td><td /><td /><td /><td className="code">{borne(t)}</td>
                </tr>
              ))}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Deux tableaux par ventilation (revue UX : 14 colonnes débordaient à 1366 px) : concordance et justesse d'abord, nature des écarts ensuite.
// Le titre est un intertitre aligné à gauche, au-dessus de son tableau ; la clé (code, version) garde sa casse (th.cle-code).
function TableauEcarts({ titre, lignes }: { titre: string; lignes: MesureEcarts[] }) {
  return (
    <>
      <h3 className="dm-etiquette">{M.concordanceTitre(titre)}</h3>
      <div className="tableau-cadre" data-ecarts={titre}>
        <table className="empilable">
          <thead>
            <tr><th scope="col">Clé</th><th scope="col">Lignes jugées</th><th scope="col">Comparables</th><th scope="col">Concordants</th><th scope="col">Concordance</th><th scope="col">Jugées par l’équipe</th><th scope="col">Justes</th><th scope="col">Justesse</th></tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.cle}>
                <th scope="row" className="cle-code">{l.cle}</th><td className="code">{l.lignes}</td><td className="code">{l.comparables}</td><td className="code">{l.concordants}</td><td className="code">{pc(l.tauxConcordance)}</td>
                <td className="code">{l.jugees}</td><td className="code">{l.justes}</td><td className="code">{pc(l.tauxJustesse)}</td>
              </tr>
            ))}
            {lignes.length === 0 && <tr><td colSpan={8}><Vide /></td></tr>}
          </tbody>
        </table>
      </div>
      <h3 className="dm-etiquette">{M.ecartsDetailTitre(titre)}</h3>
      <div className="tableau-cadre" data-ecarts-detail={titre}>
        <table className="empilable">
          <thead>
            <tr><th scope="col">Clé</th>{ECARTS_AFFICHES.map((e) => <th key={e} scope="col">{e}</th>)}<th scope="col">Non comparables</th></tr>
          </thead>
          <tbody>
            {lignes.map((l) => (
              <tr key={l.cle}>
                <th scope="row" className="cle-code">{l.cle}</th>{ECARTS_AFFICHES.map((e) => <td key={e} className="code">{l.parEcart[e]}</td>)}<td className="code">{l.parEcart.non_comparable}</td>
              </tr>
            ))}
            {lignes.length === 0 && <tr><td colSpan={7}><Vide /></td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

const lien = (c: { cible: { genre: string; id: number }; dossierId: number | null }) => (c.dossierId === null ? null : `/dossiers/${c.dossierId}#${c.cible.genre}-${c.cible.id}`);

function Ecarts({ c }: { c: Comparaison }) {
  if (c.total.lignes === 0) return <EtatVide variante="ligne">{M.ecartsVide}</EtatVide>;
  return (
    <>
      <TableauEcarts titre="Total" lignes={[c.total]} />
      <TableauEcarts titre="Par flux" lignes={c.parFlux} />
      <TableauEcarts titre="Par type de réponse" lignes={c.parType} />
      <TableauEcarts titre="Par règle" lignes={c.parRegle} />
      <h3 className="dm-etiquette">{M.frequents}</h3>
      {c.frequents.length === 0 ? <Vide /> : (
        <ul data-ecarts-frequents>
          {c.frequents.map((f) => (
            <li key={`${f.ecart}|${f.type}|${f.regle}`}>
              {f.ecart} : {f.type}, règle {f.regle} : {f.n}{' '}({M.cas}{' '}
              {f.cas.map((x, i) => {
                const h = lien(x);
                return <Fragment key={`${x.cible.genre}-${x.cible.id}`}>{i > 0 && ', '}{h === null ? `${x.cible.genre} ${x.cible.id}` : <Link href={h} className="code">{`n° ${x.dossierId}`}</Link>}</Fragment>;
              })})
            </li>
          ))}
        </ul>
      )}
      <h3 className="dm-etiquette">{M.evolution}</h3>
      <div className="tableau-cadre" data-ecarts="evolution">
        <table className="empilable">
          <thead><tr><th scope="col">Genre</th><th scope="col">Version</th><th scope="col">Décisions vues</th><th scope="col">Comparables</th><th scope="col">Concordants</th><th scope="col">Concordance</th><th scope="col">Jugées par l’équipe</th><th scope="col">Justes</th><th scope="col">Justesse</th></tr></thead>
          <tbody>{c.evolution.map((e) => <tr key={`${e.genre}-${e.version}`}><td>{M.genres[e.genre]}</td><th scope="row" className="cle-code">{e.version}</th><td className="code">{e.vues}</td><td className="code">{e.comparables}</td><td className="code">{e.concordants}</td><td className="code">{pc(e.tauxConcordance)}</td><td className="code">{e.jugees}</td><td className="code">{e.justes}</td><td className="code">{pc(e.tauxJustesse)}</td></tr>)}</tbody>
        </table>
      </div>
    </>
  );
}

export default async function MiseEnService() {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  let lues: Awaited<ReturnType<typeof lireLignesMesure>> | null;
  try {
    lues = await lireLignesMesure(base().db);
  } catch {
    lues = null;
  }
  if (lues === null) return (<><EnTete titre={M.titre} phrase={M.phrase} /><EtatVide>{M.indisponible}</EtatVide></>);
  const m = miseEnService(lues);
  const c = comparaison(lues, m.versions);
  return (
    <>
      <EnTete titre={M.titre} phrase={M.phrase} actions={<a href="/mise-en-service/export" className="bouton bouton-secondaire" data-export="markdown">{M.exporter}</a>} />
      <p className="caption" data-mise-en-service="version">{M.versionCourante(m.versions)}</p>
      <Section titre={M.tableau} id="mes-tableau">
        <TableauMiseEnService m={m} />
        <p className="caption secondaire">{M.seuils}</p>
        {m.autresVersions.length > 0 && (
          <p className="caption secondaire" data-mise-en-service="anciennes">{M.versionsAnterieures} : {m.autresVersions.map((v) => `${M.genres[v.genre]} ${v.version} (${v.vues} vues, ${v.jugees} jugées, ${v.aCorriger} à corriger)`).join(', ')}</p>
        )}
      </Section>
      <Section titre={M.aCorrigerTitre} id="mes-a-corriger">
        {m.aCorriger.length === 0 ? <EtatVide variante="ligne">{M.aCorrigerVide}</EtatVide> : (
          <ul data-mise-en-service="a-corriger">
            {m.aCorriger.map((a) => (
              <li key={`${a.cible.genre}-${a.cible.id}`}>
                {a.dossierId === null ? <Vide /> : <Link href={`/dossiers/${a.dossierId}#${a.cible.genre}-${a.cible.id}`} className="code">{M.voirLaDemande} n°&nbsp;{a.dossierId}</Link>}
                {' '}: {a.groupe}, {a.type}{a.actions.length === 0 ? '' : ` + ${a.actions.join(' + ')}`}, règle {a.regle}{a.rang === null ? '' : `, rang ${a.rang}`}, {M.attendu.toLocaleLowerCase('fr-FR')} {a.attendus.join(' ou ') || M.nonPrecise}
                {a.processusEquipe !== null && <>, {M.equipeA} {a.processusEquipe}</>}{a.ecart !== null && <>, {M.ecartLu} {a.ecart}</>}
                {/* Phrases de l'équipe : cette page d'administration seulement, jamais l'export. */}
                {a.notes.map((n, i) => <p key={i} className="caption secondaire marge-nulle" data-note-equipe>{M.noteEquipe} : « {n} »</p>)}
              </li>
            ))}
          </ul>
        )}
      </Section>
      <Section titre={M.ecartsTitre} id="mes-ecarts">
        <p className="caption secondaire">{M.ecartsNote}</p>
        <Ecarts c={c} />
      </Section>
    </>
  );
}
