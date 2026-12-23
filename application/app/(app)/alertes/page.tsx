// Alertes (phases 5 et 6, lot L11) : journal de la table `alertes`, les plus récentes d'abord ; onglet par défaut « non acquittées », bouton « Acquitter » par ligne.
// Acquitter est un état de vue : jobs/ ne lit pas acquittee_le (ni la veille, ni la diffusion), donc ni l'envoi de l'alerte ni sa déduplication ne changent, et
// acquitter une alerte de disjoncteur ou `controle_en_echec` ne rouvre ni ne ferme aucun flux (le disjoncteur reste dans Réglages, avec sa case).
import Link from 'next/link';
import { PAR_PAGE, requeteAlertes } from '../../../../store/tableau.ts';
import { base } from '../../../lib/base.ts';
import { exigerAdmin } from '../../../lib/role.ts';
import { EnTete, EtatVide, Marqueur, Pagination, StatutMarqueur, Vide, dateParis } from '../../../lib/affichage.tsx';
import { TYPE_ALERTE, libelleFlux } from '../../../lib/libelles.ts';
import { lireEtatAlertes, lireId, lireMessageTraitement } from '../../../lib/filtres.ts';
import type { Recherche } from '../../../lib/filtres.ts';
import { acquitter } from './commandes-alertes.ts';
import { lireCouts } from '../../../../store/appels-ia.ts';
import { phrasePlafond } from '../../../lib/vocabulaire-couts.ts';

export const metadata = { title: 'Alertes · SAV Brow.X' };

export default async function Alertes({ searchParams }: { searchParams: Promise<Recherche> }) {
  await exigerAdmin(); // Espace Simon : l'équipe est renvoyée vers / (lib/role.ts)
  const r = await searchParams;
  const nonAcquittees = lireEtatAlertes(r) === 'non_acquittees';
  const avant = lireId(r.avant);
  const message = lireMessageTraitement(r);
  const lignes = await requeteAlertes(base().db, nonAcquittees, avant, PAR_PAGE);
  // Coûts IA : l'alerte à 80 % et à 100 % du plafond mensuel (écran « Coûts IA ») se lit aussi ici ; une lecture en échec n'affiche rien.
  const plafondCouts = await lireCouts(base().db, new Date()).then((c) => phrasePlafond(c.etat, c.synthese.mois.haut, c.plafond), () => null);
  const base_ = nonAcquittees ? '/alertes' : '/alertes?etat=toutes';
  return (
    <>
      <EnTete titre="Alertes" phrase="Disjoncteurs, passages manquants, contrôles en échec et envois en attente. Acquitter retire l'alerte de la liste et des compteurs ; l'envoi de l'alerte et les disjoncteurs ne changent pas." />
      {plafondCouts !== null && <p className="message-etat etat-attention" role="status" data-alerte-couts>{plafondCouts} <Link href="/couts-ia">Voir les coûts IA</Link></p>}
      {message !== null && <p className={`message-etat ${message.famille}`} role={message.famille === 'etat-echec' ? 'alert' : 'status'}>{message.texte}</p>}
      <nav className="onglets" aria-label="Filtre">
        <Link href="/alertes" className="onglet" aria-current={nonAcquittees ? 'page' : undefined}>non acquittées</Link>
        <Link href="/alertes?etat=toutes" className="onglet" aria-current={nonAcquittees ? undefined : 'page'}>toutes</Link>
      </nav>
      {lignes.length === 0 ? (
        <EtatVide>{nonAcquittees ? 'Aucune alerte en attente d\'acquittement.' : 'Aucune alerte enregistrée.'}</EtatVide>
      ) : (
        <div className="tableau-cadre">
          <table className="empilable empilable-action">
            <caption className="masque">Alertes, les plus récentes d&apos;abord</caption>
            <thead><tr><th>Type</th><th>Flux</th><th>Détail</th><th>Créée</th><th>Envoyée</th><th>Acquittée</th><th className="th-action">Action</th></tr></thead>
            <tbody>
              {lignes.map((a) => (
                <tr key={a.id} data-alerte={a.id}>
                  <td data-libelle="Type" title={a.type}><StatutMarqueur s={TYPE_ALERTE[a.type]} /></td>
                  <td data-libelle="Flux">{a.flux === null ? <Vide>tous</Vide> : <span title={a.flux}>{libelleFlux(a.flux)}</span>}</td>
                  <td data-libelle="Détail" className="code identifiant td-detail">{a.detail}</td>
                  <td data-libelle="Créée"><span className="code">{dateParis(a.creeLe)}</span></td>
                  <td data-libelle="Envoyée">{a.envoyeeLe ? <span className="code">{dateParis(a.envoyeeLe)}</span> : <Vide>non envoyée</Vide>}</td>
                  <td data-libelle="Acquittée">{a.acquitteeLe
                    ? <><span className="code" title={a.acquitteePar === null ? undefined : `acquittée par ${a.acquitteePar}`}>{dateParis(a.acquitteeLe)}</span>
                      {a.acquitteePar !== null && <div className="caption">par {a.acquitteePar}</div>}</>
                    : <Marqueur famille="etat-attention">non acquittée</Marqueur>}</td>
                  <td data-libelle="Action" className="td-action">
                    {a.acquitteeLe
                      ? <Vide>acquittée</Vide>
                      : (
                        <form action={acquitter} className="form-ligne">
                          <input type="hidden" name="alerte" value={a.id} /><input type="hidden" name="etat" value={nonAcquittees ? 'non_acquittees' : 'toutes'} />
                          <button type="submit" className="bouton bouton-secondaire">Acquitter</button>
                        </form>
                      )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        premiere={avant === null ? null : base_}
        suivante={lignes.length === PAR_PAGE ? `${base_}${base_.includes('?') ? '&' : '?'}avant=${lignes.at(-1)!.id}` : null}
      />
    </>
  );
}
