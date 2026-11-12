// État Futurlog d'une ou plusieurs commandes, tel que le passage l'a vu (store/etats-futurlog.ts) : lu en base, tout de suite, au lieu
// d'un appel GetShipments à l'affichage (5 à 20 s). Daté : « vu le … » ; une commande absente n'a pas été vue par le service depuis que
// l'état est gardé (le passage lit les commandes modifiées sur 60 jours). Partagé par la page commande et le dossier.
import 'server-only';
import { Marqueur, dateParis } from '../../../components/crm.tsx';
import { base } from '../../../lib/base.ts';
import { etatsFuturlogDe, joursDepuis } from '../../../../store/etats-futurlog.ts';

const jours = (n: number): string => (n === 0 ? 'aujourd\'hui' : `depuis ${n} jour${n > 1 ? 's' : ''}`);

export async function EtatFuturlog({ numeros }: { numeros: string[] }) {
  const { lignes, depuis } = await etatsFuturlogDe(base().db, numeros);
  const maintenant = new Date();
  const parNumero = new Map(lignes.map((l) => [l.commande, l]));
  return (
    <div className="crm-pile" data-source="futurlog-base">
      {numeros.map((n) => {
        const l = parNumero.get(n);
        if (!l) {
          return (
            <div key={n} className="carte" data-commande={n} data-vu="non">
              <span className="crm-liens">
                <span className="code crm-fort">{n}</span>
                <Marqueur classe="etat-attention">{depuis === null ? 'aucun état Futurlog gardé par le service' : `pas vue par le service ${jours(joursDepuis(depuis, maintenant))}`}</Marqueur>
              </span>
              <span className="secondaire">Le passage garde l&apos;état des commandes modifiées chez Futurlog sur les 60 derniers jours.</span>
            </div>
          );
        }
        const ancien = joursDepuis(l.vuLe, maintenant);
        return (
          <div key={n} className="crm-pile" data-commande={n} data-vu="oui">
            <span className="crm-liens">
              <span className="code secondaire" data-vu-le={l.vuLe.toISOString()}>vu le {dateParis(l.vuLe)}</span>
              {ancien > 0 && <Marqueur classe="etat-attention">pas vue par le service {jours(ancien)}</Marqueur>}
              {l.expeditions.length > 1 && <Marqueur classe="etat-attention">{l.expeditions.length} entrées (reliquat ?)</Marqueur>}
            </span>
            {l.expeditions.map((e, i) => (
              <div key={i} className="carte">
                <span className="crm-liens"><span className="code crm-fort">{n}</span><span>{e.etat ?? 'état inconnu'}</span><span className="code secondaire">{e.codeEtat ?? ''}</span></span>
                {e.colis.length === 0 ? <span className="secondaire">Aucun colis.</span> : (
                  <ul className="crm-colis">
                    {e.colis.map((c, j) => (
                      <li key={j}>
                        <span className="code">{c.transporteur ?? 'transporteur inconnu'}</span>
                        {c.numeroSuivi && <span className="code">{c.numeroSuivi}</span>}
                        <span>{c.etat ?? 'état inconnu'}</span>
                        {c.dateExpedition && <span className="code secondaire">expédié le {c.dateExpedition}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
