// Canvas des flux (docs/application.md §3 bis, phase 7, lot L4a) : structure générée depuis core/route/graphe.ts, compteurs de la période
// lus par store/canvas.ts (décisions hors rejeu), un clic sur un nœud ouvre la file filtrée sur son motif ou sa règle. Lecture seule :
// rien n'est éditable dans le canvas ; les garde-fous sont marqués non éditables. Lot L5a : chaque nœud de sortie porte son modèle (version
// active) et le mode de son flux, avec un lien vers /modeles et /reglages, où se font les changements (journalisés).
// Simon, 2026-11-29 : périmètre (V1 ou bêta) et état de vérification sur chaque vue et chaque nœud (lib/verification.ts, mesure figée de docs/preuves) ;
// dans la vue d'un flux, « Textes de ce flux » ouvre l'éditeur du texte envoyé, le même que /modeles/<code> (mêmes gardes serveur, même journal).
import Link from 'next/link';
import { compteurs, lireMarcheDesFlux } from '../../../../store/canvas.ts';
import { InterrupteursFlux } from '../../../components/interrupteurs-flux.tsx';
import { basculerFlux } from './commandes-flux.ts';
import { texteDuRefus } from '../reglages/refus-reglage.ts';
import { debutDePeriode } from '../../../../store/tableau.ts';
import { Canvas } from '../../../components/canvas.tsx';
import { InformationsDuTexte } from '../../../components/informations-textes.tsx';
import { EditeurModele, EditeurTexte } from '../../../components/editeur-modele.tsx';
import { EtiquettePerimetre } from '../../../components/etiquette-perimetre.tsx';
import figee from '../../../../docs/preuves/validation-scenarios-2026-11-30.json';
import { perimetreFlux } from '../../../lib/perimetre.ts';
import { MOT_VERIFICATION, bilanDuFlux, bilanGeneral, detailVerification, libelleVerification, scenariosParSortie, verificationDuCode } from '../../../lib/verification.ts';
import type { ValidationFigee } from '../../../lib/verification.ts';
import { NOM_MODELE, decouperBloc, descriptionValeur, estCodeEquipe, libelleVariable, marqueursDuTexte, objetDe, segmentsDe } from '../../../lib/modeles.ts';
import { CATALOGUE_EQUIPE, REPONSES_TYPES } from '../../../lib/vocabulaire-equipe.ts';
import { dateFigee } from '../../../lib/preuves.ts';
import { VARIABLES_PERMISES, empreinteModele, estCodeModele, estCodeNouveau, estCodeTicket } from '../../../../core/modeles.ts';
import type { CodeModele } from '../../../../core/modeles.ts';
import { REPONSES_RETIREES } from '../../../../core/valeurs.ts';
import { contenuActif } from '../../../../store/modeles.ts';
import { listerReponses } from '../../../../store/reponses-equipe.ts';
import { lireLignesValeurs } from '../../../../store/valeurs-lecture.ts';
import '../modeles/modeles.css';
import '../reglages/reglages.css';
import '../../../components/canvas.css';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { DOSSIER_MODELES_APP } from '../../../lib/dossier-modeles.ts';
import { EnTete, Marqueur, Motif } from '../../../lib/affichage.tsx';
import { libelleFlux, libelleReponse } from '../../../lib/libelles.ts';
import { PERIODES_CANVAS, TICKETS_DU_FLUX, TYPES_DE_TEXTE, etapesDeLaVue, lienTexteCanvas, origineCanvas, typeDeTexte } from '../../../lib/canvas.ts';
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
const mesure: ValidationFigee = figee;
const PAR_SORTIE = scenariosParSortie(mesure);
const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

// Bilan de la vue en une phrase : ce que la mesure figée dit du flux (ou de tout le routeur), jamais plus.
function phraseBilan(vue: Vue): string {
  if (vue === 'ensemble') {
    const b = bilanGeneral(mesure);
    return `${pluriel(b.scenarios, 'scénario')} rejoués avec les vrais modèles : ${b.concordants} obtiennent la route attendue${b.ecarts.length > 0 ? `, ${b.ecarts.length} en écart (${b.ecarts.join(', ')})` : ''}.`;
  }
  const b = bilanDuFlux(vue, mesure);
  const tort = b.entresATort.length > 0 ? ` ${pluriel(b.entresATort.length, 'scénario')} destiné${b.entresATort.length > 1 ? 's' : ''} à l'équipe ${b.entresATort.length > 1 ? 'entrent' : 'entre'} à tort dans ce flux (${b.entresATort.join(', ')}).` : '';
  if (b.attendus === 0) return `Aucun scénario de la mesure n'est attendu dans ce flux : non vérifié.${tort}`;
  return `${pluriel(b.attendus, 'scénario')} attendu${b.attendus > 1 ? 's' : ''} dans ce flux : ${b.concordants} obtiennent la route attendue${b.ecarts.length > 0 ? `, ${b.ecarts.length} en écart (${b.ecarts.join(', ')})` : ''}.${tort}`;
}

// Éditeur du texte ouvert (`?texte=<code>`) : les mêmes données que /modeles/<code> (texte en vigueur, empreinte vue, informations proposées, valeurs
// sans ligne). null : le texte ne s'édite pas ici (ticket, texte illisible, réponse retirée), il garde le lien vers sa page.
// Ticket Futurlog (texte au prestataire) : l'éditeur complet de l'administration, comme sur sa page.
async function editeurDe(code: CodeModele) {
  if (estCodeTicket(code)) {
    const actif = await contenuActif(base().db, code, DOSSIER_MODELES_APP);
    return { ticket: true as const, contenu: actif, attendue: empreinteModele(actif) };
  }
  if (!estCodeEquipe(code) || Object.hasOwn(REPONSES_RETIREES, code)) return null;
  const { db } = base();
  const actif = await contenuActif(db, code, DOSSIER_MODELES_APP);
  const bloc = decouperBloc(actif);
  if (bloc === null) return null;
  const [lignes, reponses] = await Promise.all([lireLignesValeurs(db).catch(() => []), listerReponses(db)]);
  const avecLigne = new Set(lignes.map((l) => l.cle));
  return {
    ticket: false as const,
    corps: bloc.corps,
    attendue: empreinteModele(actif),
    objet: objetDe(actif),
    variables: VARIABLES_PERMISES[code].filter((v) => (v !== 'lien_portail' || bloc.corps.includes('{lien_portail}')) && !(code === 'T3' && v === 'numero_commande')),
    valeurs: marqueursDuTexte(bloc.corps).filter((nom) => !avecLigne.has(nom)).map((nom) => ({ nom, description: descriptionValeur(code, nom) })),
    depart: reponses.map((x) => ({ id: x.id, titre: x.titre, texte: x.texte })),
  };
}

const parmi = <T extends string>(liste: readonly T[], v: string | undefined, defaut: T): T => ((liste as readonly string[]).includes(v ?? '') ? (v as T) : defaut);

export default async function Page({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const r = await searchParams;
  const periode = parmi(PERIODES_CANVAS, seule(r.periode), '7j');
  const vue = parmi(VUES, seule(r.vue), 'ensemble');
  const { db } = base();
  const c = await compteurs(db, debutDePeriode(periode, new Date()));
  const reglages = await reglagesAffiches(db);
  const etapes = etapesDeLaVue(vue);
  // Textes de la vue d'un flux : les codes de ses nœuds, dans l'ordre du routeur ; un seul éditeur ouvert à la fois (`?texte=`).
  const codes: string[] = vue === 'ensemble' ? [] : [...new Set(etapes.flatMap((e) => e.noeuds.flatMap((n) => n.sorties.map((s) => s.code))).filter((x): x is NonNullable<typeof x> => x !== null)), ...(TICKETS_DU_FLUX[vue] ?? [])];
  const ouvert = codes.find((x) => x === seule(r.texte) && estCodeModele(x)) as CodeModele | undefined;
  const editeur = ouvert === undefined ? null : await editeurDe(ouvert);
  const retourTexte = ouvert === undefined ? null : seule(r.enregistre) !== undefined ? (estCodeTicket(ouvert) ? 'Enregistré. Les prochains tickets utilisent ce texte.' : estCodeNouveau(ouvert) ? CATALOGUE_EQUIPE.enregistre : REPONSES_TYPES.enregistre)
    : seule(r.identique) !== undefined ? REPONSES_TYPES.identique : null;
  const tousModeles = new Map((await modelesEffectifs(db, DOSSIER_MODELES_APP)).map((m) => [m.code as string, m]));
  const cfg = {
    verification: PAR_SORTIE,
    lienTexte: (code: string) => lienTexteCanvas(vue, periode, code),
    modeles: tousModeles,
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
          {VUES.map((v) => (
            <Link key={v} className="onglet canvas-onglet" href={lien(periode, v)} aria-current={v === vue ? 'page' : undefined}>
              {LIBELLE_VUE(v)}{v !== 'ensemble' && <EtiquettePerimetre perimetre={perimetreFlux(v)} variante="compacte" />}
            </Link>
          ))}
        </nav>
        <nav className="segmente" aria-label="Période">
          {PERIODES_CANVAS.map((p) => <Link key={p} href={lien(p, vue)} aria-current={p === periode ? 'page' : undefined}>{LIBELLE_PERIODE[p]}</Link>)}
        </nav>
        <p className="canvas-legende caption secondaire">
          <span>{c.total} décision{c.total > 1 ? 's' : ''} hors rejeu, dont {horsGraphe} hors du graphe du routeur.</span>
          {/* Une seule phrase dans un span : du texte nu, enfant direct d'un inline-flex, prendrait le gap comme espace (« ( Modèles ) »). */}
          <span className="canvas-garde">
            <Marqueur famille="etat-clos">garde-fou</Marqueur>
            <span>non éditable ; un nœud de sortie mène au texte de son modèle{vue === 'ensemble' ? <> (<Link className="canvas-lien" href="/modeles">Modèles</Link>)</> : ', modifiable dans « Textes de ce flux »,'} et au mode de son flux (<Link className="canvas-lien" href="/reglages">Réglages</Link>).</span>
          </span>
        </p>
      </div>
      <section className="carte canvas-bilan" aria-label="Périmètre et vérification" data-bilan={vue}>
        <p className="canvas-bilan-tete marge-nulle">
          {vue !== 'ensemble' && <EtiquettePerimetre perimetre={perimetreFlux(vue)} />}
          <span>{phraseBilan(vue)}</span>
        </p>
        <p className="canvas-legende caption secondaire">
          <span>Sur chaque nœud :</span>
          <Marqueur famille={MOT_VERIFICATION.verifie.famille}>{MOT_VERIFICATION.verifie.mot}</Marqueur><span>la route attendue est obtenue ;</span>
          <Marqueur famille={MOT_VERIFICATION.ecart.famille}>{MOT_VERIFICATION.ecart.mot}</Marqueur><span>une autre route est obtenue ;</span>
          <Marqueur famille={MOT_VERIFICATION.non_verifie.famille}>{MOT_VERIFICATION.non_verifie.mot}</Marqueur><span>aucun scénario ne passe par là.</span>
        </p>
        <p className="caption secondaire marge-nulle">Mesure figée du {dateFigee(mesure.date)} : scénarios écrits d&apos;après les procédures, lus par les vrais modèles ({mesure.modeles.A}), route comparée à la route attendue. Le texte envoyé n&apos;est pas mesuré ici.</p>
      </section>
      <InterrupteursFlux marche={marche} admin action={basculerFlux} message={message} />
      {codes.length > 0 && (
        <section className="section" aria-labelledby="textes-du-flux">
          <div className="entete-section">
            <h2 className="display-sm" id="textes-du-flux">Textes de ce flux</h2>
          </div>
          <p className="secondaire marge-nulle">Les réponses que ce flux peut envoyer aux clientes{(TICKETS_DU_FLUX[vue] ?? []).length > 0 ? ', puis ses tickets et relances à Futurlog' : ''}. Un texte modifié ici vaut pour les prochaines réponses ; chaque changement est journalisé et réversible depuis sa page.</p>
          {TYPES_DE_TEXTE.filter((t) => codes.some((x) => typeDeTexte(x) === t.cle)).map((t) => (
            <div key={t.cle} className="canvas-groupe" data-type-textes={t.cle}>
              <h3 className="canvas-textes-titre">{t.titre} <span className="secondaire">{codes.filter((x) => typeDeTexte(x) === t.cle).length}</span></h3>
              <ul className="canvas-textes">
            {codes.filter((x) => typeDeTexte(x) === t.cle).map((code) => {
              const m = cfg.modeles.get(code);
              const v = verificationDuCode(code, mesure);
              const estOuvert = code === ouvert;
              return (
                <li key={code} id={`texte-${code}`} className="carte canvas-texte" data-texte={code} data-type={t.cle} data-ouvert={estOuvert ? 'oui' : undefined}>
                  <div className="canvas-texte-tete">
                    <span className="canvas-noeud-titre">{NOM_MODELE[code] ?? code}</span>
                    <span className="caption secondaire"><span className="code">{code}</span> · {m?.version ? `version ${m.version.rang}` : 'texte d\'origine'}</span>
                    <Marqueur famille={t.famille} titre={t.cle === 'reponse' ? 'Texte envoyé à la cliente.' : 'Texte envoyé au prestataire Futurlog, pas à une cliente : la mesure des routes ne le concerne pas.'}>{t.marqueur}</Marqueur>
                    {t.cle === 'reponse' && <Marqueur famille={MOT_VERIFICATION[v.etat].famille} titre={detailVerification(v)}>{libelleVerification(v)}</Marqueur>}
                    <span className="canvas-texte-actions">
                      {estOuvert
                        ? <Link className="bouton bouton-secondaire" href={lien(periode, vue)} scroll={false}>Fermer</Link>
                        : <Link className="bouton bouton-secondaire" href={lienTexteCanvas(vue, periode, code)} data-modifier={code}>Modifier le texte</Link>}
                      <Link className="canvas-lien caption" href={`/modeles/${code}`}>Historique et détails</Link>
                    </span>
                  </div>
                  {estOuvert && editeur === null && <p className="rg-message etat-attention marge-nulle">Ce texte ne se modifie pas ici : ouvrez sa page (« Historique et détails »).</p>}
                  {estOuvert && editeur !== null && editeur.ticket && (
                    <div className="canvas-texte-editeur">
                      {retourTexte !== null && <p className="rg-message md-fait marge-nulle" role="status" data-retour="">{retourTexte}</p>}
                      <EditeurModele key={editeur.attendue} code={code} contenu={editeur.contenu} attendue={editeur.attendue} origine={origineCanvas(vue, periode)} />
                      <InformationsDuTexte code={code as CodeModele} />
                    </div>
                  )}
                  {estOuvert && editeur !== null && !editeur.ticket && (
                    <div className="canvas-texte-editeur">
                      <div className="rt-objet">
                        <span className="rt-etiquette">{REPONSES_TYPES.objet}</span>
                        <p className="marge-nulle">{editeur.objet === null ? <span className="secondaire">{REPONSES_TYPES.objetConversation}</span>
                          : segmentsDe(editeur.objet).map((x, i) => ('variable' in x ? <span key={i} className="rt-variable">{libelleVariable(x.variable)}</span> : 'marqueur' in x ? <span key={i} className="rt-a-renseigner">{x.marqueur.replace(/_/g, ' ')}</span> : <span key={i}>{x.texte}</span>))}</p>
                      </div>
                      <EditeurTexte key={editeur.attendue} code={code} corps={editeur.corps} attendue={editeur.attendue} variables={editeur.variables} retour={retourTexte}
                        valeurs={editeur.valeurs} depart={editeur.depart} permises={VARIABLES_PERMISES[code as CodeModele]} origine={origineCanvas(vue, periode)} />
                      <InformationsDuTexte code={code as CodeModele} />
                    </div>
                  )}
                </li>
              );
            })}
              </ul>
            </div>
          ))}
        </section>
      )}
      <Canvas etapes={etapes} c={c} periode={periode} vue={vue} cfg={cfg} />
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
