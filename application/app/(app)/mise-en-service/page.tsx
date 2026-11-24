// Mise en service (Espace Simon) : la mesure des simulations « Le service aurait… » avant d'ouvrir l'envoi seul. Par flux et type de réponse : décisions
// vues, part jugée juste par l'équipe, liste « À corriger » avec liens vers la demande, seuils (100 par flux, 300 pour une écriture externe) et borne 3/n,
// les versions du routeur jamais mélangées. Puis les écarts avec ce que l'équipe a vraiment fait (juge aveugle, store/ecarts.ts) : concordance et justesse
// par flux, type de réponse et règle, écarts fréquents, évolution par version, export Markdown en codes. Lecture seule de la base : aucune écriture ici.
// En tête, la mesure par conversation entière (rejeu par fil, migration 0068 : components/mesure-fil.tsx, lib/mesure-fil-base.ts), comptes seulement.
import 'server-only';
import Link from 'next/link';
import { Fragment } from 'react';
import type { ReactNode } from 'react';
import { EnTete, EtatVide, Section, Vide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { MISE_EN_SERVICE as M } from '../../../lib/vocabulaire-simulations.ts';
import { comparaison, fiabiliteJuge, miseEnService, versionJugeCourante } from '../../../../store/mesure-simulations.ts';
import { etatPartJuste, graviteParType, mesureDuSite, sortiesException } from '../../../../store/mesure-juge.ts';
import { lireBilanSimule, lirePremiersArrets } from '../../../lib/simule-base.ts';
import { cleLue, conclusionsDesLignes } from '../../../lib/conclusions-ombre.ts'; // cleLue : « · » entre les champs, point de coupure en vue étroite
import type { Conclusions, GroupeConclusion } from '../../../lib/conclusions-ombre.ts';
import type { BilanParcours } from '../../../lib/simule.ts';
import { RAISONS_SIMULEES, raisonSimulee } from '../../../lib/vocabulaire-categories.ts';
import type { Comparaison, Comptes, MesureEcarts, MiseEnService } from '../../../../store/mesure-simulations.ts';
import { lireLignesMesure } from '../../../../store/revue-simulations.ts';
import { ECARTS } from '../../../../store/schema-simulations.ts';
import { MesureParFil } from '../../../components/mesure-fil.tsx';
import { lectureMesureFil } from '../../../lib/mesure-fil-base.ts';
import type { LectureMesureFil } from '../../../lib/mesure-fil-base.ts';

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

type Lues = Awaited<ReturnType<typeof lireLignesMesure>>;
const nb = (v: number, mesure: boolean): string => (mesure ? String(v) : M.pasEncoreMesure);
// Part juste : « sans objet » quand des lignes sont jugées mais aucune n'entre au compte (toutes laissées ou non comparables), « pas encore mesuré » sans ligne jugée.
const partJuste = (t: Parameters<typeof etatPartJuste>[0]): string => { const e = etatPartJuste(t); return e === 'sans_objet' ? M.sansObjet : e === 'pas_encore_mesure' ? M.pasEncoreMesure : pc(e); };

// Cellules d'une ligne de tableau empilable : chacune porte le libellé de sa colonne (data-libelle), lu en vue étroite ; la colonne 0 est l'en-tête de ligne.
function cellules(colonnes: readonly string[], valeurs: readonly ReactNode[], texte: readonly number[] = []) {
  return valeurs.map((v, i) => <td key={colonnes[i + 1]} data-libelle={colonnes[i + 1]} className={texte.includes(i) ? undefined : 'code'}>{v}</td>);
}

// Juge v2 (H12 e, lot J3) : gravité par type, fiabilité, sorties d'exception ; sans concordance v2, chaque chiffre dit « pas encore mesuré ».
function Juge({ lues, versions, arrets }: { lues: Lues; versions: MiseEnService['versions']; arrets: ReadonlyMap<number, string> | null }) {
  const vj = versionJugeCourante(lues);
  const f = fiabiliteJuge(lues, vj);
  const mesure = vj !== null;
  const sites = sortiesException(lues, versions, vj, arrets ?? new Map());
  return (
    <>
      <Section titre={M.graviteTitre} id="mes-gravite">
        <p className="caption secondaire" data-juge="version">{M.graviteNote(vj)}</p>
        {!mesure ? <EtatVide variante="ligne">{M.graviteVide}</EtatVide> : (
          <div className="tableau-cadre" data-juge="gravite">
            <table className="empilable">
              <thead><tr>{M.graviteColonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
              <tbody>{graviteParType(lues, versions, vj).map((t) => (
                <tr key={t.type}><th scope="row" className="cle-code">{t.type}</th>{cellules(M.graviteColonnes, [t.jugees, t.meme, t.compatible, t.benignes, t.aRevoir, t.gravesSoupconnees,
                  t.gravesConfirmees, t.gravesInfirmees, t.automatisables, t.justifiees, t.nonComparables, partJuste(t)])}</tr>
              ))}</tbody>
            </table>
          </div>
        )}
      </Section>
      <Section titre={M.fiabiliteTitre} id="mes-fiabilite">
        <p className="caption secondaire">{M.fiabiliteRegle}</p>
        <dl className="comptes" data-juge="fiabilite">
          <dt>{M.fiabiliteLignes.couples}</dt><dd className="code">{nb(f.couples, mesure)}</dd>
          <dt>{M.fiabiliteLignes.accords}</dt><dd className="code">{nb(f.accords, mesure)}</dd>
          <dt>{M.fiabiliteLignes.accord}</dt><dd className="code">{f.accord === null ? M.pasEncoreMesure : pc(f.accord)}</dd>
          <dt>{M.fiabiliteLignes.fauxJustes}</dt><dd className="code">{nb(f.fauxJustes, mesure)}</dd>
          <dt>{M.fiabiliteLignes.fauxGraves}</dt><dd className="code">{nb(f.fauxGraves, mesure)}</dd>
          <dt>{M.fiabiliteLignes.utilisable}</dt><dd>{!mesure ? M.pasEncoreMesure : f.utilisable ? M.fiabiliteOui : M.fiabiliteNon(f.manque ?? 'couples')}</dd>
        </dl>
      </Section>
      <Section titre={M.sortiesTitre} id="mes-sorties">
        <p className="caption secondaire" data-juge="ne-permet-pas">{M.nePermetPas}</p>
        {sites.length === 0 ? <EtatVide variante="ligne">{M.sortiesVide}</EtatVide> : (
          <div className="tableau-cadre" data-juge="sorties">
            <table className="empilable">
              <thead><tr>{M.sortiesColonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
              <tbody>{sites.map((x) => {
                // Un site sans ligne jugée par la version courante : « pas encore mesuré », jamais un zéro (Jugées seule dit 0).
                const site = mesureDuSite(x, vj);
                return (
                  <tr key={`${x.motif}|${x.regle}`}><th scope="row" className="cle-code">{x.motif} · {x.regle}</th>{cellules(M.sortiesColonnes, [x.noeud?.id ?? M.horsGraphe,
                    RAISONS_SIMULEES[raisonSimulee(x.motif, 'exception', 'exception')], x.demandes, x.etapes, arrets === null ? M.pasEncoreMesure : x.premierArret, x.justes, x.aCorriger,
                    nb(x.jugees, mesure), nb(x.automatisables, site), nb(x.justifiees, site), nb(x.nonComparables, site),
                    site ? x.codesEquipe.map((c) => `${c.code} ${c.n}`).join(', ') : M.pasEncoreMesure], [1])}</tr>
                );
              })}</tbody>
            </table>
          </div>
        )}
      </Section>
    </>
  );
}

// Conclusions (JUGE-CONCLUSIONS) : six listes puis la liste de travail ; les exemples renvoient à la demande, comme « À corriger ».
function Exemples({ g }: { g: GroupeConclusion }) {
  return <span>{g.exemples.map((x, i) => {
    const h = lien(x);
    return <Fragment key={`${x.cible.genre}-${x.cible.id}`}>{i > 0 && ', '}{h === null ? `${x.cible.genre} ${x.cible.id}` : <Link href={h} className="code">{`n° ${x.dossierId}`}</Link>}</Fragment>;
  })}</span>;
}
function ListeConclusion({ id, titre, groupes: gs, mesure }: { id: string; titre: string; groupes: readonly GroupeConclusion[]; mesure: boolean }) {
  return (
    <>
      <h3 className="dm-etiquette">{titre}</h3>
      {gs.length === 0 ? <p className="caption secondaire" data-conclusions-vide={id}>{mesure ? M.conclusionsAucunDe(id) : M.pasEncoreMesure}</p> : (
        <div className="tableau-cadre" data-conclusions={id}>
          <table className="empilable">
            <thead><tr>{M.conclusionsColonnes.map((c) => <th key={c} scope="col">{c}</th>)}</tr></thead>
            <tbody>{gs.map((g) => <tr key={g.cle}><th scope="row" className="cle-code">{cleLue(g.cle)}</th>{cellules(M.conclusionsColonnes, [g.demandes, g.etapes, <Exemples key="e" g={g} />])}</tr>)}</tbody>
          </table>
        </div>
      )}
    </>
  );
}
function ConclusionsOmbre({ c }: { c: Conclusions }) {
  return (
    <Section titre={M.conclusionsTitre} id="mes-conclusions">
      <p className="caption secondaire">{M.conclusionsNote}</p>
      {!c.mesure && <EtatVide variante="ligne">{M.conclusionsVide}</EtatVide>}
      <ListeConclusion id="modeles-manquants" titre={M.conclusionsListes.modelesManquants} groupes={c.modelesManquants} mesure={c.mesure} />
      <ListeConclusion id="modeles-non-choisis" titre={M.conclusionsListes.modelesNonChoisis} groupes={c.modelesNonChoisis} mesure={c.mesure} />
      <ListeConclusion id="entrees-manquantes" titre={M.conclusionsListes.entreesManquantes} groupes={c.entreesManquantes} mesure={c.mesure} />
      <ListeConclusion id="valeurs" titre={M.conclusionsListes.valeursARenseigner} groupes={c.valeursARenseigner} mesure />
      <ListeConclusion id="lectures-incertaines" titre={M.conclusionsListes.lecturesIncertaines} groupes={c.lecturesIncertaines} mesure />
      <ListeConclusion id="divergences" titre={M.conclusionsListes.divergences} groupes={c.divergences} mesure={c.mesure} />
      <h3 className="dm-etiquette">{M.travailTitre}</h3>
      {c.travail.length === 0 ? <EtatVide variante="ligne">{c.mesure ? M.travailVide : M.conclusionsVide}</EtatVide> : (
        <div className="tableau-cadre" data-conclusions="travail">
          <table className="empilable">
            <thead><tr>{M.travailColonnes.map((t) => <th key={t} scope="col">{t}</th>)}</tr></thead>
            <tbody>{c.travail.map((t) => (
              <tr key={`${t.action}|${t.cle}`} data-action={t.action}><th scope="row" className="cle-code">{t.action}</th>{cellules(M.travailColonnes, [cleLue(t.cle), t.demandes, t.etapes, <Exemples key="e" g={t} />, t.preuve], [0, 4])}</tr>
            ))}</tbody>
          </table>
        </div>
      )}
    </Section>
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
  // Mesure par conversation entière (rejeu par fil) : lecture à part, jamais levée (table absente ou vide : état vide).
  const parFil: LectureMesureFil = await lectureMesureFil(base().db);
  if (lues === null) return (<><EnTete titre={M.titre} phrase={M.phrase} /><EtatVide>{M.indisponible}</EtatVide><MesureParFil lecture={parFil} /></>);
  const m = miseEnService(lues);
  const c = comparaison(lues, m.versions);
  const arrets = await lirePremiersArrets(base().db).catch(() => null);
  const bilan: BilanParcours | null = await lireBilanSimule(base().db, null).catch(() => null);
  return (
    <>
      <EnTete titre={M.titre} phrase={M.phrase} actions={<a href="/mise-en-service/export" className="bouton bouton-secondaire" data-export="markdown">{M.exporter}</a>} />
      <p className="caption" data-mise-en-service="version">{M.versionCourante(m.versions)}</p>
      <MesureParFil lecture={parFil} />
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
      <Juge lues={lues} versions={m.versions} arrets={arrets} />
      {bilan === null ? <Section titre={M.conclusionsTitre} id="mes-conclusions"><EtatVide variante="ligne">{M.indisponible}</EtatVide></Section>
        : <ConclusionsOmbre c={conclusionsDesLignes(lues, bilan)} />}
    </>
  );
}
