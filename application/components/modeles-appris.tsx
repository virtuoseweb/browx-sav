// Section « Appris par le service » de la page /modeles (voie C, Simon, 2026-11-23 ; core/redaction.ts) : les modèles écrits par le service puis vérifiés,
// avec leur état en mots, combien de fois ils ont été écrits et repris, et deux gestes : Corriger (nouvelle version, mêmes contrôles qu'à la naissance)
// et Couper. Sans lecture : la page lui passe les lignes et les actions. Rendue seule par lib/modeles-appris.spec.ts.
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { SUJETS } from '../lib/vocabulaire-equipe.ts';
import { APPRIS_EQUIPE, libelleVariable } from '../lib/vocabulaire-repondre.ts';

export interface ModeleApprisVu { id: number; etat: string; intention: string; socle: string; gabarit: string; version: number; occurrences: number; reemplois: number }
type Action = (f: FormData) => void | Promise<void>;

const FAMILLE: Record<string, Famille> = { actif: 'etat-ombre', appris: 'etat-brouillon', coupe: 'etat-clos' };
const VARIABLE: Record<string, string> = { prenom: 'prenom', commande: 'numero_commande' };

// Texte montré : chaque variable en mots (« prénom », « n° de commande »), jamais une accolade brute.
function Texte({ gabarit }: { gabarit: string }) {
  const parts = gabarit.split(/(\{(?:prenom|commande)\})/);
  return <pre className="rt-equipe-texte">{parts.map((p, i) => {
    const v = /^\{(prenom|commande)\}$/.exec(p);
    return v ? <span key={i} className="rt-variable">{libelleVariable(VARIABLE[v[1]!]!)}</span> : p;
  })}</pre>;
}

export function ModelesAppris({ modeles, retour, corriger, couper }: { modeles: ModeleApprisVu[]; retour: string | null; corriger: Action; couper: Action }) {
  const ok = retour === 'corrige' || retour === 'coupe';
  return (
    <section className="rt-groupe rt-equipe" aria-labelledby="titre-appris" data-modeles-appris>
      <div className="rt-groupe-tete">
        <h2 className="display-sm" id="titre-appris">{APPRIS_EQUIPE.titre}</h2>
      </div>
      <p className="secondaire marge-nulle">{APPRIS_EQUIPE.intro}</p>
      {retour !== null && Object.hasOwn(APPRIS_EQUIPE.retours, retour) && (
        <p className={`rg-message marge-nulle ${ok ? 'etat-envoi' : 'etat-attention'}`} role="status" data-retour-appris={retour}>{APPRIS_EQUIPE.retours[retour]}</p>
      )}
      {modeles.length === 0 ? <p className="secondaire marge-nulle" data-vide>{APPRIS_EQUIPE.vide}</p> : (
        <ul className="rt-liste">
          {modeles.map((m) => (
            <li key={m.id} className="rt-equipe-ligne" data-modele-appris={m.id} data-etat={m.etat}>
              <div className="rt-equipe-tete">
                <span className="rt-nom">{Object.hasOwn(SUJETS, m.intention) ? SUJETS[m.intention as keyof typeof SUJETS] : APPRIS_EQUIPE.sujetInconnu}</span>
                <Marqueur famille={FAMILLE[m.etat] ?? 'etat-clos'}>{APPRIS_EQUIPE.etat[m.etat] ?? APPRIS_EQUIPE.etat.coupe!}</Marqueur>
                <span className="caption secondaire">{APPRIS_EQUIPE.socle[m.socle] ?? ''} · {APPRIS_EQUIPE.compte(m.occurrences, m.reemplois)}</span>
              </div>
              <Texte gabarit={m.gabarit} />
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
