'use client';
// Recherche de la barre du haut (docs/design.md §7) : nom, adresse e-mail, téléphone, n° de commande ou n° de ticket. Envoi par l'action serveur (POST),
// jamais par l'URL ; les résultats s'affichent sous le champ : clients (par empreinte), dossiers, commande.
// Lot U1 : le rôle vient de la réponse de l'action (relu côté serveur), jamais d'une prop. Équipe : clientes Shopify par leur nom, demandes
// (sujet et état en mots), commande ; aucune empreinte ni identifiant affiché. Administration : affichage d'origine.
// Lot P1 : agent ouvert, la barre du haut rend un champ unique qui cherche ou demande à l'agent (ChampUnique, plus bas).
import Link from 'next/link';
import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import type { DossierResume } from '../../store/vue-client.ts';
import { rechercherDepuisLaBarre } from './recherche-serveur.ts';
import type { DemandeTrouvee, EtatRecherche, ResultatEquipe } from './recherche-serveur.ts';
import { statut } from '../lib/libelles.ts';
import { AGENT_BOUTIQUE, PHRASES, RECHERCHE_INDICATIF } from '../lib/vocabulaire-equipe.ts';
import { choixParDefaut } from '../lib/champ-unique.ts';
import type { Choix } from '../lib/champ-unique.ts';
import { COUPE, TEXTES_AGENT, usePanneauAgent } from './demander-agent.tsx';
import type { PanneauAgent } from './demander-agent.tsx';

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

// Résultats d'une recherche, sous le champ : équipe (réduits) ou administration (complets). Même rendu pour les deux champs de la barre.
function PanneauResultats({ etat, id, fermer }: { etat: EtatRecherche; id: string; fermer: () => void }) {
  const r = etat.resultat;
  const sh = etat.shopify;
  const trouves = sh?.etat === 'ok' ? sh.valeur : [];
  const equipe = etat.equipe;
  const vide = r !== null && r.clients.length === 0 && r.dossiers.length === 0 && r.commande === null && trouves.length === 0;
  return (
    <div id={id} className="resultats" role="region" aria-live="polite" aria-label="Résultats de la recherche">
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
  );
}

// `agent` : l'agent est ouvert (réglage lu une fois par requête, components/agent-boutique.ts) ; la barre du haut rend alors le champ unique.
// Coupé, ou sur la page Clientes : la recherche seule. Le panneau de l'agent vit ici, au-dessus des deux champs : quand une réponse dit
// l'agent coupé (événement COUPE, coupé par l'administration pendant que la page était ouverte), le champ repasse en recherche seule tout de
// suite, et le panneau reste ouvert sur la phrase « coupé ». La page relue ensuite (à la fermeture du panneau) confirme avec `agent` faux.
export function Recherche({ variante = 'barre', agent = false }: { variante?: 'barre' | 'page'; agent?: boolean }) {
  const [coupe, setCoupe] = useState(false);
  const champ = useRef<HTMLInputElement>(null);
  const panneau = usePanneauAgent({ portee: 'boutique', champ });
  useEffect(() => {
    const couper = () => setCoupe(true);
    window.addEventListener(COUPE, couper);
    return () => window.removeEventListener(COUPE, couper);
  }, []);
  // Page relue avec l'agent fermé : l'état local n'a plus lieu d'être (une réouverture plus tard rendra le champ unique).
  useEffect(() => { if (!agent) setCoupe(false); }, [agent]);
  const unique = agent && !coupe && variante === 'barre';
  return (
    <>
      {unique ? <ChampUnique agent={panneau} champ={champ} /> : <RechercheSeule variante={variante} champ={champ} />}
      {panneau.panneau}
    </>
  );
}

function RechercheSeule({ variante, champ }: { variante: 'barre' | 'page'; champ?: RefObject<HTMLInputElement | null> }) {
  const [etat, chercher, enCours] = useActionState(rechercherDepuisLaBarre, INITIAL);
  const [ouvert, setOuvert] = useState(false);
  // Saisie gardée après l'envoi (champ contrôlé) : une action de formulaire viderait un champ libre, il faudrait retaper pour reformuler.
  const [saisie, setSaisie] = useState('');
  const cadre = useRef<HTMLDivElement>(null);

  // Un nouveau résultat rouvre le panneau ; un clic hors du cadre ou Échap le ferme.
  useEffect(() => setOuvert(etat.resultat !== null || etat.equipe !== null || etat.erreur !== null), [etat]);
  useEffect(() => {
    if (!ouvert) return;
    const dehors = (e: PointerEvent) => { if (!cadre.current?.contains(e.target as Node)) setOuvert(false); };
    // preventDefault : un champ `search` est vidé par Échap dans Chromium ; la saisie reste pour reformuler.
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.preventDefault(); setOuvert(false); } };
    document.addEventListener('pointerdown', dehors);
    document.addEventListener('keydown', echap);
    return () => { document.removeEventListener('pointerdown', dehors); document.removeEventListener('keydown', echap); };
  }, [ouvert]);

  const fermer = () => setOuvert(false);
  const id = `recherche-${variante}`;

  return (
    <div ref={cadre} className={`recherche recherche-${variante}`}>
      <form action={chercher} role="search" className="recherche-form">
        <label htmlFor={id} className="masque">{AGENT_BOUTIQUE.chercherEtiquette}</label>
        <input
          ref={champ} id={id} name="q" type="search" className="champ recherche-champ" autoComplete="off" spellCheck={false} maxLength={200} value={saisie} onChange={(e) => setSaisie(e.target.value)}
          placeholder={RECHERCHE_INDICATIF} aria-describedby={ouvert ? `${id}-resultats` : undefined}
        />
        <button type="submit" className="bouton bouton-secondaire" disabled={enCours}>{enCours ? AGENT_BOUTIQUE.chercherEnCours : AGENT_BOUTIQUE.chercher}</button>
      </form>
      {ouvert && <PanneauResultats etat={etat} id={`${id}-resultats`} fermer={fermer} />}
    </div>
  );
}

// Champ unique de la barre du haut, agent ouvert (lot P1, docs/ux-equipe.md §2 et §5). Un champ, aucun aiguillage caché :
// - vide et pris en main, il dit ses deux usages (chercher une cliente, poser une question) ;
// - dès la saisie, il montre les deux gestes en liste (combobox) : celui que fera Entrée est mis en avant (lib/champ-unique.ts) et porte
//   « Entrée », l'autre se prend d'une flèche ou d'un clic ;
// - Chercher : la même action serveur que la recherche seule, résultats au même endroit ; Demander : le panneau de l'agent, portée boutique.
// La saisie reste dans le champ (pas d'action de formulaire : React la viderait), pour reformuler. Le focus rendu par le panneau à sa
// fermeture ne rouvre pas la liste. Entrée sans liste affichée ne lance rien en aveugle : même texte que la dernière réponse, le panneau se
// rouvre sur elle ; sinon les deux gestes s'affichent. Échap sur la liste la ferme et garde la saisie (l'effacement natif du champ est bloqué).
// Au téléphone, pas de touche « Entrée » dans la liste : un bouton visible dit le geste mis en avant (« Chercher » ou « Demander »).
function ChampUnique({ agent, champ }: { agent: PanneauAgent; champ: RefObject<HTMLInputElement | null> }) {
  const [etat, chercher, enCours] = useActionState(rechercherDepuisLaBarre, INITIAL);
  const [resultats, setResultats] = useState(false);
  const [saisie, setSaisie] = useState('');
  const [choix, setChoix] = useState<Choix>('chercher');
  const [liste, setListe] = useState(false);
  const cadre = useRef<HTMLDivElement>(null);
  const id = 'recherche-barre';
  const q = saisie.trim();

  useEffect(() => setResultats(etat.resultat !== null || etat.equipe !== null || etat.erreur !== null), [etat]);
  // Clic hors du cadre ou Échap : liste et résultats fermés. Tant que le panneau de l'agent est ouvert, Échap n'arrive pas ici (il la garde).
  useEffect(() => {
    if (!resultats && !liste) return;
    const tout = () => { setResultats(false); setListe(false); };
    const dehors = (e: PointerEvent) => { if (!cadre.current?.contains(e.target as Node)) tout(); };
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') tout(); };
    document.addEventListener('pointerdown', dehors);
    document.addEventListener('keydown', echap);
    return () => { document.removeEventListener('pointerdown', dehors); document.removeEventListener('keydown', echap); };
  }, [resultats, liste]);

  // Panneau de l'agent ouvert compris : une saisie montre toujours ses deux gestes avant Entrée.
  const sousLeChamp = liste && !resultats && !enCours;
  const gestes = sousLeChamp && q !== '';
  const aide = sousLeChamp && q === '';

  const lancer = (c: Choix) => {
    if (q === '') return;
    setListe(false);
    if (c === 'demander') {
      setResultats(false);
      agent.poser(q);
      return;
    }
    const f = new FormData();
    f.set('q', q);
    startTransition(() => chercher(f));
  };

  const ligne = (c: Choix) => (
    <li
      key={c} id={`${id}-${c}`} role="option" aria-selected={choix === c} className="champ-geste" data-geste={c}
      onPointerMove={() => setChoix(c)} onMouseDown={(e) => e.preventDefault()} onClick={() => lancer(c)}
    >
      <span className="champ-geste-texte">
        <span className="champ-geste-titre">
          <span className="fort">{c === 'chercher' ? AGENT_BOUTIQUE.chercher : AGENT_BOUTIQUE.demander}</span>
          <span className="champ-geste-saisie">«&nbsp;{q}&nbsp;»</span>
        </span>
        <span className="secondaire">{c === 'chercher' ? AGENT_BOUTIQUE.chercherDetail : AGENT_BOUTIQUE.demanderDetail}</span>
      </span>
      {choix === c && <span className="touche" aria-hidden="true">{AGENT_BOUTIQUE.entree}</span>}
    </li>
  );

  return (
    <div ref={cadre} className="recherche recherche-barre" data-champ="unique">
      <form
        role="search" className="recherche-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (gestes) lancer(choix);
          else if (!agent.rouvrir(q)) { setResultats(false); setListe(true); }
        }}
      >
        <label htmlFor={id} className="masque">{AGENT_BOUTIQUE.etiquette}</label>
        <input
          ref={champ} id={id} name="q" type="search" className="champ recherche-champ" autoComplete="off" spellCheck={false} maxLength={500}
          placeholder={AGENT_BOUTIQUE.indicatif} value={saisie}
          role="combobox" aria-autocomplete="none" aria-expanded={gestes} aria-controls={gestes ? `${id}-gestes` : undefined}
          aria-activedescendant={gestes ? `${id}-${choix}` : undefined}
          aria-describedby={aide ? `${id}-aide` : resultats ? `${id}-resultats` : undefined}
          onChange={(e) => { setSaisie(e.target.value); setChoix(choixParDefaut(e.target.value)); setResultats(false); setListe(true); }}
          onFocus={() => { if (!agent.focusRendu()) setListe(true); }}
          onPointerDown={() => setListe(true)}
          onKeyDown={(e) => {
            if (e.key === 'Escape' && (sousLeChamp || resultats)) {
              // Ferme la liste (ou les résultats) et garde la saisie ; ni l'effacement natif, ni la barre du téléphone, ni le document.
              e.preventDefault();
              e.stopPropagation();
              e.nativeEvent.stopImmediatePropagation();
              setListe(false);
              setResultats(false);
              return;
            }
            if ((e.key !== 'ArrowDown' && e.key !== 'ArrowUp') || q === '') return;
            e.preventDefault();
            if (gestes) setChoix((c) => (c === 'chercher' ? 'demander' : 'chercher'));
            else { setResultats(false); setListe(true); }
          }}
        />
        {/* Les deux libellés dans la même case, l'inactif invisible (hors du nom accessible) : le bouton garde la largeur du plus long et le
            champ ne bouge pas quand le geste change pendant la frappe. */}
        <button type="submit" className="bouton bouton-secondaire champ-envoyer" disabled={enCours}>
          <span data-actif={choix !== 'demander' || q === ''}>{AGENT_BOUTIQUE.chercher}</span>
          <span data-actif={choix === 'demander' && q !== ''}>{TEXTES_AGENT.envoyer}</span>
        </button>
      </form>
      {aide && (
        <div id={`${id}-aide`} className="resultats champ-aide">
          <p className="marge-nulle"><span className="fort">{AGENT_BOUTIQUE.chercher}</span>&nbsp;: {AGENT_BOUTIQUE.chercherAide}</p>
          <p className="marge-nulle"><span className="fort">{AGENT_BOUTIQUE.demander}</span>&nbsp;: {AGENT_BOUTIQUE.demanderAide}</p>
        </div>
      )}
      {gestes && (
        <ul id={`${id}-gestes`} role="listbox" aria-label={AGENT_BOUTIQUE.gestes} className="resultats champ-gestes">
          {ligne('chercher')}
          {ligne('demander')}
        </ul>
      )}
      {enCours && (
        <div className="resultats" role="status"><p className="secondaire resultats-vide">{AGENT_BOUTIQUE.chercherEnCours}</p></div>
      )}
      {resultats && !enCours && <PanneauResultats etat={etat} id={`${id}-resultats`} fermer={() => setResultats(false)} />}
    </div>
  );
}
