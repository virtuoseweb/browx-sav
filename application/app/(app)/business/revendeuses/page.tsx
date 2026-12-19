// Mes chiffres > Revendeuses : les demandes classées « revendeur_pro », reliées à leur cliente Shopify quand le lien est fiable, avec leurs commandes
// depuis la demande, un statut et la forme de leur SIREN et de leur TVA. Lecture de la base seulement : aucun appel à Shopify, à Gmail ni à un registre.
// Pas d'étiquette Shopify ni de relance ici : ce sont des écritures externes, hors de cette page.
import Link from 'next/link';
import 'server-only';
import { EnTeteEquipe } from '../../../../components/crm.tsx';
import { EtatVide, Section, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { base } from '../../../../lib/base.ts';
import { euros, nombre } from '../../../../lib/chiffres-textes.ts';
import { roleCourant } from '../../../../lib/role.ts';
import { lignesRevendeuses, totauxRevendeuses } from '../../../../lib/revendeuses-donnees.ts';
import { LIBELLE_SIREN, LIBELLE_STATUT, LIBELLE_TVA } from '../../../../lib/revendeuses.ts';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Revendeuses · Mes chiffres · SAV Brow.X' };

const ariane = [{ href: '/business', libelle: 'Mes chiffres' }];

export default async function Revendeuses() {
  const role = (await roleCourant()) ?? 'equipe';
  let lignes;
  try {
    lignes = await lignesRevendeuses(base().db, role, new Date());
  } catch (e) {
    console.error(`[mes-chiffres] revendeuses : ${e instanceof Error ? e.name : 'erreur'}`);
    return (<><EnTeteEquipe titre="Revendeuses" courant="Revendeuses" ariane={ariane} /><EtatVide>Les revendeuses sont illisibles pour le moment : réessayez dans quelques minutes.</EtatVide></>);
  }
  // Aucune revendeuse : un état vide seul, sans résumé à zéro, sans bouton de téléchargement d'un tableau vide ni note de lecture (2026-12-19).
  if (lignes.length === 0) return (<><EnTeteEquipe titre="Revendeuses" courant="Revendeuses" ariane={ariane} phrase="Les demandes de professionnelles, leurs commandes depuis la demande et la forme de leurs identifiants." /><EtatVide>Aucune demande de revendeuse pour le moment.</EtatVide></>);
  const t = totauxRevendeuses(lignes);
  return (
    <>
      <EnTeteEquipe titre="Revendeuses" courant="Revendeuses" ariane={ariane} phrase="Les demandes de professionnelles, leurs commandes depuis la demande et la forme de leurs identifiants." actions={<Link href="/business/revendeuses/export" prefetch={false} className="bouton bouton-secondaire">Télécharger le tableau</Link>} />
      <Section titre="Résumé" id="resume">
        <p className="marge-nulle" data-total={t.demandes}>
          <span className="cf-nombre">{nombre(t.demandes)}</span> revendeuse{t.demandes > 1 ? 's' : ''}, <span className="cf-nombre">{nombre(t.reliees)}</span> reliée{t.reliees > 1 ? 's' : ''} à une cliente Shopify,{' '}
          <span className="cf-nombre">{nombre(t.ontCommande)}</span> {t.ontCommande > 1 ? 'ont' : 'a'} commandé depuis leur demande, <span className="cf-nombre">{euros(t.totalCentimes, 'EUR')}</span> de ventes TTC.
        </p>
      </Section>
      <Section titre="Toutes les revendeuses" id="tableau">
        {lignes.length === 0 ? <EtatVide variante="ligne">Aucune demande de revendeuse pour le moment.</EtatVide> : (
          <div className="tableau-cadre" tabIndex={0} role="region" aria-labelledby="tableau">
            <table data-tableau-revendeuses>
              <caption className="masque">Revendeuses</caption>
              <thead><tr><th>Demande</th><th>Cliente</th><th>Statut</th><th>A commandé</th><th>Commandes</th><th>Ventes TTC</th><th>Dernière commande</th><th>SIREN</th><th>TVA</th></tr></thead>
              <tbody>
                {lignes.map((l, i) => (
                  <tr key={i} data-statut={l.statut ?? 'inconnu'}>
                    <td className="code"><Link href={l.hrefDemande}>{dateParis(l.demandeLe)}</Link>{l.nbDemandes > 1 && <span className="secondaire"> ({l.nbDemandes} demandes)</span>}</td>
                    <td>{l.hrefFiche === null ? l.nom : <Link href={l.hrefFiche}>{l.nom}</Link>}</td>
                    <td>{l.statut === null ? <Vide>—</Vide> : LIBELLE_STATUT[l.statut]}</td>
                    <td>{l.aCommande === null ? <Vide>—</Vide> : l.aCommande ? 'oui' : 'non'}</td>
                    <td>{l.nbCommandes === null ? <Vide>—</Vide> : nombre(l.nbCommandes)}</td>
                    <td>{l.totalCentimes === null ? <Vide>—</Vide> : `${l.totalIncomplet ? 'au moins ' : ''}${euros(l.totalCentimes, 'EUR')}`}</td>
                    <td className="code">{l.derniereCommandeLe === null ? <Vide>—</Vide> : dateParis(l.derniereCommandeLe)}</td>
                    <td>{LIBELLE_SIREN[l.siren]}</td>
                    <td>{LIBELLE_TVA[l.tva]}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="secondaire">« — » : aucun lien fiable avec une cliente Shopify, donc aucune commande à compter. Commandes non annulées, depuis la première demande.</p>
      </Section>
    </>
  );
}
