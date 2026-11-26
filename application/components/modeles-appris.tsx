// Section « Appris par le service » de la page /modeles (voie C, Simon, 2026-11-23 ; core/redaction.ts) : les modèles écrits par le service puis vérifiés,
// avec leur état en mots, combien de fois ils ont été écrits et repris, et deux gestes : Corriger (nouvelle version, mêmes contrôles qu'à la naissance)
// et Couper. Sans lecture : la page lui passe les lignes et les actions. Rendue seule par lib/modeles-appris.spec.ts.
// Modèles à personnaliser (voie C, core/a-personnaliser.ts) : compte et filtre en tête, étiquette sur la ligne, et sur la ligne (la « fiche » d'un modèle
// appris : il n'a pas de page à lui) la liste des marqueurs à remplir et la phrase qui dit qu'il ne part pas tant qu'il en reste un.
// État en une phrase sur chaque ligne (lib/modeles-appris-etat.ts) : après une correction, l'équipe lit s'il est essayé en observation ou encore à l'écart.
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';
import { perimetreActif } from '../lib/perimetre.ts';
import Link from 'next/link';
import { marqueursAPersonnaliser } from '../../core/a-personnaliser.ts';
import { Marqueur } from '../lib/affichage.tsx';
import { ETAT_APPRIS_EXPLIQUE, etatApprisExplique } from '../lib/modeles-appris-etat.ts';
import type { Famille } from '../lib/affichage.tsx';
import { SUJETS } from '../lib/vocabulaire-equipe.ts';
import { APPRIS_EQUIPE, libelleVariable } from '../lib/vocabulaire-repondre.ts';

// `pieceNee` (store/redactions.ts listerAppris) : accusé de pièce né inactif, qui reste à l'écart même corrigé.
export interface ModeleApprisVu { id: number; etat: string; intention: string; socle: string; gabarit: string; version: number; occurrences: number; reemplois: number; pieceNee?: boolean }
type Action = (f: FormData) => void | Promise<void>;

const FAMILLE: Record<string, Famille> = { actif: 'etat-ombre', appris: 'etat-brouillon', coupe: 'etat-clos' };
const VARIABLE: Record<string, string> = { prenom: 'prenom', commande: 'numero_commande' };

// Marqueurs « [à personnaliser : …] » d'un gabarit (core/a-personnaliser.ts, détection partagée avec la garde d'envoi : aucune seconde expression) :
// leurs libellés, sans doublon, dans l'ordre du texte. Un modèle coupé n'en a aucun à remplir (le service ne l'utilise plus).
const ENTREE_MARQUEUR = '[à personnaliser : ';
export const libellesAPersonnaliser = (gabarit: string): string[] => marqueursAPersonnaliser(gabarit).map((m) => m.slice(ENTREE_MARQUEUR.length, -1).trim());
export const aPersonnaliser = (m: Pick<ModeleApprisVu, 'etat' | 'gabarit'>): boolean => m.etat !== 'coupe' && marqueursAPersonnaliser(m.gabarit).length > 0;
export type FiltreAppris = 'tous' | 'a_personnaliser';

// Texte montré : chaque variable en mots (« prénom », « n° de commande »), jamais une accolade brute ; chaque marqueur à personnaliser en case
// « attention » (.rt-a-renseigner, comme une valeur à renseigner), son libellé seul.
function Texte({ gabarit }: { gabarit: string }) {
  const marqueurs = new Set(marqueursAPersonnaliser(gabarit));
  const parts = gabarit.split(/(\{(?:prenom|commande)\})/).flatMap((p) => (/^\{(?:prenom|commande)\}$/.test(p) ? [p]
    : [...marqueurs].reduce<string[]>((acc, mq) => acc.flatMap((x) => x.split(mq).flatMap((y, i) => (i === 0 ? [y] : [mq, y]))), [p])));
  return <pre className="rt-equipe-texte">{parts.map((p, i) => {
    const v = /^\{(prenom|commande)\}$/.exec(p);
    if (v) return <span key={i} className="rt-variable">{libelleVariable(VARIABLE[v[1]!]!)}</span>;
    if (marqueurs.has(p)) return <span key={i} className="rt-a-renseigner" data-a-personnaliser>{p.slice(ENTREE_MARQUEUR.length, -1).trim()}</span>;
    return p;
  })}</pre>;
}

export function ModelesAppris({ modeles, retour, corriger, couper, filtre = 'tous' }: { modeles: ModeleApprisVu[]; retour: string | null; corriger: Action; couper: Action; filtre?: FiltreAppris }) {
  const ok = retour === 'corrige' || retour === 'coupe';
  const n = modeles.filter(aPersonnaliser).length;
  const vus = filtre === 'a_personnaliser' ? modeles.filter(aPersonnaliser) : modeles;
  return (
    <section className="rt-groupe rt-equipe" aria-labelledby="titre-appris" data-modeles-appris data-filtre-appris={filtre}>
      <div className="rt-groupe-tete">
        <h2 className="display-sm" id="titre-appris">{APPRIS_EQUIPE.titre}</h2>
        <EtiquettePerimetre perimetre={perimetreActif() ? 'beta' : null} />
      </div>
      <p className="secondaire marge-nulle">{APPRIS_EQUIPE.intro}</p>
      {modeles.length > 0 && (
        <div className="ct-filtre">
          <nav className="segmente" aria-label={APPRIS_EQUIPE.filtreNom}>
            <Link href="/modeles#titre-appris" aria-current={filtre === 'tous' ? 'page' : undefined}>{APPRIS_EQUIPE.filtreTous}</Link>
            <Link href="/modeles?appris-voir=a-personnaliser#titre-appris" aria-current={filtre === 'a_personnaliser' ? 'page' : undefined}>{APPRIS_EQUIPE.filtreAPersonnaliser}</Link>
          </nav>
          <p className="caption secondaire marge-nulle" role="status" data-a-personnaliser-total={n}>{APPRIS_EQUIPE.compteurAPersonnaliser(n)}</p>
        </div>
      )}
      {retour !== null && Object.hasOwn(APPRIS_EQUIPE.retours, retour) && (
        <p className={`rg-message marge-nulle ${ok ? 'etat-envoi' : 'etat-attention'}`} role="status" data-retour-appris={retour}>
          {APPRIS_EQUIPE.retours[retour]}{retour === 'corrige' && <> {ETAT_APPRIS_EXPLIQUE.apresCorrection}</>}
        </p>
      )}
      {modeles.length === 0 ? <p className="secondaire marge-nulle" data-vide>{APPRIS_EQUIPE.vide}</p>
        : vus.length === 0 ? <p className="secondaire marge-nulle" data-vide-filtre>{APPRIS_EQUIPE.aucunAPersonnaliser}</p> : (
        <ul className="rt-liste">
          {vus.map((m) => (
            <li key={m.id} className="rt-equipe-ligne" data-modele-appris={m.id} data-etat={m.etat} data-a-personnaliser={aPersonnaliser(m) ? 'oui' : 'non'}>
              <div className="rt-equipe-tete">
                <span className="rangee">
                  <span className="rt-nom">{Object.hasOwn(SUJETS, m.intention) ? SUJETS[m.intention as keyof typeof SUJETS] : APPRIS_EQUIPE.sujetInconnu}</span>
                  <Marqueur famille={FAMILLE[m.etat] ?? 'etat-clos'}>{APPRIS_EQUIPE.etat[m.etat] ?? APPRIS_EQUIPE.etat.coupe!}</Marqueur>
                  {aPersonnaliser(m) && <Marqueur famille="etat-attention">{APPRIS_EQUIPE.etiquetteAPersonnaliser}</Marqueur>}
                </span>
                <span className="caption secondaire">{APPRIS_EQUIPE.socle[m.socle] ?? ''} · {APPRIS_EQUIPE.compte(m.occurrences, m.reemplois)}</span>
              </div>
              {etatApprisExplique(m) !== null && <p className="caption marge-nulle" data-etat-explique={m.etat}>{etatApprisExplique(m)}</p>}
              <Texte gabarit={m.gabarit} />
              {aPersonnaliser(m) && (
                <div className="caption" data-marqueurs={m.id}>
                  <span className="secondaire">{APPRIS_EQUIPE.marqueursIntro}</span>
                  <ul className="ct-manques">
                    {libellesAPersonnaliser(m.gabarit).map((l) => <li key={l}>{l}</li>)}
                  </ul>
                  <p className="marge-nulle" data-ne-part-pas>{APPRIS_EQUIPE.nePartPas}</p>
                </div>
              )}
              {m.etat !== 'coupe' && (
                <div className="rt-equipe-actions">
                  <form action={corriger} className="form-ligne">
                    <input type="hidden" name="id" value={m.id} />
                    <input type="hidden" name="version" value={m.version} />
                    <label className="champ-etiquete">
                      <span className="caption secondaire">{APPRIS_EQUIPE.texte}</span>
                      <textarea name="gabarit" className="champ" rows={5} maxLength={1200} required defaultValue={m.gabarit} />
                      <span className="caption secondaire">{APPRIS_EQUIPE.aide}</span>
                    </label>
                    <button type="submit" className="bouton bouton-secondaire">{APPRIS_EQUIPE.corriger}</button>
                  </form>
                  <form action={couper} className="form-ligne">
                    <input type="hidden" name="id" value={m.id} />
                    <label className="rg-case">
                      <input type="checkbox" name="confirme" value="oui" required />
                      <span>{APPRIS_EQUIPE.confirmerCoupe}</span>
                    </label>
                    <button type="submit" className="bouton bouton-secondaire">{APPRIS_EQUIPE.couper}</button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
