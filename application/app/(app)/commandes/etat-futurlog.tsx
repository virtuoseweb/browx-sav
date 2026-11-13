// État Futurlog d'une ou plusieurs commandes, tel que le passage l'a vu (store/etats-futurlog.ts) : lu en base, tout de suite, au lieu
// d'un appel GetShipments à l'affichage (5 à 20 s). Daté : « vu le … » ; une commande absente n'a pas été vue par le service depuis que
// l'état est gardé (le passage lit les commandes modifiées sur 60 jours). Partagé par la page commande (dans une carte) et le panneau du
// dossier (à plat) : le bloc ne pose aucun cadre, le parent le fait.
//
// Lot U5 : `role="equipe"` rend la vue de l'équipe (transporteur en clair, jamais son code ni un lien de suivi ; « Futurlog vérifié il y a 2 h »).
// Une commande non vue suit la règle unique de la fiche (lib/fiche-cliente.ts `suiviFuturlog`, d'après `commandes` : date de création et
// annulation lues dans Shopify) : seule une commande récente non vue alerte ; annulée, de plus de 60 jours ou inconnue : une phrase neutre.
// Sans rôle, l'administration garde son texte (défaut, comme lib/affichage.tsx).
import 'server-only';
import { Marqueur, dateParis, jourFrancais } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { fraicheurFuturlog, minusculeInitialeSure, remisLe, suiviFuturlog } from '../../../lib/fiche-cliente.ts';
import type { SuiviFuturlog } from '../../../lib/fiche-cliente.ts';
import { FICHE_CLIENTE, PHRASES, transporteurEquipe } from '../../../lib/vocabulaire-equipe.ts';
import type { Role } from '../../../lib/role.ts';
import { etatsFuturlogDe, joursDepuis } from '../../../../store/etats-futurlog.ts';
import type { LigneEtatFuturlog } from '../../../../store/etats-futurlog.ts';

const jours = (n: number): string => (n === 0 ? 'aujourd\'hui' : `depuis ${n} jour${n > 1 ? 's' : ''}`);

// Une commande vue par Futurlog, pour l'équipe : état de l'envoi, colis (transporteur en clair, état, date de remise), fraîcheur de la lecture.
// `seule` : la page d'une commande, où son n° est déjà le titre.
const NON_VUE: Record<Exclude<SuiviFuturlog, 'vue' | 'attente'>, string> = {
  annulee: FICHE_CLIENTE.futurlogAnnulee,
  'hors-suivi': FICHE_CLIENTE.futurlogTropAncienne,
  inconnu: PHRASES.futurlogAbsent,
};

function CommandeEquipe({ n, l, suivi, maintenant, seule }: { n: string; l: LigneEtatFuturlog | undefined; suivi: SuiviFuturlog; maintenant: Date; seule: boolean }) {
  if (!l) {
    return (
      <div className="futurlog-commande" data-commande={n} data-vu="non" data-suivi={suivi}>
        <span className="rangee">
          {!seule && <span className="code fort">{n}</span>}
          {suivi === 'attente' || suivi === 'vue' ? <Marqueur famille="etat-attention">{PHRASES.futurlogAbsent}</Marqueur> : <span className="secondaire">{NON_VUE[suivi]}</span>}
        </span>
      </div>
    );
  }
  return (
    <div className="futurlog-commande" data-commande={n} data-vu="oui">
      {l.expeditions.map((e, i) => (
        <div key={i} className="futurlog-expedition">
          <span className="rangee">{!seule && <span className="code fort">{n}</span>}<span className="fort">{e.etat ?? 'état inconnu'}</span></span>
          {e.colis.length === 0 ? <span className="vide">pas encore de colis</span> : (
            <ul className="colis">
              {e.colis.map((c, j) => { const remis = remisLe(c.dateExpedition, maintenant); return (
                <li key={j} data-transporteur={transporteurEquipe(c.transporteur)}>
                  <span className="fort">{transporteurEquipe(c.transporteur)}</span>
                  {c.etat && <span>{minusculeInitialeSure(c.etat)}</span>}
                  {remis && <span className="secondaire">{remis}</span>}
                  {c.numeroSuivi && <span className="secondaire">n° de suivi <span className="code">{c.numeroSuivi}</span></span>}
                </li>
              ); })}
            </ul>
          )}
        </div>
      ))}
      <span className="caption secondaire" title={dateParis(l.vuLe)}>{fraicheurFuturlog(l.vuLe, maintenant)}</span>
      {l.expeditions.length > 1 && <Marqueur famille="etat-attention">{l.expeditions.length} envois pour cette commande</Marqueur>}
    </div>
  );
}

export type CommandesConnues = ReadonlyMap<string, { creeeLe: string | null; annuleeLe: string | null }>;

export async function EtatFuturlog({ numeros, role = 'admin', commandes }: { numeros: string[]; role?: Role; commandes?: CommandesConnues }) {
  const { lignes, depuis } = await etatsFuturlogDe(base().db, numeros);
  const maintenant = new Date();
  const parNumero = new Map(lignes.map((l) => [l.commande, l]));
  if (role === 'equipe') {
    return <div className="futurlog" data-source="futurlog-base">{numeros.map((n) => <CommandeEquipe key={n} n={n} l={parNumero.get(n)} suivi={suiviFuturlog(commandes?.get(n) ?? null, parNumero.has(n), maintenant)} maintenant={maintenant} seule={numeros.length === 1} />)}</div>;
  }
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
