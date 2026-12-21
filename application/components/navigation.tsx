'use client';
// Coquille de navigation (docs/design.md §7, §8) : barre du haut collante de 56 px, menu latéral groupé et collant avec compteurs, menu
// plein écran au téléphone. Les parties lues en base (état du service, compteurs, recherche, compte) arrivent rendues par le serveur.
// Pièges évités : l'attribut inert ne touche que `main` (le bouton Menu reste actif) ; pas de <dialog> ni de showModal() (sous StrictMode,
// un close() au nettoyage rend le bouton mort) ; aucun overflow-x sur la liste (il rognerait le contour de focus) ; l'ouverture passe par
// data-ouvert et une media query, jamais par l'attribut hidden, qu'une règle display écraserait.
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { ReactNode, RefObject } from 'react';
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';
import { PerimetreDeLEcran } from './etiquette-ecran.tsx';
import { perimetreEcran } from '../lib/perimetre.ts';
// Logo Brow.X (fichier public du site de la marque, recadré) : importé, il est servi par _next/static, hors de la garde de connexion.
import logoBrowx from './marque-browx.png';
import type { Perimetre } from '../lib/perimetre.ts';

// Menu par rôle : calculé côté serveur (lib/role.ts, menuDe) et reçu en données ; ce module client n'importe pas lib/role.ts (store, base).
// `perimetre` : étiquette de la démonstration (lib/perimetre.ts), posée par le layout seulement quand DEMO_PERIMETRE vaut « oui ».
export interface EntreeMenu { href: string; libelle: string; compteur?: 'urgentes' | 'alertes' | 'remboursements' | 'connaissance' | 'notifications'; aussi?: readonly string[]; perimetre?: Perimetre }
export interface GroupeMenu { titre: string | null; entrees: readonly EntreeMenu[] }

const TELEPHONE = '(max-width: 600px)';
const sous = (href: string, chemin: string) => (href === '/' ? chemin === '/' : chemin === href || chemin.startsWith(`${href}/`));
const estActif = (e: EntreeMenu, chemin: string) => sous(e.href, chemin) || (e.aussi ?? []).some((h) => sous(h, chemin));

// Panneau ouvrant (menu Compte, recherche du téléphone) : se ferme sur Échap (focus rendu au bouton) et au clic hors du cadre. Un
// déclencheur posé hors du cadre (bouton Recherche) est ignoré ici : sinon son pointerdown fermerait, puis son clic rouvrirait.
function useFermeture(
  ouvert: boolean, fermer: (rendreFocus: boolean) => void, cadre: RefObject<HTMLElement | null>, declencheur?: RefObject<HTMLElement | null>,
  echapDocument = true,
) {
  useEffect(() => {
    if (!ouvert) return;
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape' && echapDocument) fermer(true); };
    const dehors = (e: PointerEvent) => {
      const cible = e.target as Node;
      if (declencheur?.current?.contains(cible)) return;
      // Panneau de l'agent (lot P1, rendu en portail hors du cadre) : un clic dedans ne ferme pas la recherche du téléphone qui l'a ouvert.
      if (cible instanceof Element && cible.closest('[data-panneau-agent]') !== null) return;
      if (cadre.current && !cadre.current.contains(cible)) fermer(false);
    };
    document.addEventListener('keydown', echap);
    document.addEventListener('pointerdown', dehors);
    return () => { document.removeEventListener('keydown', echap); document.removeEventListener('pointerdown', dehors); };
  }, [ouvert, fermer, cadre, declencheur, echapDocument]);
}

// Phrase d'état (docs/ux-equipe.md §2) : un bouton qui dit l'état en une phrase et ouvre un petit panneau non modal (niveau 4 dans la barre,
// en place dans le menu) : explication, état par sujet, « Mettre en pause ». Le contenu arrive rendu par le serveur et reste dans le HTML,
// masqué par data-ouvert (jamais par hidden). Échap pressé dans le panneau le ferme et rend le focus au bouton, sans fermer le menu du
// téléphone : l'événement s'arrête au cadre. Une seconde Échap ferme le menu.
export function PanneauEtat({ id, courte, famille, variante, children }: {
  id: string; courte: string; famille: string; variante: 'barre' | 'menu'; children: ReactNode;
}) {
  const [ouvert, setOuvert] = useState(false);
  const bouton = useRef<HTMLButtonElement>(null);
  const cadre = useRef<HTMLDivElement>(null);
  const chemin = usePathname();
  useEffect(() => setOuvert(false), [chemin]);
  const fermer = useRef((rendreFocus: boolean) => { setOuvert(false); if (rendreFocus) bouton.current?.focus(); }).current;
  // Au bureau, Échap pressée hors du cadre ferme aussi ; dans le menu, elle revient au menu (qui se ferme).
  useFermeture(ouvert, fermer, cadre, undefined, variante === 'barre');
  return (
    <div
      className={`etat etat-${variante}`} ref={cadre}
      // La racine React de Next est le document : stopPropagation n'arrête pas les autres écouteurs du document, stopImmediatePropagation si
      // (celui de React est posé avant eux, à l'hydratation).
      onKeyDown={(e) => { if (e.key === 'Escape' && ouvert) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); fermer(true); } }}
    >
      <button
        ref={bouton} type="button" className="etat-bouton" data-famille={famille} aria-expanded={ouvert} aria-controls={id}
        onClick={() => setOuvert((o) => !o)}
      >
        <span className="pastille" aria-hidden="true" />
        <span>{courte}</span>
      </button>
      <div id={id} className="etat-panneau" data-ouvert={ouvert}>{children}</div>
    </div>
  );
}

function MenuCompte({ email, children }: { email: string; children: ReactNode }) {
  const [ouvert, setOuvert] = useState(false);
  const bouton = useRef<HTMLButtonElement>(null);
  const cadre = useRef<HTMLDivElement>(null);
  const chemin = usePathname();
  useEffect(() => setOuvert(false), [chemin]);
  const fermer = useRef((rendreFocus: boolean) => { setOuvert(false); if (rendreFocus) bouton.current?.focus(); }).current;
  useFermeture(ouvert, fermer, cadre);
  return (
    <div className="barre-compte" ref={cadre}>
      <button
        ref={bouton} type="button" className="bouton bouton-secondaire" aria-expanded={ouvert} aria-controls="compte-panneau"
        onClick={() => setOuvert((o) => !o)}
      >
        Compte
      </button>
      <div id="compte-panneau" className="compte-panneau" data-ouvert={ouvert}>
        <span className="code compte-email">{email}</span>
        {children}
      </div>
    </div>
  );
}

// `etat` : la phrase d'état de la barre ; `etatMenu` : la même, rendue pour le menu (ids distincts). `menu` : groupes du rôle (lib/role.ts).
export function CoquilleNavigation({ etat, etatMenu, compte, email, recherche, compteurs, menu: groupes, demo = false, horloge = null, children }: {
  demo?: boolean; horloge?: ReactNode; etat: ReactNode; etatMenu: ReactNode; compte: ReactNode; email: string; recherche: ReactNode; compteurs: Record<string, ReactNode>;
  menu: readonly GroupeMenu[]; children: ReactNode;
}) {
  const chemin = usePathname();
  const [menu, setMenu] = useState(false);
  const [rechercheOuverte, setRechercheOuverte] = useState(false);
  // Groupes titrés (Espace Simon) : repliés par défaut, pour que l'équipe, qui partage le compte d'administration, ne voie que ses
  // écrans. Une page du groupe ouverte le déplie ; le bouton le replie ou le déplie à la main.
  const [deplies, setDeplies] = useState<Record<string, boolean>>({});
  useEffect(() => {
    setDeplies((d) => {
      let n = d;
      for (const g of groupes) if (g.titre !== null && d[g.titre] !== true && g.entrees.some((e) => estActif(e, chemin))) n = { ...n, [g.titre]: true };
      return n;
    });
  }, [chemin, groupes]);
  const boutonMenu = useRef<HTMLButtonElement>(null);
  const boutonRecherche = useRef<HTMLButtonElement>(null);
  const cadreRecherche = useRef<HTMLDivElement>(null);

  // Changement de page : menu et recherche du téléphone fermés.
  useEffect(() => { setMenu(false); setRechercheOuverte(false); }, [chemin]);

  // Lien choisi dans le menu du téléphone : le lien disparaît avec le menu, le focus irait à body. Il passe à `main` (tabIndex -1, qui
  // reste monté d'une page à l'autre) dès que le menu est fermé et `main` n'est plus inerte ; vaut aussi pour la page courante.
  const versContenu = useRef(false);
  useEffect(() => {
    if (menu || !versContenu.current) return;
    versContenu.current = false;
    document.getElementById('contenu')?.focus({ preventScroll: true });
  }, [menu, chemin]);

  // Menu ouvert : la page ne défile plus, Échap ferme et rend le focus au bouton ; passage au bureau : fermé.
  useEffect(() => {
    if (!menu) return;
    const html = document.documentElement;
    const avant = html.style.overflow;
    html.style.overflow = 'hidden';
    const echap = (e: KeyboardEvent) => { if (e.key === 'Escape') { setMenu(false); boutonMenu.current?.focus(); } };
    const media = window.matchMedia(TELEPHONE);
    const bureau = () => { if (!media.matches) setMenu(false); };
    document.addEventListener('keydown', echap);
    media.addEventListener('change', bureau);
    return () => { html.style.overflow = avant; document.removeEventListener('keydown', echap); media.removeEventListener('change', bureau); };
  }, [menu]);

  // Recherche du téléphone : le champ prend le focus à l'ouverture.
  useEffect(() => { if (rechercheOuverte) cadreRecherche.current?.querySelector<HTMLInputElement>('input[type="search"]')?.focus(); }, [rechercheOuverte]);
  const fermerRecherche = useRef((rendreFocus: boolean) => { setRechercheOuverte(false); if (rendreFocus) boutonRecherche.current?.focus(); }).current;
  useFermeture(rechercheOuverte, fermerRecherche, cadreRecherche, boutonRecherche);

  return (
    <div className="coquille">
      <a className="evitement" href="#contenu">Aller au contenu</a>
      <header className="barre-haut">
        <Link href="/" className="nom-service" aria-label="SAV Brow.X">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={logoBrowx.src} alt="" className="nom-service-logo" width={97} height={26} />
          <span className="nom-service-mot">SAV</span>
        </Link>
        <div className="barre-recherche" id="barre-recherche" ref={cadreRecherche} data-ouverte={rechercheOuverte}>{recherche}</div>
        <div className="barre-droite">
          <div className="barre-etat">{etat}</div>
          <MenuCompte email={email}>{compte}</MenuCompte>
          <button
            ref={boutonRecherche} type="button" className="bouton bouton-secondaire barre-tel" aria-expanded={rechercheOuverte}
            aria-controls="barre-recherche" onClick={() => { setMenu(false); setRechercheOuverte((o) => !o); }}
          >
            Recherche
          </button>
          <button
            ref={boutonMenu} type="button" className="bouton bouton-secondaire barre-tel" aria-expanded={menu} aria-controls="menu-principal"
            onClick={() => { setRechercheOuverte(false); setMenu((o) => !o); }}
          >
            {menu ? 'Fermer' : 'Menu'}
          </button>
        </div>
      </header>
      <div className="coquille-corps">
        <nav className="menu" id="menu-principal" aria-label="Sections" data-ouvert={menu}>
          <div className="menu-etat">{etatMenu}</div>
          {horloge}
          {groupes.map((g, i) => {
            const titre = g.titre;
            const idTitre = titre === null ? undefined : `menu-groupe-${i}`;
            const deplie = titre === null || deplies[titre] === true;
            return (
              <div key={titre ?? i} className="menu-groupe" data-groupe={titre === null ? 'commun' : 'espace'} data-deplie={deplie}>
                {titre !== null && (
                  <button
                    type="button" className="menu-groupe-titre menu-groupe-bascule" id={idTitre} aria-expanded={deplie} aria-controls={`${idTitre}-liste`}
                    onClick={() => setDeplies((d) => ({ ...d, [titre]: !deplie }))}
                  >
                    <span>{titre}</span>
                    {!deplie && g.entrees.map((s) => (s.compteur !== undefined ? <span key={s.href}>{compteurs[s.compteur]}</span> : null))}
                    <span className="menu-chevron" aria-hidden="true">›</span>
                  </button>
                )}
                <ul aria-labelledby={idTitre} id={idTitre === undefined ? undefined : `${idTitre}-liste`}>
                  {g.entrees.map((s) => (
                    <li key={s.href}>
                      <Link href={s.href} aria-current={estActif(s, chemin) ? 'page' : undefined} data-perimetre={s.perimetre} onClick={() => { versContenu.current = menu; setMenu(false); }}>
                        <span>{s.libelle}</span>
                        {s.compteur !== undefined && compteurs[s.compteur]}
                        <EtiquettePerimetre perimetre={s.perimetre} variante="compacte" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
          <div className="menu-compte">
            <span className="code compte-email">{email}</span>
            {compte}
          </div>
        </nav>
        <main id="contenu" className="contenu" tabIndex={-1} inert={menu}><PerimetreDeLEcran.Provider value={demo ? perimetreEcran(chemin) : null}>{children}</PerimetreDeLEcran.Provider></main>
      </div>
    </div>
  );
}
