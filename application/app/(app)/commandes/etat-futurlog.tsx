// État Futurlog d'une ou plusieurs commandes, tel que le passage l'a vu (store/etats-futurlog.ts) : lu en base, tout de suite, au lieu
// d'un appel GetShipments à l'affichage (5 à 20 s). Daté : « vu le … » ; une commande absente n'a pas été vue par le service depuis que
// l'état est gardé (le passage lit les commandes modifiées sur 60 jours). Partagé par la page commande (dans une carte) et le panneau du
// dossier (à plat) : le bloc ne pose aucun cadre, le parent le fait.
import 'server-only';
import { Marqueur, dateParis, jourFrancais } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { etatsFuturlogDe, joursDepuis } from '../../../../store/etats-futurlog.ts';

const jours = (n: number): string => (n === 0 ? 'aujourd\'hui' : `depuis ${n} jour${n > 1 ? 's' : ''}`);

export async function EtatFuturlog({ numeros }: { numeros: string[] }) {
  const { lignes, depuis } = await etatsFuturlogDe(base().db, numeros);
  const maintenant = new Date();
  const parNumero = new Map(lignes.map((l) => [l.commande, l]));
  return (
    <div className="futurlog" data-source="futurlog-base">
      {numeros.map((n) => {
        const l = parNumero.get(n);
        if (!l) {
          return (
            <div key={n} className="futurlog-commande" data-commande={n} data-vu="non">
              <span className="rangee">
                <span className="code fort">{n}</span>
                <Marqueur famille="etat-attention">{depuis === null ? 'aucun état gardé par le service' : `pas vue par le service ${jours(joursDepuis(depuis, maintenant))}`}</Marqueur>
              </span>
              <span className="caption secondaire">Le passage garde l&apos;état des commandes modifiées chez Futurlog sur les 60 derniers jours.</span>
            </div>
          );
        }
        const ancien = joursDepuis(l.vuLe, maintenant);
        return (
          <div key={n} className="futurlog-commande" data-commande={n} data-vu="oui">
            {l.expeditions.map((e, i) => (
              <div key={i} className="futurlog-expedition">
                <span className="rangee"><span className="code fort">{n}</span><span title={e.codeEtat === null ? undefined : `code ${e.codeEtat}`}>{e.etat ?? 'état inconnu'}</span></span>
                {e.colis.length === 0 ? <span className="vide">aucun colis</span> : (
                  <ul className="colis">
                    {e.colis.map((c, j) => (
                      <li key={j}>
                        <span>{c.etat ?? 'état inconnu'}</span>
                        <span className="code secondaire">{[c.transporteur ?? 'transporteur inconnu', c.numeroSuivi, c.dateExpedition && `expédié le ${jourFrancais(c.dateExpedition)}`].filter(Boolean).join(' · ')}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            <span className="rangee">
              <span className="caption secondaire" data-vu-le={l.vuLe.toISOString()}>vu le {dateParis(l.vuLe)}</span>
              {ancien > 0 && <Marqueur famille="etat-attention">pas vue par le service {jours(ancien)}</Marqueur>}
              {l.expeditions.length > 1 && <Marqueur famille="etat-attention">{l.expeditions.length} entrées (reliquat ?)</Marqueur>}
            </span>
          </div>
        );
      })}
    </div>
  );
}
