// Valeurs proposées (H12 a, lot V ; docs/ux-equipe.md §3.8 bis) : rangées de la page d'une réponse type et liste « Ce qu'il me manque pour répondre
// seule » de la page /modeles. Composants serveur sans lecture : la page leur passe les lignes (store/valeurs-lecture.ts) et les valeurs vides
// (core/valeurs.ts valeursVides). Aucun composant de style neuf : rt-valeurs, champ-etiquete, ct-manques, Marqueur, rg-message.
// Rendus seuls par lib/valeurs-modele.spec.ts.
import { Marqueur } from '../lib/affichage.tsx';
import { NOM_MODELE, descriptionValeur } from '../lib/modeles.ts';
import { CATALOGUE_EQUIPE, VALEURS_EQUIPE } from '../lib/vocabulaire-equipe.ts';
import { confirmerValeur, enregistrerValeur, retirerValeurPage } from '../app/(app)/modeles/commandes-valeurs.ts';
import { MessageFocalise } from './conversation-client.tsx';
import { FORME_VALEUR, VERIFICATION_OBLIGATOIRE, aConfirmer, emplacementDe } from '../../core/valeurs.ts';
import type { LigneValeur, ProduitValeur } from '../../core/valeurs.ts';

const jour = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', day: 'numeric', month: 'short' });
const POLITIQUE = 'https://browxprofessionnel.com/policies/shipping-policy';

// État d'une valeur, en mots : à revoir, vérifiée (ou écrite) par qui, confirmée il y a plus de 7 jours (à reconfirmer), ou proposée à vérifier.
export function etatValeur(l: LigneValeur, qui: (adresse: string) => string, maintenant: Date): { texte: string; famille: 'etat-echec' | 'etat-envoi' | 'etat-brouillon' } {
  if (l.perimeeLe !== null) return { texte: VALEURS_EQUIPE.aRevoir(jour.format(l.perimeeLe)), famille: 'etat-echec' };
  // Revue adverse du lot V : une valeur confirmée qui ne sert plus (confirmation de plus de 7 jours, sans relecture) le dit, jamais « Vérifiée » seul.
  if (l.verifieePar !== null && l.verifieeLe !== null && aConfirmer(l, maintenant)) return { texte: VALEURS_EQUIPE.aReconfirmer(jour.format(l.verifieeLe)), famille: 'etat-brouillon' };
  if (l.origine === 'equipe' && l.verifieePar !== null && l.verifieeLe !== null) {
    return { texte: (l.sources.some((s) => s.type !== 'equipe') ? VALEURS_EQUIPE.verifieePar : VALEURS_EQUIPE.ecritePar)(qui(l.verifieePar), jour.format(l.verifieeLe)), famille: 'etat-envoi' };
  }
  if (l.verifieePar !== null && l.verifieeLe !== null) return { texte: VALEURS_EQUIPE.verifieePar(qui(l.verifieePar), jour.format(l.verifieeLe)), famille: 'etat-envoi' };
  return { texte: VALEURS_EQUIPE.proposee, famille: 'etat-brouillon' };
}

function Source({ l }: { l: LigneValeur }) {
  const s = l.sources.find((x) => x.type !== 'equipe' && x.url !== null);
  if (s === undefined || l.origine === 'equipe') return <p className="caption secondaire marge-nulle">{VALEURS_EQUIPE.source} {VALEURS_EQUIPE.sourceEquipe}.</p>;
  const nom = s.url === POLITIQUE ? VALEURS_EQUIPE.sourcePolitique : VALEURS_EQUIPE.sourceFiche;
  const lu = s.lu_le === null ? '' : `, ${VALEURS_EQUIPE.luLe(jour.format(new Date(`${s.lu_le.slice(0, 10)}T12:00:00Z`)))}`;
  const conf = l.confiance === null ? '' : ` (${VALEURS_EQUIPE.confiance[l.confiance]})`;
  return <p className="caption secondaire marge-nulle">{VALEURS_EQUIPE.source} <a className="md-lien" href={s.url!} target="_blank" rel="noreferrer">{nom}</a>{lu}{conf}.</p>;
}

const enLignes = (v: LigneValeur['valeur']): string =>
  (typeof v === 'string' ? v : (v as unknown[]).map((x) => (typeof x === 'string' ? x : (x as ProduitValeur).url)).join('\n'));

// Retour d'un geste (?valeur=…&cle=…), focalisé à son arrivée (MessageFocalise, conception §6.2). Issue lue dans la liste fermée seulement
// (Object.hasOwn : « constructor » ou « toString » forgés dans l'adresse ne rendent rien, revue adverse du lot V).
function Message({ cle, retour }: { cle: string; retour: { cle: string; issue: string } | null }) {
  if (retour === null || retour.cle !== cle || !Object.hasOwn(VALEURS_EQUIPE.retour, retour.issue)) return null;
  const ok = ['verifiee', 'corrigee', 'retiree', 'inchange'].includes(retour.issue);
  return <MessageFocalise className={`rg-message marge-nulle ${ok ? 'etat-envoi' : 'etat-attention'}`} attributs={{ 'data-retour-valeur': retour.issue }}>{VALEURS_EQUIPE.retour[retour.issue]}</MessageFocalise>;
}

// Page d'une réponse type : une rangée par valeur qui a une ligne, dans l'ordre du catalogue.
export function RangeesValeurs({ code, lignes, qui, retour, maintenant }: {
  code: string; lignes: readonly LigneValeur[]; qui: (adresse: string) => string; retour: { cle: string; issue: string } | null; maintenant: Date;
}) {
  if (lignes.length === 0) return null;
  return (
    <section className="rt-valeurs" aria-labelledby="titre-valeurs-proposees" data-valeurs-proposees="">
      <span className="rt-etiquette" id="titre-valeurs-proposees">{VALEURS_EQUIPE.proposeesTitre}</span>
      <p className="caption secondaire marge-nulle">{VALEURS_EQUIPE.proposeesIntro}</p>
      {lignes.map((l) => {
        const etat = etatValeur(l, qui, maintenant);
        const forme = FORME_VALEUR[l.cle];
        const texte = emplacementDe(code, l.cle) === 'texte' && forme === 'texte';
        const confirmer = l.perimeeLe !== null || aConfirmer(l, maintenant);
        return (
          <div key={l.cle} className="rt-valeur-proposee" id={`valeur-${l.cle}`} data-valeur={l.cle} data-etat={etat.famille}>
            <span className="rangee">
              <span className="rt-etiquette" id={`nom-valeur-${l.cle}`}>{descriptionValeur(code, l.cle)}</span>
              <Marqueur famille={etat.famille}>{etat.texte}</Marqueur>
            </span>
            <Message cle={l.cle} retour={retour} />
            {typeof l.valeur !== 'string' && forme === 'produits' && (
              <div className="caption">
                <span className="secondaire">{VALEURS_EQUIPE.produits}</span>
                <ul className="ct-manques">
                  {(l.valeur as ProduitValeur[]).map((p) => <li key={p.handle}><a className="md-lien" href={p.url} target="_blank" rel="noreferrer">{p.titre ?? p.url}</a></li>)}
                </ul>
              </div>
            )}
            <Source l={l} />
            {VERIFICATION_OBLIGATOIRE.includes(l.cle) && l.verifieePar === null && <p className="caption marge-nulle" data-verification-obligatoire="">{VALEURS_EQUIPE.verificationObligatoire}</p>}
            {confirmer && (
              <form action={confirmerValeur} className="rt-valeur-geste">
                <input type="hidden" name="code" value={code} />
                <input type="hidden" name="cle" value={l.cle} />
                <input type="hidden" name="version" value={l.version} />
                <button type="submit" className="bouton bouton-principal">{VALEURS_EQUIPE.cEstJuste}</button>
              </form>
            )}
            <form action={enregistrerValeur} className="form-ligne">
              <input type="hidden" name="code" value={code} />
              <input type="hidden" name="cle" value={l.cle} />
              <input type="hidden" name="version" value={l.version} />
              <label className="champ-etiquete">
                <span className="caption secondaire" id={`aide-valeur-${l.cle}`}>{texte ? VALEURS_EQUIPE.corriger : `${VALEURS_EQUIPE.corriger} ${forme === 'produits' ? VALEURS_EQUIPE.lienParLigne : VALEURS_EQUIPE.uneParLigne}`}</span>
                {forme === 'texte'
                  ? <input className="champ" name="valeur" type="text" defaultValue={enLignes(l.valeur)} maxLength={300} autoComplete="off" required aria-labelledby={`nom-valeur-${l.cle} aide-valeur-${l.cle}`} />
                  : <textarea className="champ" name="valeur" defaultValue={enLignes(l.valeur)} rows={Math.min(6, Math.max(2, (l.valeur as unknown[]).length))} required aria-labelledby={`nom-valeur-${l.cle} aide-valeur-${l.cle}`} />}
              </label>
              <button type="submit" className="bouton bouton-secondaire">{VALEURS_EQUIPE.enregistrerValeur}</button>
            </form>
            <div className="rt-valeur-retrait">
              <form action={retirerValeurPage} className="form-ligne">
                <input type="hidden" name="code" value={code} />
                <input type="hidden" name="cle" value={l.cle} />
                <input type="hidden" name="version" value={l.version} />
                <label className="rg-case">
                  <input type="checkbox" name="confirme" value="oui" required />
                  <span>{VALEURS_EQUIPE.confirmerRetrait}</span>
                </label>
                <button type="submit" className="bouton bouton-secondaire">{VALEURS_EQUIPE.nePlusUtiliser}</button>
              </form>
            </div>
          </div>
        );
      })}
    </section>
  );
}

// Page /modeles : les valeurs vides, triées par demandes passées qui les auraient utilisées, chacune avec son champ (sauf pièce jointe et réponse retirée).
export type ValeurVide = { cle: string; codes: string[]; demandes: number; saisissable: boolean };
export function ValeursManquantes({ vides, retour }: { vides: readonly ValeurVide[]; retour: { cle: string; issue: string } | null }) {
  return (
    <section className="section rt-catalogue" aria-labelledby="titre-manques" data-valeurs-vides={vides.length}>
      <div className="entete-section">
        <h2 className="display-sm" id="titre-manques">{VALEURS_EQUIPE.manquesTitre}</h2>
      </div>
      <p className="secondaire marge-nulle">{VALEURS_EQUIPE.manquesIntro}</p>
      {/* Repliée (la page faisait plus de 20 000 px) : ouverte après un enregistrement, par un lien vers #titre-manques ou par la recherche. */}
      <details className="rt-replie" data-replie="manques" open={retour !== null || undefined}>
        <summary className="bouton bouton-secondaire"><span className="rt-ferme">Voir les {vides.length} informations à renseigner</span><span className="rt-ouvert">Replier</span></summary>
      <ul className="rt-liste">
        {vides.map((v) => {
          const code = v.codes[0]!;
          const forme = FORME_VALEUR[v.cle];
          const texte = v.codes.some((c) => emplacementDe(c, v.cle) === 'texte');
          return (
            <li key={v.cle} className="rt-equipe-ligne" id={`valeur-${v.cle}`} data-valeur-vide={v.cle} data-demandes={v.demandes}>
              <div className="rt-equipe-tete">
                <span className="rt-nom" id={`nom-valeur-${v.cle}`}>{descriptionValeur(code, v.cle)}</span>
                <span className="caption secondaire">{`${VALEURS_EQUIPE.manquesDemandes(v.demandes)}. ${VALEURS_EQUIPE.manquesPour} ${v.codes.map((c) => NOM_MODELE[c] ?? c).join(', ')}.`}</span>
              </div>
              <Message cle={v.cle} retour={retour} />
              {!v.saisissable
                ? <p className="caption secondaire marge-nulle">{forme === 'fichier' ? VALEURS_EQUIPE.manquesFichier : VALEURS_EQUIPE.manquesRetiree}</p>
                : (
                  <form action={enregistrerValeur} className="form-ligne">
                    <input type="hidden" name="cle" value={v.cle} />
                    <input type="hidden" name="version" value="" />
                    <label className="champ-etiquete">
                      <span className="caption secondaire" id={`aide-valeur-${v.cle}`}>{texte ? CATALOGUE_EQUIPE.dansLeTexte : forme === 'produits' ? VALEURS_EQUIPE.lienParLigne : `${VALEURS_EQUIPE.manquesCondition} ${VALEURS_EQUIPE.uneParLigne}`}</span>
                      {forme === 'texte'
                        ? <input className="champ" name="valeur" type="text" maxLength={300} autoComplete="off" required aria-labelledby={`nom-valeur-${v.cle} aide-valeur-${v.cle}`} />
                        : <textarea className="champ" name="valeur" rows={2} required aria-labelledby={`nom-valeur-${v.cle} aide-valeur-${v.cle}`} />}
                    </label>
                    <button type="submit" className="bouton bouton-secondaire">{VALEURS_EQUIPE.enregistrerValeur}</button>
                  </form>
                )}
            </li>
          );
        })}
      </ul>
      </details>
    </section>
  );
}
