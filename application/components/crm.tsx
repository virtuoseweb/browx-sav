// Blocs propres aux clients et aux commandes (docs/application.md §3, docs/design.md §7) : liens de fiche, montant, tags, état d'un dossier,
// commandes citées et tableau des dossiers. Les primitives (marqueur, date, section, squelette, lecture indisponible) viennent de
// lib/affichage.tsx, seule source ; ce module n'en redéfinit aucune. Composants sans état, rendus côté serveur.
import Link from 'next/link';
import type { DossierResume } from '../../store/vue-client.ts';
import { estOuvert } from '../../store/vue-client.ts';
import { LienDossier, StatutMarqueur, Vide, dateParis } from '../lib/affichage.tsx';
import { OUVERTURE, libelleFlux, statut } from '../lib/libelles.ts';
import type { NomDeClient } from '../lib/lecture-directe.ts';

// Lien de fiche commande sans « # » (un « # » dans le chemin deviendrait un fragment).
export const hrefCommande = (numero: string): string => `/commandes/${encodeURIComponent(numero.replace(/^#/, ''))}`;
export const hrefClient = (empreinte: string): string => `/clients/${empreinte}`;
// Fiche du client Shopify : l'identifiant numérique seul (jamais un nom ni une adresse) est permis dans l'URL.
export const hrefClientShopify = (id: string): string => `/clients/shopify/${id}`;

const fmtMontant = (devise: string) => new Intl.NumberFormat('fr-FR', { style: 'currency', currency: devise });
// Montant dépensé (chaîne décimale de Shopify) ; devise inconnue d'Intl : le montant brut et son code.
export function formaterMontant(montant: string, devise: string): string {
  try {
    return fmtMontant(devise).format(Number(montant));
  } catch {
    return `${montant} ${devise}`;
  }
}

// Montant en centimes (calculs du lot L17) ; devise inconnue : null rendu par l'appelant.
export const formaterCentimes = (centimes: number, devise: string): string => formaterMontant((centimes / 100).toFixed(2), devise);
const fmtNombre = new Intl.NumberFormat('fr-FR');
// Compte en chiffres français (« 1 177 »).
export const formaterNombre = (n: number): string => fmtNombre.format(n);

// Tags Shopify : un marqueur ombre sans pastille chacun (une étiquette, pas un état).
export function Tags({ tags }: { tags: string[] }) {
  if (tags.length === 0) return <Vide />;
  return <span className="rangee">{tags.map((t) => <span key={t} className="marqueur etat-ombre">{t}</span>)}</span>;
}
// Empreinte affichée : ses 12 premiers caractères suffisent à distinguer deux clients à l'œil ; le lien porte l'empreinte entière.
export const empreinteCourte = (e: string): string => e.slice(0, 12);

// Ouvert ou clos (règle d'estClos), puis l'état du fil en clair (« pris par l'équipe ») ; le code de l'état en infobulle. `libelle` : autre
// lecture du même état sur une page qui en sait plus (dossier : AUTO suivi d'une exception devient « réponse auto envoyée »).
export function EtatDossier({ d, maintenant, libelle }: { d: Pick<DossierResume, 'closLe' | 'majLe' | 'dernierEtat'>; maintenant: Date; libelle?: string }) {
  const ouvert = estOuvert(d, maintenant);
  const etat = { ...statut('dossier', d.dernierEtat), ...(libelle ? { libelle } : {}) };
  return (
    <span className="rangee rangee-serree">
      <StatutMarqueur s={OUVERTURE[ouvert ? 'ouvert' : 'clos']} />
      {/* Clos : l'état « clos » du fil répéterait le marqueur. */}
      {!(d.dernierEtat === 'CLOS' && !ouvert) && <span className="secondaire" title={d.dernierEtat}>{etat.libelle}</span>}
    </span>
  );
}

export function LiensCommandes({ numeros }: { numeros: string[] }) {
  if (numeros.length === 0) return <Vide>aucune</Vide>;
  return <span className="rangee">{numeros.map((n) => <Link key={n} href={hrefCommande(n)} className="code">{n}</Link>)}</span>;
}

// Cliente d'une ligne : « Prénom Nom » (Shopify) puis son empreinte courte en lien vers la fiche par empreinte ; l'empreinte seule sans nom.
export function Cliente({ empreinte, noms }: { empreinte: string; noms: Record<string, NomDeClient> | null }) {
  const nom = noms?.[empreinte]?.nom ?? null;
  return (
    <span className="rangee rangee-serree">
      {nom !== null && <span className="fort">{nom}</span>}
      <Link href={hrefClient(empreinte)} className={nom !== null ? 'code secondaire' : 'code'} title={empreinte}>{empreinteCourte(empreinte)}</Link>
    </span>
  );
}

// Tableau des dossiers : une ligne de 40 px au bureau ; de 601 à 1099 px, une carte compacte de trois rangées (n°, état, dernier message ;
// flux, client, commandes ; comptes) ; au téléphone, le motif commun des tableaux empilés (data-libelle donne l'intitulé de chaque cellule).
// `noms` (lot L13) : nom Shopify de la cliente par empreinte (lib/noms-clients.ts), affiché devant l'empreinte courte ; absent ou sans correspondance,
// l'empreinte courte seule (Shopify indisponible, empreinte non confirmée). La fiche client Shopify ne le passe pas : l'empreinte y distingue les adresses.
export function TableDossiers({ dossiers, maintenant, sansClient = false, legende, noms = null }: {
  dossiers: DossierResume[]; maintenant: Date; sansClient?: boolean; legende: string; noms?: Record<string, NomDeClient> | null;
}) {
  return (
    <div className="tableau-cadre">
      <table className="empilable tableau-dossiers">
        <caption className="masque">{legende}</caption>
        <thead>
          <tr>
            <th>Dossier</th><th>État</th><th>Flux</th>{!sansClient && <th>Client</th>}<th>Commandes</th>
            <th className="nombre">Décisions</th><th className="nombre">Envois</th><th className="nombre">Tickets</th><th>Dernier message</th>
          </tr>
        </thead>
        <tbody>
          {dossiers.map((d) => (
            <tr key={d.id} data-dossier={d.id}>
              <td data-libelle="Dossier" className="td-court td-num"><LienDossier id={d.id} /></td>
              <td data-libelle="État" className="td-court td-etat"><EtatDossier d={d} maintenant={maintenant} /></td>
              <td data-libelle="Flux" className="td-court td-flux">{d.flux === null ? <Vide /> : <span title={d.flux}>{libelleFlux(d.flux)}</span>}</td>
              {!sansClient && (
                <td data-libelle="Client" className="td-court td-client">{d.client === null ? <Vide>inconnu</Vide> : <Cliente empreinte={d.client} noms={noms} />}</td>
              )}
              <td data-libelle="Commandes" className="td-commandes"><LiensCommandes numeros={d.commandes} /></td>
              <td data-libelle="Décisions" className="nombre td-compte">{d.decisions}</td>
              <td data-libelle="Envois" className="nombre td-compte">{d.envois}</td>
              <td data-libelle="Tickets" className="nombre td-compte">{d.tickets}</td>
              <td data-libelle="Dernier message" className="code td-maj">{dateParis(d.majLe)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
