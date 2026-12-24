// Alertes de Futurlog (ALERTES-FUTURLOG-1224) : composants serveur, aucune lecture ici, aucun formulaire. La correction se fait sur le site de Futurlog.
import { EtatVide, Marqueur, dateParis } from '../lib/affichage.tsx';
import { ALERTES, EXTRANET_FUTURLOG, causeEnMots } from '../lib/vocabulaire-alertes-futurlog.ts';
import { aCorriger } from '../../core/alertes-futurlog.ts';
import type { AlerteAffichee } from '../../core/alertes-futurlog.ts';
import type { AlertesLues } from '../../store/alertes-futurlog.ts';
import { joursDepuis } from '../../store/etats-futurlog.ts';
import { LienCommande } from './crm.tsx';

const JOURS_REJET_PROCHE = 21; // Futurlog rejette un mois après l'importation : une semaine pour agir
const jour = (iso: string): string => dateParis(new Date(iso)).slice(0, 10);

function LienExtranet() {
  return <a href={EXTRANET_FUTURLOG} target="_blank" rel="noopener noreferrer" className="bouton bouton-secondaire" data-extranet-futurlog>{ALERTES.ouvrir} ↗</a>;
}

// Section de « Commandes non expédiées ». `lues` : null si la base n'a pas répondu.
export function ACorrigerChezFuturlog({ lues, maintenant }: { lues: AlertesLues | null; maintenant: Date }) {
  const lignes = lues === null ? [] : aCorriger(lues.enErreur, lues.alertes);
  return (
    <section className="section" id="a-corriger" aria-labelledby="titre-a-corriger" data-a-corriger={lues === null ? 'illisible' : lignes.length}>
      <h2 className="display-sm" id="titre-a-corriger">{ALERTES.titre}</h2>
      {lues === null ? <EtatVide variante="ligne">{ALERTES.indisponible}</EtatVide> : (
        <>
          {lignes.length > 0 && <p className="marge-nulle">{ALERTES.intro}</p>}
          <p className="caption secondaire marge-nulle" data-lecture-a-corriger={lues.erreursLuesLe?.toISOString() ?? 'jamais'}>
            {lues.erreursLuesLe === null ? ALERTES.jamais : `${lignes.length === 0 ? ALERTES.vide : `${ALERTES.nombre(lignes.length)}.`} ${ALERTES.le(dateParis(lues.erreursLuesLe))}`}
          </p>
          {lignes.length > 0 && (
            <>
              <ul className="liste-non-expediees">
                {lignes.map((l) => {
                  const jours = l.signaleeLe === null ? null : joursDepuis(new Date(l.signaleeLe), maintenant);
                  return (
                    <li key={l.commande} data-commande-a-corriger={l.commande} data-cause={l.cause ?? 'inconnue'}>
                      <strong><LienCommande numero={l.commande} /></strong> · {causeEnMots(l.cause)}
                      {l.signaleeLe !== null && jours !== null && <span className="secondaire"> · {ALERTES.signalee(jour(l.signaleeLe), jours)}</span>}
                      {jours !== null && jours >= JOURS_REJET_PROCHE && <> <Marqueur famille="etat-attention">{ALERTES.rejetProche}</Marqueur></>}
                    </li>
                  );
                })}
              </ul>
              <p className="marge-nulle"><LienExtranet /></p>
            </>
          )}
        </>
      )}
    </section>
  );
}

// Bloc de la page d'une demande, en tête de la colonne de droite, comme les colis revenus.
export function AlertesDeLaDemande({ alertes }: { alertes: readonly AlerteAffichee[] }) {
  if (alertes.length === 0) return null;
  return (
    <div className="dm-panneau dm-colis-revenus" data-alertes-futurlog={alertes.length}>
      {alertes.map((a) => (
        <section key={`${a.type}${a.commande}`} className="dm-autres" data-alerte-futurlog={a.type} aria-label={`${ALERTES.demande[a.type]}, commande ${a.commande}`}>
          <h3 className="dm-etiquette">{ALERTES.demande[a.type]} · <span className="code">{a.commande}</span></h3>
          <p className="marge-nulle">{a.type === 'erreur' ? ALERTES.demande.corriger(causeEnMots(a.cause), a.le === null ? null : jour(a.le)) : ALERTES.demande.signale(jour(a.le), a.transporteur)}</p>
          {a.type === 'erreur' && <LienExtranet />}
        </section>
      ))}
    </div>
  );
}
