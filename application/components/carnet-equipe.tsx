// Cadre du carnet de l'équipe (page Clientes, rôle equipe) : section intitulée par le groupe, filtre « Dernière commande » avec les filtres
// d'arrivée dits en clair, et « Préparer un e-mail ». Sorti de la page pour être rendu et prouvé seul (lib/carnet-equipe-rendu.spec.ts).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Section } from '../lib/affichage.tsx';
import { definitionGroupe, groupeDeEtat, hrefListe, hrefPreparerEmail, nomGroupe, premierePage } from '../lib/business.ts';
import type { EtatListe } from '../lib/business.ts';
import { TAILLE_PAGE_DEFAUT } from '../lib/pages-liste.ts';
import { BOUTONS, FICHE_CLIENTE, PERIODES_DERNIERE_LIBELLES, SEGMENTS_EQUIPE } from '../lib/vocabulaire-equipe.ts';
import { SEUIL_GRAND_COMPTE } from '../../connectors/shopify.ts';

// Un filtre qui arrive par l'adresse (venue d'E-mails clientes ou de Qui relancer) : gardé au renvoi du formulaire, dit en clair, retirable.
function FiltreDit({ nom, phrase, retrait }: { nom: string; phrase: string; retrait: string }) {
  return (
    <p className="filtre caption" data-filtre={nom}>{phrase}{' '}<Link href={retrait}>{FICHE_CLIENTE.retirerFiltre}</Link></p>
  );
}

// Filtre de l'équipe : la dernière commande seulement (§3.4), en GET ; groupe, tri et filtres d'arrivée gardés en champs cachés.
export function FiltreEquipe({ etat }: { etat: EtatListe }) {
  const f = etat.filtres;
  const sans = (retire: Partial<EtatListe['filtres']>): string => hrefListe(premierePage({ ...etat, filtres: { ...f, ...retire } }));
  return (
    <form className="filtres carnet-filtres" method="get" action="/clients" aria-label="Filtrer le carnet">
      {etat.segment !== 'acheteurs' && <input type="hidden" name="segment" value={etat.segment} />}
      {etat.tri !== 'depense' && <input type="hidden" name="tri" value={etat.tri} />}
      {!etat.inverse && <input type="hidden" name="sens" value="asc" />}
      {etat.taille !== TAILLE_PAGE_DEFAUT && <input type="hidden" name="taille" value={etat.taille} />}
      {f.commandesExactes !== undefined && <input type="hidden" name="cnb" value={f.commandesExactes} />}
      {f.commandesMin !== undefined && <input type="hidden" name="cmin" value={f.commandesMin} />}
      {f.depenseMin !== undefined && <input type="hidden" name="dmin" value={f.depenseMin} />}
      {f.commandesExactes !== undefined && <FiltreDit nom="cnb" phrase={FICHE_CLIENTE.commandesExactes(f.commandesExactes)} retrait={sans({ commandesExactes: undefined })} />}
      {f.commandesMin !== undefined && <FiltreDit nom="cmin" phrase={FICHE_CLIENTE.commandesMin(f.commandesMin)} retrait={sans({ commandesMin: undefined })} />}
      {f.depenseMin !== undefined && <FiltreDit nom="dmin" phrase={FICHE_CLIENTE.depenseMin(f.depenseMin)} retrait={sans({ depenseMin: undefined })} />}
      <label className="filtre"><span>{FICHE_CLIENTE.derniereCommande}</span>
        <select className="champ champ-filtre" name="derniere" defaultValue={f.derniere ?? ''}>
          <option value="">{FICHE_CLIENTE.toutes}</option>
          {Object.entries(PERIODES_DERNIERE_LIBELLES).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
        </select></label>
      <button type="submit" className="bouton bouton-secondaire">{FICHE_CLIENTE.filtrer}</button>
    </form>
  );
}

// Section du carnet : le nom et la définition du groupe d'e-mail quand l'état en est un, sinon ceux du segment. « Préparer un e-mail » reprend le
// groupe entier ; sans groupe qui corresponde, il mène à tout l'onglet et une phrase le dit sous le bouton (lib/business.ts, hrefPreparerEmail).
// Le seuil des grands comptes suit « au-dessus du seuil », au début de la définition du segment comme de celle d'un groupe qui la reprend.
const titreDuCarnet = (etat: EtatListe): string => {
  const g = groupeDeEtat(etat);
  return g !== null ? nomGroupe(g) : SEGMENTS_EQUIPE[etat.segment]?.titre ?? FICHE_CLIENTE.titreCarnet;
};
// Légende masquée du tableau (lecteurs d'écran) : le même nom que le titre visible de la section, jamais celui du seul onglet.
export function LegendeCarnet({ etat }: { etat: EtatListe }) {
  return <caption className="masque">Clientes du groupe {titreDuCarnet(etat)}, triées par en-tête</caption>;
}
export function CadreCarnet({ etat, emailsPrete, children }: { etat: EtatListe; emailsPrete: boolean; children?: ReactNode }) {
  const g = groupeDeEtat(etat);
  const segment = SEGMENTS_EQUIPE[etat.segment];
  const titre = titreDuCarnet(etat);
  const definition = g !== null ? definitionGroupe(g) : segment?.definition;
  const preparer = emailsPrete ? hrefPreparerEmail(etat) : null;
  return (
    <Section titre={titre} id="titre-clientes" action={<span className="secondaire">{avecSeuil(definition)}</span>}>
      <div className="entete-ligne">
        <FiltreEquipe etat={etat} />
        {preparer !== null && <Link className="bouton bouton-secondaire" href={preparer.href}>{BOUTONS.preparerEmail}</Link>}
      </div>
      {preparer?.sansFiltres === true && (
        <p className="caption secondaire" data-preparer-sans-filtres>{FICHE_CLIENTE.preparerSansFiltres(segment?.titre ?? FICHE_CLIENTE.titreCarnet)}</p>
      )}
      {children}
    </Section>
  );
}

const DEFINITION_GRANDS_COMPTES = SEGMENTS_EQUIPE.grands_comptes!.definition;
function avecSeuil(definition: string | undefined): string | undefined {
  if (definition === undefined || !definition.startsWith(DEFINITION_GRANDS_COMPTES)) return definition;
  return `${DEFINITION_GRANDS_COMPTES} (${SEUIL_GRAND_COMPTE.toLocaleString('fr-FR')}\u00a0€)${definition.slice(DEFINITION_GRANDS_COMPTES.length)}`;
}
