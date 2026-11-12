'use client';
// Recherche de la barre du haut (docs/design.md §7) : nom, adresse e-mail, téléphone, n° de commande ou n° de ticket. Envoi par l'action serveur (POST),
// jamais par l'URL ; les résultats s'affichent sous le champ : clients (par empreinte), dossiers, commande.
import Link from 'next/link';
import { useActionState, useEffect, useRef, useState } from 'react';
import type { DossierResume } from '../../store/vue-client.ts';
import { rechercherDepuisLaBarre } from './recherche-serveur.ts';
import type { EtatRecherche } from './recherche-serveur.ts';
import { statut } from '../lib/libelles.ts';

const INITIAL: EtatRecherche = { resultat: null, shopify: null, erreur: null };
const lienCommande = (n: string): string => `/commandes/${encodeURIComponent(n.replace(/^#/, ''))}`;

function LigneDossier({ d, fermer }: { d: DossierResume; fermer: () => void }) {
  return (
    <li>
      <Link href={`/dossiers/${d.id}`} onClick={fermer} className="crm-resultat">
        <span className="code crm-fort">Dossier n°&nbsp;{d.id}</span>
        <span className="secondaire">{[d.flux ?? 'sans flux', statut('dossier', d.dernierEtat).libelle, ...d.commandes].join(', ')}</span>
      </Link>
    </li>
  );
}

export function Recherche({ variante = 'barre' }: { variante?: 'barre' | 'page' }) {
  const [etat, chercher, enCours] = useActionState(rechercherDepuisLaBarre, INITIAL);
  const [ouvert, setOuvert] = useState(false);
  const cadre = useRef<HTMLDivElement>(null);
  const r = etat.resultat;

  // Un nouveau résultat rouvre le panneau ; un clic hors du cadre ou Échap le ferme.
  useEffect(() => setOuvert(etat.resultat !== null || etat.erreur !== null), [etat]);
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
  const vide = r !== null && r.clients.length === 0 && r.dossiers.length === 0 && r.commande === null && trouves.length === 0;
  const id = `recherche-${variante}`;

  return (
    <div ref={cadre} className={`crm-recherche crm-recherche-${variante}`}>
      <form action={chercher} role="search" className="crm-recherche-form">
        <label htmlFor={id} className="crm-invisible">Rechercher un client, une commande ou un ticket</label>
        <input
          id={id} name="q" type="search" className="champ crm-recherche-champ" autoComplete="off" spellCheck={false} maxLength={200}
          placeholder="Client, commande ou ticket" aria-describedby={ouvert ? `${id}-resultats` : undefined}
        />
        <button type="submit" className="bouton bouton-secondaire" disabled={enCours}>{enCours ? 'Recherche…' : 'Rechercher'}</button>
      </form>
      {ouvert && (
        <div id={`${id}-resultats`} className="crm-resultats" role="region" aria-live="polite" aria-label="Résultats de la recherche">
          {etat.erreur && <p className="message-erreur">{etat.erreur}</p>}
          {trouves.length > 0 && (
            <div className="crm-resultats-groupe" data-groupe="shopify">
              <span className="caption-mono secondaire">Clients Shopify</span>
              <ul>
                {trouves.map((c) => (
                  <li key={c.id}>
                    <Link href={`/clients/shopify/${c.id}`} onClick={fermer} className="crm-resultat">
                      <span className="crm-fort">{c.nom ?? 'Client sans nom'}</span>
                      <span className="code secondaire">{[c.id, c.commandes === null ? null : `${c.commandes} commande${c.commandes > 1 ? 's' : ''}`].filter(Boolean).join(' · ')}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {sh?.etat === 'indisponible' && sh.raison !== 'non_configure' && <p className="secondaire crm-resultats-vide" data-source="shopify">Shopify indisponible : les clients Shopify ne sont pas cherchés.</p>}
          {vide && <p className="secondaire crm-resultats-vide">Aucun client, dossier ni ticket trouvé.</p>}
          {r !== null && r.clients.length > 0 && (
            <div className="crm-resultats-groupe">
              <span className="caption-mono secondaire">Clients</span>
              <ul>
                {r.clients.map((c) => (
                  <li key={c.empreinte}>
                    <Link href={`/clients/${c.empreinte}`} onClick={fermer} className="crm-resultat">
                      <span className="code crm-fort">Client {c.empreinte.slice(0, 12)}</span>
                      <span className="secondaire">{c.dossiers} dossier{c.dossiers > 1 ? 's' : ''}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {r !== null && r.commande !== null && (
            <div className="crm-resultats-groupe">
              <span className="caption-mono secondaire">Commande</span>
              <ul>
                <li>
                  <Link href={lienCommande(r.commande)} onClick={fermer} className="crm-resultat">
                    <span className="code crm-fort">{r.commande}</span>
                    <span className="secondaire">fiche commande : Shopify en direct, Futurlog vu par le passage</span>
                  </Link>
                </li>
              </ul>
            </div>
          )}
          {r !== null && r.dossiers.length > 0 && (
            <div className="crm-resultats-groupe">
              <span className="caption-mono secondaire">Dossiers{r.ticket !== null && <> · ticket {r.ticket}</>}</span>
              <ul>{r.dossiers.map((d) => <LigneDossier key={d.id} d={d} fermer={fermer} />)}</ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
