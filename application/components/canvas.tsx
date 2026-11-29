// Canvas des flux (docs/application.md §3 bis, docs/design.md §7 « Nœud du canvas ») : une bande par étape du routeur, dans l'ordre,
// reliées par un rail ; dans chaque bande, les nœuds (condition, sortie, compteur), groupés par branche. Composant serveur, sans
// bibliothèque : HTML et CSS. Les compteurs viennent de store/canvas.ts, la structure de core/route/graphe.ts. Lot L5a : chaque nœud de
// sortie qui porte un code de message affiche son modèle (version active en base, ou fichier) et le mode de son flux, avec un lien vers
// /modeles et /reglages. Simon, 2026-11-29 : chaque nœud porte son périmètre (V1 ou bêta, lib/perimetre.ts, d'après ses flux) et son état de
// vérification (lib/verification.ts, mesure figée de docs/preuves) ; dans la vue d'un flux, le lien du modèle ouvre l'éditeur du texte sous le canvas.
import Link from 'next/link';
import type { Noeud, SortieGraphe } from '../../core/route/graphe.ts';
import { cleDeSortie } from '../../core/route/graphe.ts';
import { brouillonFerme } from '../../core/route/types.ts';
import type { Compteurs } from '../../store/canvas.ts';
import { fluxDuNoeud } from '../../store/canvas.ts';
import { fluxDeDecision } from '../../store/db.ts';
import type { ModeleEffectif } from '../../store/modeles.ts';
import { Marqueur, familleMode } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { filtreDuNoeud, libelleSortie, lienFile } from '../lib/canvas.ts';
import { libelleMotif, libelleReponse, minusculeInitiale } from '../lib/libelles.ts';
import { perimetreFlux } from '../lib/perimetre.ts';
import { MOT_VERIFICATION, detailVerification, libelleVerification, verificationDuNoeud } from '../lib/verification.ts';
import type { ParSortie } from '../lib/verification.ts';
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';
import type { EtapeVue, PeriodeCanvas, Vue } from '../lib/canvas.ts';

const nombre = new Intl.NumberFormat('fr-FR');

const LIBELLE_GARDE: Record<NonNullable<Noeud['gardeFou']>, string> = {
  veto: 'veto', doublon: 'doublon', preuve: 'preuve', idempotence: 'idempotence', fenetre: 'fenêtre d\'envoi', liste_fermee: 'liste fermée',
};

const LIBELLE_BRANCHE: Record<NonNullable<Noeud['branche']>, string> = {
  suivi_colis: 'Suivi de colis', livre_non_recu: 'Livré non reçu', retractation: 'Rétractation', erreur_preparation: 'Erreur de produit',
  annulation: 'Annulation ou modification', t9: 'Demande de précision', dossier_f2: 'Dossier erreur de produit', dossier_f3: 'Dossier livré non reçu',
  produit_defectueux: 'Produit défectueux', partenariat: 'Partenariat',
};

// Type du nœud (docs/design.md §7) : action quand une sortie agit (message ou pièces), sinon condition.
const estAction = (n: Noeud) => n.sorties.some((s) => s.code !== null || (s.route !== 'exception' && s.route !== 'aucune_action'));

function famille(s: SortieGraphe): Famille {
  if (s.route === 'exception') return 'etat-attention';
  if (s.route === 'aucune_action') return 'etat-clos';
  return 'etat-envoi';
}

// Sortie d'un nœud : la réponse en clair (« Modèle T1 », « Exception »), la route brute en infobulle.
function Sortie({ s, cfg }: { s: SortieGraphe; cfg: Configuration }) {
  return (
    <span className="canvas-sortie">
      <Marqueur famille={famille(s)} titre={s.code === null ? s.route : `${s.route} · ${s.code}`}>{libelleReponse(s.route, s.code)}</Marqueur>
      {s.code !== null && brouillonFerme(s.code, cfg.brouillonsOuverts) && <Marqueur famille="etat-ombre">brouillon fermé</Marqueur>}
    </span>
  );
}

// Modèles et modes affichés sur les nœuds de sortie : version active de chaque code, mode effectif de chaque flux (null : illisible).
export interface Configuration {
  modeles: ReadonlyMap<string, ModeleEffectif>;
  modes: Readonly<Record<string, string | null>>;
  brouillonsOuverts: readonly string[]; // codes de T19 à T22 ouverts (réglage `brouillons_ouverts`) ; vide : tous fermés
  verification: ParSortie; // scénarios de la mesure figée, par sortie du graphe
  lienTexte: (code: string) => string; // où s'édite le texte d'un modèle : l'éditeur de la vue du flux, sinon /modeles/<code>
}

// Périmètre et vérification d'un nœud. Périmètre : celui de ses flux (un nœud commun, sans flux, n'en porte pas). Toujours affichés ici : le canvas
// est l'espace de Simon, pas un écran de l'équipe (les étiquettes des écrans de l'équipe restent commandées par DEMO_PERIMETRE).
function EtatDuNoeud({ n, cfg }: { n: Noeud; cfg: Configuration }) {
  const v = verificationDuNoeud(n, cfg.verification);
  const perimetres = [...new Set(fluxDuNoeud(n).map(perimetreFlux))].sort().reverse(); // v1 avant bêta
  return (
    <span className="canvas-etat" data-verification={v.etat}>
      {perimetres.map((p) => <EtiquettePerimetre key={p} perimetre={p} variante="compacte" />)}
      <Marqueur famille={MOT_VERIFICATION[v.etat].famille} titre={detailVerification(v)}>{libelleVerification(v)}</Marqueur>
    </span>
  );
}

function ModelesDuNoeud({ n, cfg }: { n: Noeud; cfg: Configuration }) {
  const codes = [...new Map(n.sorties.filter((s) => s.code !== null).map((s) => [s.code!, s])).values()];
  if (codes.length === 0) return null;
  return (
    <ul className="canvas-modeles">
      {codes.map((s) => {
        const m = cfg.modeles.get(s.code!);
        const flux = fluxDeDecision({ route: s.route, codeMessage: s.code });
        const mode = flux === null ? undefined : cfg.modes[flux];
        return (
          <li key={s.code} className="canvas-modele" data-modele={s.code}>
            <Link className="canvas-lien caption" href={cfg.lienTexte(s.code!)}>
              modèle <span className="code">{s.code}</span> · {m?.version ? `version ${m.version.rang}` : 'fichier'}
            </Link>
            {flux !== null && (
              <Link className="canvas-lien caption" href="/reglages" data-flux={flux}>
                <span className="code">{flux}</span> <Marqueur famille={familleMode(mode)}>{mode ?? 'illisible'}</Marqueur>
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

// Motif d'un nœud à une sortie : la phrase au premier rang, le code au second (docs/design.md §3 : mono pour la couche technique).
function MotifEnClair({ motif }: { motif: string }) {
  const clair = libelleMotif(motif);
  return (
    <span className="canvas-motif">
      {clair !== null && <span className="canvas-coupe">{clair}</span>}
      <span className="code secondaire canvas-coupe">{motif}</span>
    </span>
  );
}

function NoeudCarte({ n, c, periode, cfg }: { n: Noeud; c: Compteurs; periode: PeriodeCanvas; cfg: Configuration }) {
  const total = c.parNoeud.get(n.id) ?? 0;
  const filtre = filtreDuNoeud(n);
  const motifs = [...new Set(n.sorties.map((s) => s.motif))];
  const tete = (
    <>
      <span className="canvas-noeud-type caption-mono">{estAction(n) ? 'action' : 'condition'}</span>
      <span className="canvas-compteur" aria-label={`${total} décisions`}>{nombre.format(total)}</span>
    </>
  );
  return (
    <li className={`canvas-noeud${total > 0 ? ' canvas-noeud-parcouru' : ''}`} id={`noeud-${n.id}`}>
      <div className="canvas-noeud-tete">{tete}</div>
      <EtatDuNoeud n={n} cfg={cfg} />
      {filtre === null ? (
        <span className="canvas-noeud-titre">{n.condition}</span>
      ) : (
        <Link className="canvas-noeud-titre canvas-lien" href={lienFile(filtre, periode)}>{n.condition}</Link>
      )}
      <Sortie s={n.sorties[0]!} cfg={cfg} />
      {n.sorties.length === 1 ? (
        <MotifEnClair motif={n.sorties[0]!.motif} />
      ) : (
        <SortiesMultiples n={n} c={c} periode={periode} parMotif={motifs.length > 1} />
      )}
      <ModelesDuNoeud n={n} cfg={cfg} />
      {n.aussi !== undefined && <span className="caption secondaire">Aussi : {n.aussi}</span>}
      {n.gardeFou !== undefined && (
        <span className="canvas-garde"><Marqueur famille="etat-clos">garde-fou · {LIBELLE_GARDE[n.gardeFou]}</Marqueur><span className="caption secondaire">non éditable</span></span>
      )}
    </li>
  );
}

// Sorties d'un nœud à plusieurs clés (familles, signaux, règles de T9) : celles qui ont des décisions d'abord, les autres repliées.
function SortiesMultiples({ n, c, periode, parMotif }: { n: Noeud; c: Compteurs; periode: PeriodeCanvas; parMotif: boolean }) {
  const lignes = n.sorties.map((s) => ({ s, k: c.parSortie.get(cleDeSortie(s)) ?? 0 }));
  const actives = lignes.filter((l) => l.k > 0);
  const vides = lignes.filter((l) => l.k === 0);
  // Par motif : la phrase en clair (le code en infobulle), suivie de la réponse quand le motif seul ne distingue pas deux sorties.
  const Ligne = ({ s, k }: { s: SortieGraphe; k: number }) => {
    const code = libelleSortie(n, s, parMotif);
    const clair = parMotif ? libelleMotif(s.motif) : null;
    return (
    <li>
      <Link className="canvas-sortie-lien canvas-lien" href={lienFile({ motif: s.motif, regle: s.regle, route: s.route }, periode)}>
        {clair === null
          ? <span className="code canvas-coupe">{code}</span>
          : <span className="canvas-coupe" title={code}>{code.includes(' · ') ? `${clair} · ${minusculeInitiale(libelleReponse(s.route, s.code))}` : clair}</span>}
        <span className="canvas-sortie-compte">{nombre.format(k)}</span>
      </Link>
    </li>
    );
  };
  return (
    <div className="canvas-sorties">
      {actives.length > 0 && <ul>{actives.map((l) => <Ligne key={cleDeSortie(l.s)} {...l} />)}</ul>}
      {vides.length > 0 && (
        <details>
          <summary className="caption secondaire">{vides.length} {parMotif ? 'motifs' : 'règles'} sans décision</summary>
          <ul>{vides.map((l) => <Ligne key={cleDeSortie(l.s)} {...l} />)}</ul>
        </details>
      )}
    </div>
  );
}

// Contrôles communs à tous les flux, regroupés dans la vue d'un flux : un compteur, un lien vers la vue d'ensemble.
function Communs({ etapeId, noeuds, c, periode }: { etapeId: string; noeuds: readonly Noeud[]; c: Compteurs; periode: PeriodeCanvas }) {
  const total = noeuds.reduce((a, n) => a + (c.parNoeud.get(n.id) ?? 0), 0);
  return (
    <li className={`canvas-noeud canvas-noeud-communs${total > 0 ? ' canvas-noeud-parcouru' : ''}`}>
      <div className="canvas-noeud-tete">
        <span className="canvas-noeud-type caption-mono">commun</span>
        <span className="canvas-compteur" aria-label={`${total} décisions`}>{nombre.format(total)}</span>
      </div>
      <Link className="canvas-noeud-titre canvas-lien" href={`/canvas?vue=ensemble&periode=${periode}#etape-${etapeId}`}>
        {noeuds.length} contrôle{noeuds.length > 1 ? 's' : ''} commun{noeuds.length > 1 ? 's' : ''} à tous les flux
      </Link>
    </li>
  );
}

export function Canvas({ etapes, c, periode, vue, cfg }: { etapes: EtapeVue[]; c: Compteurs; periode: PeriodeCanvas; vue: Vue; cfg: Configuration }) {
  // Décisions sorties à chaque étape, puis à cette étape ou plus loin : une étape est atteinte si des décisions sortent à elle ou après,
  // l'arête vers la suivante est parcourue si des décisions sortent après (docs/design.md §7 : arête parcourue en encre).
  const totaux = etapes.map(({ noeuds, communs }) => [...noeuds, ...communs].reduce((a, n) => a + (c.parNoeud.get(n.id) ?? 0), 0));
  const auDela = totaux.map((_, i) => totaux.slice(i).reduce((a, x) => a + x, 0));
  const classe = (i: number) => `canvas-etape${auDela[i]! > 0 ? ' canvas-etape-atteinte' : ''}${(auDela[i + 1] ?? 0) > 0 ? ' canvas-arete-parcourue' : ''}`;
  return (
    <ol className="canvas" aria-label={vue === 'ensemble' ? 'Étapes du routeur' : `Étapes du routeur pour ${vue}`}>
      <li className={`canvas-etape${c.total > 0 ? ' canvas-etape-atteinte' : ''}${(auDela[0] ?? 0) > 0 ? ' canvas-arete-parcourue' : ''}`}>
        <div className="canvas-rang caption-mono" aria-hidden="true">▶</div>
        <div className="canvas-bande">
          <ul className="canvas-noeuds">
            <li className="canvas-noeud canvas-noeud-parcouru">
              <div className="canvas-noeud-tete">
                <span className="canvas-noeud-type caption-mono">déclencheur</span>
                <span className="canvas-compteur" aria-label={`${c.total} décisions`}>{nombre.format(c.total)}</span>
              </div>
              <span className="canvas-noeud-titre">E-mail lu par un passage</span>
              <span className="caption secondaire">Toutes les décisions de la période, hors rejeu</span>
            </li>
          </ul>
        </div>
      </li>
      {etapes.map(({ etape, rang, noeuds, communs }, i) => {
        const total = totaux[i]!;
        const groupes = new Map<string, Noeud[]>();
        for (const n of noeuds) (groupes.get(n.branche ?? '') ?? groupes.set(n.branche ?? '', []).get(n.branche ?? '')!).push(n);
        const titre = <h2 className="canvas-bande-titre" id={`titre-${etape.id}`}><span className="masque">Étape {rang} : </span>{etape.titre}</h2>;
        const contenu = (
          <>
            {[...groupes].map(([branche, ns]) => (
              <div key={branche || 'tronc'} className="canvas-groupe">
                {branche !== '' && <span className="caption-mono secondaire">{LIBELLE_BRANCHE[branche as NonNullable<Noeud['branche']>]}</span>}
                <ul className="canvas-noeuds">{ns.map((n) => <NoeudCarte key={n.id} n={n} c={c} periode={periode} cfg={cfg} />)}</ul>
              </div>
            ))}
            {communs.length > 0 && <ul className="canvas-noeuds"><Communs etapeId={etape.id} noeuds={communs} c={c} periode={periode} /></ul>}
            <span className="caption secondaire">{etape.suite ?? 'Sinon : étape suivante'}</span>
          </>
        );
        const nbNoeuds = noeuds.length + (communs.length > 0 ? 1 : 0);
        return (
          <li key={etape.id} id={`etape-${etape.id}`} className={classe(i)}>
            <div className="canvas-rang caption-mono" aria-hidden="true">{rang}</div>
            {total === 0 ? (
              // Étape sans sortie sur la période : repliée, le nombre de nœuds dans le résumé ; un clic la déplie.
              <details className="canvas-bande canvas-bande-repliee" aria-labelledby={`titre-${etape.id}`}>
                <summary className="canvas-bande-tete">
                  {titre}
                  <span className="caption secondaire">aucune sortie à cette étape, {nbNoeuds} nœud{nbNoeuds > 1 ? 's' : ''}</span>
                </summary>
                <div className="canvas-bande-corps">{contenu}</div>
              </details>
            ) : (
              <section className="canvas-bande" aria-labelledby={`titre-${etape.id}`}>
                <header className="canvas-bande-tete">
                  {titre}
                  <span className="caption secondaire">{nombre.format(total)} sortie{total > 1 ? 's' : ''} à cette étape</span>
                </header>
                {contenu}
              </section>
            )}
          </li>
        );
      })}
    </ol>
  );
}
