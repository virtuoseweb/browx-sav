// Canvas des flux (docs/application.md §3 bis, phase 7, lot L4a) : structure générée depuis core/route/graphe.ts, compteurs de la période
// lus par store/canvas.ts (décisions hors rejeu), un clic sur un nœud ouvre la file filtrée sur son motif ou sa règle. Lecture seule :
// rien n'est éditable dans le canvas ; les garde-fous sont marqués non éditables. Lot L5a : chaque nœud de sortie porte son modèle (version
// active) et le mode de son flux, avec un lien vers /modeles et /reglages, où se font les changements (journalisés).
import Link from 'next/link';
import { compteurs, lireMarcheDesFlux } from '../../../../store/canvas.ts';
import { InterrupteursFlux } from '../../../components/interrupteurs-flux.tsx';
import { basculerFlux } from './commandes-flux.ts';
import { texteDuRefus } from '../reglages/refus-reglage.ts';
import { debutDePeriode } from '../../../../store/tableau.ts';
import { Canvas } from '../../../components/canvas.tsx';
import '../../../components/canvas.css';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { EnTete, Marqueur, Motif } from '../../../lib/affichage.tsx';
import { libelleFlux, libelleReponse } from '../../../lib/libelles.ts';
import { PERIODES_CANVAS, etapesDeLaVue } from '../../../lib/canvas.ts';
import type { PeriodeCanvas, Vue } from '../../../lib/canvas.ts';
import { VUES } from '../../../../store/canvas.ts';
import { FLUX } from '../../../../store/db.ts';
import { modelesEffectifs } from '../../../../store/modeles.ts';
import { reglagesAffiches } from '../../../../store/reglages.ts';
import type { Recherche } from '../../../lib/filtres.ts';

export const metadata = { title: 'Canvas · SAV Brow.X' };

const LIBELLE_PERIODE: Record<PeriodeCanvas, string> = { jour: 'Aujourd\'hui', '7j': '7 jours', '30j': '30 jours' };
const LIBELLE_VUE = (v: Vue) => (v === 'ensemble' ? 'Vue d\'ensemble' : libelleFlux(v));
const seule = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const parmi = <T extends string>(liste: readonly T[], v: string | undefined, defaut: T): T => ((liste as readonly string[]).includes(v ?? '') ? (v as T) : defaut);

export default async function Page({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const r = await searchParams;
  const periode = parmi(PERIODES_CANVAS, seule(r.periode), '7j');
  const vue = parmi(VUES, seule(r.vue), 'ensemble');
  const { db } = base();
  const c = await compteurs(db, debutDePeriode(periode, new Date()));
  const reglages = await reglagesAffiches(db);
  const cfg = {
    modeles: new Map((await modelesEffectifs(db, DOSSIER_MODELES_APP)).map((m) => [m.code as string, m])),
    modes: Object.fromEntries(FLUX.map((f) => [f, reglages[`mode_${f}`]?.effective ?? null])),
    brouillonsOuverts: (reglages.brouillons_ouverts?.effective ?? '').split(',').filter((c) => c !== ''),
  };
  const marche = await lireMarcheDesFlux(db);
  // Retour de l'action : le flux seulement (nom connu de FLUX), jamais une saisie ; la phrase est celle des refus de /reglages.
  const fluxRetour = [seule(r.fait), seule(r.inchange), seule(r.flux)].find((f) => f !== undefined && Object.hasOwn(marche, f));
  const refus = seule(r.refus);
  const message = fluxRetour === undefined ? null : {
    flux: fluxRetour,
    texte: refus !== undefined ? texteDuRefus(refus, null)
      : seule(r.inchange) !== undefined ? `${libelleFlux(fluxRetour)} : rien n'a changé.`
      : `${libelleFlux(fluxRetour)} : ${marche[fluxRetour] === 'arret' ? 'arrêté' : 'remis en marche'}, journalisé.`,
  };
  const horsGraphe = c.horsGraphe.reduce((a, l) => a + l.n, 0);
  const lien = (p: PeriodeCanvas, v: Vue) => `/canvas?vue=${v}&periode=${p}`;
  return (
    <>
      <EnTete titre="Canvas des flux" phrase="Les étapes du routeur dans l'ordre, ce que chacune vérifie et où sort chaque e-mail, avec le nombre de décisions de la période." />
      <div className="canvas-reglage">
        <nav className="onglets" aria-label="Vue">
          {VUES.map((v) => <Link key={v} className="onglet" href={lien(periode, v)} aria-current={v === vue ? 'page' : undefined}>{LIBELLE_VUE(v)}</Link>)}
        </nav>
        <nav className="segmente" aria-label="Période">
          {PERIODES_CANVAS.map((p) => <Link key={p} href={lien(p, vue)} aria-current={p === periode ? 'page' : undefined}>{LIBELLE_PERIODE[p]}</Link>)}
        </nav>
        <p className="canvas-legende caption secondaire">
          <span>{c.total} décision{c.total > 1 ? 's' : ''} hors rejeu, dont {horsGraphe} hors du graphe du routeur.</span>
          {/* Une seule phrase dans un span : du texte nu, enfant direct d'un inline-flex, prendrait le gap comme espace (« ( Modèles ) »). */}
          <span className="canvas-garde">
            <Marqueur famille="etat-clos">garde-fou</Marqueur>
            <span>non éditable ; un nœud de sortie mène à son modèle (<Link className="canvas-lien" href="/modeles">Modèles</Link>) et au mode de son flux (<Link className="canvas-lien" href="/reglages">Réglages</Link>).</span>
          </span>
        </p>
      </div>
      <InterrupteursFlux marche={marche} admin action={basculerFlux} message={message} />
      <Canvas etapes={etapesDeLaVue(vue)} c={c} periode={periode} vue={vue} cfg={cfg} />
      {c.horsGraphe.length > 0 && (
        <section className="section" aria-labelledby="hors-graphe">
          <div className="entete-section">
            <h2 className="display-sm" id="hors-graphe">Hors du graphe du routeur</h2>
          </div>
          <p className="secondaire marge-nulle">Exceptions écrites par le passage ou par l&apos;exécuteur des envois, ou décisions d&apos;une version antérieure du routeur.</p>
          <div className="tableau-cadre">
            <table className="empilable">
              <caption className="masque">Décisions hors du graphe, les plus nombreuses d&apos;abord</caption>
              <thead><tr><th scope="col">Motif</th><th scope="col">Règle</th><th scope="col">Réponse</th><th scope="col" className="nombre">Décisions</th></tr></thead>
              <tbody>
                {c.horsGraphe.map((l) => (
                  <tr key={`${l.route}|${l.codeMessage}|${l.motif}|${l.regle}`}>
                    <td data-libelle="Motif"><span className="identifiant"><Motif motif={l.motif} regle={l.regle} /></span></td>
                    <td data-libelle="Règle"><span className="identifiant">{l.regle}</span></td>
                    <td data-libelle="Réponse" title={l.codeMessage === null ? l.route : `${l.route} · ${l.codeMessage}`}>{libelleReponse(l.route, l.codeMessage)}</td>
                    <td className="nombre" data-libelle="Décisions">{l.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </>
  );
}
