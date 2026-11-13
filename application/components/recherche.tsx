'use client';
// Recherche de la barre du haut (docs/design.md §7) : nom, adresse e-mail, téléphone, n° de commande ou n° de ticket. Envoi par l'action serveur (POST),
// jamais par l'URL ; les résultats s'affichent sous le champ : clients (par empreinte), dossiers, commande.
// Lot U1 : le rôle vient de la réponse de l'action (relu côté serveur), jamais d'une prop. Équipe : clientes Shopify par leur nom, demandes
// (sujet et état en mots), commande ; aucune empreinte ni identifiant affiché. Administration : affichage d'origine.
import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import type { DossierResume } from '../../store/vue-client.ts';
import { rechercherDepuisLaBarre } from './recherche-serveur.ts';
import type { DemandeTrouvee, EtatRecherche, ResultatEquipe } from './recherche-serveur.ts';
import { statut } from '../lib/libelles.ts';
import { PHRASES, RECHERCHE_INDICATIF } from '../lib/vocabulaire-equipe.ts';

const INITIAL: EtatRecherche = { role: null, resultat: null, equipe: null, shopify: null, erreur: null };
const lienCommande = (n: string): string => `/commandes/${encodeURIComponent(n.replace(/^#/, ''))}`;

function LigneDossier({ d, fermer }: { d: DossierResume; fermer: () => void }) {
  return (
    <li>
      <Link href={`/dossiers/${d.id}`} onClick={fermer} className="resultat">
        <span className="code fort">Dossier n°&nbsp;{d.id}</span>
        <span className="secondaire">{[d.flux ?? 'sans flux', statut('dossier', d.dernierEtat).libelle, ...d.commandes].join(', ')}</span>
      </Link>
    </li>
  );
}

const pluriel = (n: number, mot: string) => `${n} ${mot}${n > 1 ? 's' : ''}`;

function LigneDemande({ d, fermer }: { d: DemandeTrouvee; fermer: () => void }) {
  return (
    <li>
      <Link href={`/dossiers/${d.id}`} onClick={fermer} className="resultat">
        <span className="fort">{d.sujet ?? 'Demande'}{d.commandes.length > 0 && <>, commande {d.commandes.join(', ')}</>}</span>
        <span className="secondaire">{d.etat}</span>
      </Link>
    </li>
  );
}

// Résultats de l'équipe : clientes Shopify, commande, demandes. Aucune empreinte, aucun identifiant rendu.
function ResultatsEquipe({ e, clientes, shopifyIndisponible, fermer }: {
  e: ResultatEquipe; clientes: { id: string; nom: string | null; commandes: number | null }[]; shopifyIndisponible: boolean; fermer: () => void;
}) {
  const vide = e.demandes.length === 0 && e.commande === null && clientes.length === 0;
  return (
    <>
      {clientes.length > 0 && (
        <div className="resultats-groupe" data-groupe="shopify">
          <span className="resultats-titre">Clientes</span>
          <ul>
            {clientes.map((c) => (
              <li key={c.id}>
                <Link href={`/clients/shopify/${c.id}`} onClick={fermer} className="resultat">
                  <span className="fort">{c.nom ?? 'Cliente sans nom'}</span>
                  {c.commandes !== null && <span className="secondaire">{pluriel(c.commandes, 'commande')}</span>}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      )}
      {shopifyIndisponible && <p className="secondaire resultats-vide" data-source="shopify">{PHRASES.shopifyIndisponible}</p>}
      {e.commande !== null && (
        <div className="resultats-groupe">
          <span className="resultats-titre">Commande</span>
          <ul>
            <li>
              <Link href={lienCommande(e.commande)} onClick={fermer} className="resultat">
                <span className="fort">Commande {e.commande}</span>
                <span className="secondaire">Voir la commande</span>
              </Link>
            </li>
          </ul>
        </div>
      )}
      {e.demandes.length > 0 && (
        <div className="resultats-groupe">
          <span className="resultats-titre">{e.reclamation !== null ? `Demandes de la réclamation ${e.reclamation}` : 'Demandes'}</span>
          <ul>{e.demandes.map((d) => <LigneDemande key={d.id} d={d} fermer={fermer} />)}</ul>
        </div>
      )}
      {vide && !shopifyIndisponible && <p className="secondaire resultats-vide">Aucune cliente, demande ni commande trouvée.</p>}
    </>
  );
}

export function Recherche({ variante = 'barre' }: { variante?: 'barre' | 'page' }) {
  const [etat, chercher, enCours] = useActionState(rechercherDepuisLaBarre, INITIAL);
  const [ouvert, setOuvert] = useState(false);
  const cadre = useRef<HTMLDivElement>(null);
  const r = etat.resultat;

  // Un nouveau résultat rouvre le panneau ; un clic hors du cadre ou Échap le ferme.
  useEffect(() => setOuvert(etat.resultat !== null || etat.equipe !== null || etat.erreur !== null), [etat]);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => { if (!cadre.current?.contains(e.target as Node)) setOuvert(false); };
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') setOuvert(false); };
    document.addEventListener('pointerdown', dehors);
    document.addEventListener('keydown', echap);
    return () => { document.removeEventListener('pointerdown', dehors); document.removeEventListener('keydown', echap); };
  }, [ouvert]);

  const fermer = () => setOuvert(false);
  const sh = etat.shopify;
  const trouves = sh?.etat === 'ok' ? sh.valeur : [];
  const equipe = etat.equipe;
  const vide = r !== null && r.clients.length === 0 && r.dossiers.length === 0 && r.commande === null && trouves.length === 0;
  const id = `recherche-${variante}`;

  return (
    <div ref={cadre} className={`recherche recherche-${variante}`}>
      <form action={chercher} role="search" className="recherche-form">
        <label htmlFor={id} className="masque">Rechercher une cliente ou une commande</label>
        <input
          id={id} name="q" type="search" className="champ recherche-champ" autoComplete="off" spellCheck={false} maxLength={200}
          placeholder={RECHERCHE_INDICATIF} aria-describedby={ouvert ? `${id}-resultats` : undefined}
        />
        <button type="submit" className="bouton bouton-secondaire" disabled={enCours}>{enCours ? 'Recherche…' : 'Rechercher'}</button>
      </form>
      {ouvert && (
        <div id={`${id}-resultats`} className="resultats" role="region" aria-live="polite" aria-label="Résultats de la recherche">
          {etat.erreur && <p className="message-erreur">{etat.erreur}</p>}
          {equipe !== null && <ResultatsEquipe e={equipe} clientes={trouves} shopifyIndisponible={sh?.etat === 'indisponible' && sh.raison !== 'non_configure'} fermer={fermer} />}
          {equipe === null && trouves.length > 0 && (
            <div className="resultats-groupe" data-groupe="shopify">
              <span className="caption-mono secondaire">Clients Shopify</span>
              <ul>
                {trouves.map((c) => (
                  <li key={c.id}>
                    <Link href={`/clients/shopify/${c.id}`} onClick={fermer} className="resultat">
                      <span className="fort">{c.nom ?? 'Client sans nom'}</span>
                      <span className="code secondaire">{[c.id, c.commandes === null ? null : `${c.commandes} commande${c.commandes > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {equipe === null && sh?.etat === 'indisponible' && sh.raison !== 'non_configure' && <p className="secondaire resultats-vide" data-source="shopify">Shopify indisponible : les clients Shopify ne sont pas cherchés.</p>}
          {vide && <p className="secondaire resultats-vide">Aucun client, dossier ni ticket trouvé.</p>}
          {r !== null && r.clients.length > 0 && (
            <div className="resultats-groupe">
              <span className="caption-mono secondaire">Clients</span>
              <ul>
                {r.clients.map((c) => (
                  <li key={c.empreinte}>
                    <Link href={`/clients/${c.empreinte}`} onClick={fermer} className="resultat">
                      <span className="code fort">Client {c.empreinte.slice(0, 12)}</span>
                      <span className="secondaire">{c.dossiers} dossier{c.dossiers > 1 ? 's' : ''}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {r !== null && r.commande !== null && (
            <div className="resultats-groupe">
              <span className="caption-mono secondaire">Commande</span>
              <ul>
                <li>
                  <Link href={lienCommande(r.commande)} onClick={fermer} className="resultat">
                    <span className="code fort">{r.commande}</span>
                    <span className="secondaire">fiche commande : Shopify en direct, Futurlog vu par le passage</span>
                  </Link>
                </li>
              </ul>
            </div>
          )}
          {r !== null && r.dossiers.length > 0 && (
            <div className="resultats-groupe">
              <span className="caption-mono secondaire">Dossiers{r.ticket !== null && <> · ticket {r.ticket}</>}</span>
              <ul>{r.dossiers.map((d) => <LigneDossier key={d.id} d={d} fermer={fermer} />)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
