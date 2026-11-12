// Exceptions (phases 5 et 6, lot L11) : décisions dont la route du jour est `exception` (store/tableau.ts), urgentes d'abord. Onglet par défaut « à traiter » :
// ce qui n'a ni suite (un envoi ou un message de l'équipe depuis) ni geste « Marquer traitée » ; « toutes » garde les traitées, avec qui et quand. Mêmes
// définitions que la pastille du menu et la carte « À traiter » (requeteComptesExceptions). Traitée est un état de vue : le moteur ne le lit pas.
import Link from 'next/link';
import { PAR_PAGE, PERIODES, debutDePeriode, requeteExceptions } from '../../../../store/tableau.ts';
import { base } from '../../../lib/base.ts';
import { EnTete, EtatVide, LienDossier, Marqueur, Motif, Pagination, age, dateParis } from '../../../lib/affichage.tsx';
import { libelleReponse, minusculeInitiale } from '../../../lib/libelles.ts';
import { LIBELLE_PERIODE, lireEtatExceptions, lireId, lireMessageTraitement, lireParametresFile } from '../../../lib/filtres.ts';
import type { Recherche } from '../../../lib/filtres.ts';
import { rouvrir, traiter } from './commandes-exceptions.ts';

export const metadata = { title: 'Exceptions · SAV Brow.X' };

export default async function Exceptions({ searchParams }: { searchParams: Promise<Recherche> }) {
  const r = await searchParams;
  const { periode } = lireParametresFile(r);
  const etat = lireEtatExceptions(r);
  const avant = lireId(r.avant);
  const message = lireMessageTraitement(r);
  const maintenant = new Date();
  const lignes = await requeteExceptions(base().db, debutDePeriode(periode, maintenant), avant, PAR_PAGE, etat);
  const derniere = lignes.at(-1);
  const suffixe = etat === 'toutes' ? '&etat=toutes' : '';
  return (
    <>
      <EnTete titre="Exceptions" phrase="Les e-mails laissés à l'équipe, urgents d'abord, avec la raison. Une exception est traitée dès qu'une réponse est partie, ou quand l'équipe la marque (réponse donnée directement dans Gmail)." />
      {message !== null && <p className={`message-etat ${message.famille}`} role={message.famille === 'etat-echec' ? 'alert' : 'status'}>{message.texte}</p>}
      <nav className="onglets" aria-label="Période">
        {PERIODES.map((x) => (
          <Link key={x} href={`/exceptions?periode=${x}${suffixe}`} className="onglet" aria-current={x === periode ? 'page' : undefined}>{LIBELLE_PERIODE[x]}</Link>
        ))}
      </nav>
      <nav className="onglets" aria-label="Filtre">
        <Link href={`/exceptions?periode=${periode}`} className="onglet" aria-current={etat === 'a_traiter' ? 'page' : undefined}>à traiter</Link>
        <Link href={`/exceptions?periode=${periode}&etat=toutes`} className="onglet" aria-current={etat === 'toutes' ? 'page' : undefined}>toutes</Link>
      </nav>
      {lignes.length === 0 ? (
        <EtatVide>{etat === 'a_traiter' ? 'Aucune exception à traiter sur cette période.' : 'Aucune exception sur cette période.'}</EtatVide>
      ) : (
        <div className="tableau-cadre">
          <table className="empilable">
            <caption className="masque">Exceptions, urgentes d&apos;abord</caption>
            <thead>
              <tr><th>Urgence</th><th>Message</th><th className="nombre">Âge</th><th>Décidée le</th><th>Dossier</th><th>Action</th></tr>
            </thead>
            <tbody>
              {lignes.map((d) => {
                const traitee = d.traiteePar !== null || d.reponseEnvoyee;
                const titreTraitee = d.traiteePar !== null && d.traiteeLe !== null ? `traitée par ${d.traiteePar} le ${dateParis(d.traiteeLe)}` : 'réponse envoyée';
                return (
                  <tr key={d.id} data-exception={d.id} data-urgente={d.urgente ? 'oui' : 'non'} data-traitee={traitee ? 'oui' : 'non'}>
                    <td data-libelle="Urgence">
                      {traitee
                        ? <>
                          <Marqueur famille="etat-clos" titre={titreTraitee}>{d.traiteePar !== null ? 'traitée · par l\'équipe' : 'traitée · réponse envoyée'}</Marqueur>
                          {d.traiteePar !== null && d.traiteeLe !== null && <div className="caption">{d.traiteePar}, {dateParis(d.traiteeLe)}</div>}
                        </>
                        : d.urgente ? <Marqueur famille="etat-echec">urgente</Marqueur> : <Marqueur famille="etat-attention">à traiter</Marqueur>}
                    </td>
                    <td data-libelle="Message" title={`fil ${d.filId}`}>
                      <span className="intentions">
                        <Motif motif={d.motif} regle={d.regle} />
                        {d.route !== 'exception' && <Marqueur famille="etat-ombre" titre={d.route}>bloqué : {minusculeInitiale(libelleReponse(d.route, d.codeMessage))}</Marqueur>}
                        <span className="caption td-fil">fil&nbsp;{d.filId}</span>
                      </span>
                    </td>
                    <td data-libelle="Âge" className="nombre">{age(d.decideLe, maintenant)}</td>
                    <td data-libelle="Décidée le" className="code">{dateParis(d.decideLe)}</td>
                    <td data-libelle="Dossier"><LienDossier id={d.dossierId} /></td>
                    <td data-libelle="Action">
                      {d.traiteePar !== null
                        ? (
                          <form action={rouvrir} className="form-ligne">
                            <input type="hidden" name="decision" value={d.id} /><input type="hidden" name="periode" value={periode} /><input type="hidden" name="etat" value={etat} />
                            <button type="submit" className="bouton bouton-secondaire">Rouvrir</button>
                          </form>
                        )
                        : traitee
                          ? <span className="vide">réponse envoyée</span>
                          : (
                            <form action={traiter} className="form-ligne">
                              <input type="hidden" name="decision" value={d.id} /><input type="hidden" name="periode" value={periode} /><input type="hidden" name="etat" value={etat} />
                              <button type="submit" className="bouton bouton-secondaire">Marquer traitée</button>
                            </form>
                          )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <Pagination
        premiere={avant === null ? null : `/exceptions?periode=${periode}${suffixe}`}
        suivante={lignes.length === PAR_PAGE && derniere ? `/exceptions?periode=${periode}${suffixe}&avant=${derniere.id}` : null}
      />
    </>
  );
}
