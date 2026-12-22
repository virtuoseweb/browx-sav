// Éléments d'affichage partagés par toutes les pages (docs/design.md §7) : marqueurs d'état, dates de Paris, libellés en clair, en-tête
// de page, sections, tableau des décisions, pagination, états vides, squelettes et lecture en direct indisponible. Une seule source :
// components/crm.tsx n'y ajoute que les blocs propres aux clients et aux commandes. Composants serveur, aucune lecture de la base ici. Les
// tables de libellés et de statuts vivent dans lib/libelles.ts (testées) ; ce module les rend.
//
// Lot U1 (docs/ux-equipe.md §4) : les éléments partagés qui portent un mot technique prennent un rôle. `role="equipe"` rend le mot de l'équipe
// (lib/vocabulaire-equipe.ts), sans code ni infobulle technique ; sans rôle, l'administration garde ses textes. Concernés : Motif,
// SourceIndisponible, LuEnDirect, MentionCliente ; rendus des deux rôles fixés par lib/affichage.spec.ts.
// Rôle par défaut : 'admin' (décision du lot U1, les pages des autres lots restent inchangées). Revers : une page vue par l'équipe qui omet le
// rôle affiche les codes. Lots U3 à U7 : passer `role` explicitement à chacun de ces quatre éléments sur toute page de l'équipe (le rôle vient
// de roleCourant(), lib/role.ts), et nommer la cliente avec nomAffiche(…, role) (lib/nom-affiche.ts).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { EtiquetteEcran } from '../components/etiquette-ecran.tsx';
import { perimetreActif } from './perimetre.ts';
import type { ModePassage, StatutEnvoi, StatutPassage } from '../../store/schema.ts';
import type { LigneFile } from '../../store/tableau.ts';
import type { Indisponible } from './lecture-directe.ts';
import { MarqueurCategorie, MentionClient } from './categorie.tsx';
import { STATUT_ENVOI, STATUT_PASSAGE, libelleIntention, libelleMotif, libelleReponse, minusculeInitiale, modeDuPassage } from './libelles.ts';
import type { Famille, Statut } from './libelles.ts';
import type { Role } from '../../store/reglages.ts';
import { CLIENTE_EQUIPE, PHRASES, SOURCE_INDISPONIBLE_EQUIPE } from './vocabulaire-equipe.ts';
import { QUOTA_SHOPIFY_ADMIN, QUOTA_SHOPIFY_EQUIPE } from './vocabulaire-shopify.ts';
import { raisonExacte } from './vocabulaire-categories.ts';
import type { LectureDuMessage } from './vocabulaire-categories.ts';

// Pièce jointe non demandée : A et B lisent le texte pour la mesure, la colonne « Demande » ne le montre pas (mêmes mots que store/categories.ts, MOTIF_PIECE_NON_DEMANDEE ; un module d'écran n'importe pas le store).
const MOTIF_PIECE = 'piece_jointe_inattendue';

export type { Famille, Statut } from './libelles.ts';
export { STATUTS, STATUT_PASSAGE, statut } from './libelles.ts';

const formatDate = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', dateStyle: 'short', timeStyle: 'short' });
export const dateParis = (d: Date | number): string => formatDate.format(d);
// Date sans heure reçue d'une source (« 2026-11-06 ») : écrite en jour français (« 06/11/2026 »), sans passer par un fuseau qui ajouterait
// une heure ; une forme inconnue reste telle quelle.
export const jourFrancais = (iso: string): string => {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
};

// Âge d'une ligne : minutes, heures ou jours entiers.
export function age(d: Date, maintenant: Date): string {
  const min = Math.max(0, Math.floor((maintenant.getTime() - d.getTime()) / 60_000));
  if (min < 60) return `${min} min`;
  if (min < 48 * 60) return `${Math.floor(min / 60)} h`;
  return `${Math.floor(min / 1440)} j`;
}

export function Marqueur({ famille, children, titre }: { famille: Famille; children: ReactNode; titre?: string }) {
  return <span className={`marqueur ${famille}`} title={titre}><span className="pastille" aria-hidden="true" />{children}</span>;
}

export const StatutMarqueur = ({ s }: { s: Statut }) => <Marqueur famille={s.famille}>{s.libelle}</Marqueur>;

// Compatibilité : tables d'origine, désormais tirées de lib/libelles.ts.
export const ENVOI: Record<StatutEnvoi, Statut> = STATUT_ENVOI;
export const FAMILLE_MODE: Record<ModePassage, Famille> = { ombre: 'etat-ombre', brouillon: 'etat-brouillon', envoi: 'etat-envoi' };
// Mode lu en base (chaîne libre ou illisible) : famille du mode connu, échec si illisible.
export const familleMode = (mode: string | null | undefined): Famille =>
  mode === null || mode === undefined ? 'etat-echec' : Object.hasOwn(FAMILLE_MODE, mode) ? FAMILLE_MODE[mode as ModePassage] : 'etat-ombre';

export const StatutPassageMarqueur = ({ statut }: { statut: StatutPassage }) => <StatutMarqueur s={STATUT_PASSAGE[statut]} />;
export const ModeMarqueur = ({ mode, comptes }: { mode: ModePassage; comptes?: Record<string, unknown> | null }) => <StatutMarqueur s={modeDuPassage(mode, comptes)} />;

// Valeur absente : écrite moins fort que les valeurs (caption, couleur body), jamais laissée vide.
export const Vide = ({ children = 'aucun' }: { children?: ReactNode }) => <span className="vide">{children}</span>;

// Motif d'une décision : la phrase en clair, le code en infobulle ; un motif hors des tables s'affiche par son code. Équipe : son mot, ou
// « Demande à lire » pour un motif réservé ou inconnu ; jamais le code, ni en infobulle.
export function Motif({ motif, regle, role = 'admin', lecture }: { motif: string; regle?: string; role?: Role; lecture?: LectureDuMessage }) {
  if (role === 'equipe') return <span>{raisonExacte(motif, lecture) ?? PHRASES.motifALire}</span>;
  const l = libelleMotif(motif);
  const titre = regle === undefined ? motif : `${motif} · ${regle}`;
  return l === null ? <span className="code" title={regle}>{motif}</span> : <span title={titre}>{l}</span>;
}

// Intentions A et B (classifieurs) : une seule si elles concordent, la lecture de B en marqueur d'attention si elles divergent.
function Intentions({ a, b }: { a: string | null; b: string | null }) {
  if (a === null && b === null) return <Vide>sans classification</Vide>;
  const nom = (i: string | null) => (i === null ? 'aucune' : libelleIntention(i) ?? i);
  const titre = `A : ${a ?? 'aucune'} · B : ${b ?? 'aucune'}`;
  if (a === b) return <span title={titre}>{nom(a)}</span>;
  return (
    <span className="intentions" title={titre}>
      <span>{nom(a)}</span>
      <Marqueur famille="etat-attention">B : {minusculeInitiale(nom(b))}</Marqueur>
    </span>
  );
}

// Réponse : le modèle (« Modèle T1 », nom du fichier en infobulle) ou la route en clair ; la route du jour quand elle diffère (T2 bloqué).
function Reponse({ d }: { d: LigneFile }) {
  return (
    <span className="intentions">
      <span title={d.modele ?? d.route}>{libelleReponse(d.route, d.codeMessage)}</span>
      {d.routeAujourdhui !== d.route && <Marqueur famille="etat-attention" titre={d.routeAujourdhui}>aujourd&apos;hui : {minusculeInitiale(libelleReponse(d.routeAujourdhui, null))}</Marqueur>}
    </span>
  );
}

export const LienDossier = ({ id }: { id: number | null }) => (id === null ? <Vide /> : <Link href={`/dossiers/${id}`} className="code">n°&nbsp;{id}</Link>);

// Tableau des décisions (file des e-mails, décisions d'un passage). Une ligne par décision : le message en clair d'abord (motif et règle
// en infobulle, fil en infobulle sur la table et en caption dans la carte), puis la lecture, la réponse et l'envoi. Sous 1300 px, une
// carte de trois rangées : date et dossier, message, marqueurs.
export function TableauDecisions({ lignes, legende }: { lignes: LigneFile[]; legende: string }) {
  return (
    <div className="tableau-cadre">
      <table className="empilable tableau-decisions">
        <caption className="masque">{legende}</caption>
        <thead>
          <tr><th>Date</th><th>Message</th><th>Demande</th><th>Réponse</th><th>Envoi</th><th>Dossier</th></tr>
        </thead>
        <tbody>
          {lignes.map((d) => (
            <tr key={d.id} data-decision={d.id}>
              <td data-libelle="Date" className="code td-date">{dateParis(d.decideLe)}</td>
              <td data-libelle="Message" className="td-message" title={`fil ${d.filId}`}>
                <span className="intentions">
                  <MarqueurCategorie categorie={d.categorie} />
                  <Motif motif={d.motif} regle={d.regle} />
                  {d.urgente && <Marqueur famille="etat-echec">urgente</Marqueur>}
                  <span className="caption td-fil">fil&nbsp;{d.filId}</span>
                </span>
              </td>
              <td data-libelle="Demande" className="td-marque"><Intentions a={d.motif === MOTIF_PIECE ? null : d.intentionA} b={d.motif === MOTIF_PIECE ? null : d.intentionB} /> <MentionClient connu={d.clientConnu} /></td>
              <td data-libelle="Réponse" className="td-marque"><Reponse d={d} /></td>
              <td data-libelle="Envoi" className="td-marque">{d.envoi === null ? <Vide /> : <StatutMarqueur s={STATUT_ENVOI[d.envoi]} />}</td>
              <td data-libelle="Dossier" className="td-dossier"><LienDossier id={d.dossierId} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

// Pagination par curseur : « Page suivante » quand la page est pleine, « Retour au début » dès la deuxième page.
export function Pagination({ premiere, suivante }: { premiere: string | null; suivante: string | null }) {
  if (premiere === null && suivante === null) return null;
  return (
    <nav className="pagination" aria-label="Pages">
      {premiere !== null && <Link href={premiere} className="bouton bouton-secondaire">Retour au début</Link>}
      {suivante !== null && <Link href={suivante} className="bouton bouton-secondaire">Page suivante</Link>}
    </nav>
  );
}

// État vide (docs/design.md §7) : « page » quand toute la page est vide (boîte, 48 px de marge, une action au plus), « ligne » pour une
// sous-section ou un tableau vide (une phrase dans le cadre, 16 px de marge).
export function EtatVide({ children, variante = 'page', action }: { children: ReactNode; variante?: 'page' | 'ligne'; action?: ReactNode }) {
  return (
    <div className={variante === 'page' ? 'etat-vide' : 'etat-vide-ligne'}>
      <p>{children}</p>
      {action}
    </div>
  );
}

// Squelettes de chargement (docs/design.md §8), calqués sur la page : cartes de mesure, puis tableau. Immobiles si prefers-reduced-motion.
// `libelle` : ce qui se charge, lu par un lecteur d'écran (« Lecture de Shopify »).
export function Squelette({ lignes = 6, hauteur = 40, libelle = 'Chargement' }: { lignes?: number; hauteur?: number; libelle?: string }) {
  return (
    <div className="squelette-pile" aria-busy="true" aria-label={libelle}>
      {Array.from({ length: lignes }, (_, i) => <div key={i} className="squelette" style={{ height: hauteur }} />)}
    </div>
  );
}

export function SqueletteCartes({ cartes = 4 }: { cartes?: number }) {
  return (
    <div className="cartes" aria-busy="true" aria-label="Chargement des mesures">
      {Array.from({ length: cartes }, (_, i) => <div key={i} className="carte squelette-carte"><span className="squelette" /><span className="squelette" /></div>)}
    </div>
  );
}

export function SqueletteTableau({ lignes = 8, filtres = false, libelle = 'Chargement du tableau' }: { lignes?: number; filtres?: boolean; libelle?: string }) {
  return (
    <div className="squelette-pile" aria-busy="true" aria-label={libelle}>
      {filtres && <div className="squelette squelette-filtres" />}
      <div className="tableau-cadre squelette-tableau">
        <div className="squelette squelette-tete" />
        {Array.from({ length: lignes }, (_, i) => <div key={i} className="squelette-ligne"><span className="squelette" /></div>)}
      </div>
    </div>
  );
}

// En-tête de page (docs/design.md §7), dans cet ordre : fil d'Ariane (« Dossiers / n° 1 »), titre et marqueurs d'état, actions à
// droite, phrase facultative. Pas de sur-titre : le fil d'Ariane dit déjà où l'on est. `courant` : dernier maillon du fil quand le titre
// n'est pas un texte simple (titre avec un code).
export function EnTete({ titre, phrase, ariane, marqueurs, actions, courant }: {
  titre: ReactNode; phrase?: ReactNode; ariane?: { href: string; libelle: string }[]; marqueurs?: ReactNode; actions?: ReactNode; courant?: string;
}) {
  return (
    <header className="entete-page">
      {ariane && ariane.length > 0 && (
        <nav aria-label="Fil d'Ariane" className="ariane">
          <ol>
            {ariane.map((a) => <li key={a.href}><Link href={a.href}>{a.libelle}</Link></li>)}
            <li aria-current="page">{courant ?? titre}</li>
          </ol>
        </nav>
      )}
      {marqueurs || actions || perimetreActif() ? (
        <div className="entete-ligne">
          <div className="entete-titre">
            <h1 className="display-md">{titre}</h1>
            <EtiquetteEcran />
            {marqueurs}
          </div>
          {actions && <div className="entete-actions">{actions}</div>}
        </div>
      ) : <h1 className="display-md">{titre}</h1>}
      {phrase && <p className="secondaire marge-nulle">{phrase}</p>}
    </header>
  );
}

// Section d'une page : titre h2 display-sm, action ou précision à droite (« lu en direct »), contenu.
export function Section({ titre, id, children, action }: { titre: string; id: string; children: ReactNode; action?: ReactNode }) {
  return (
    <section className="section" aria-labelledby={id}>
      <div className="entete-section">
        <h2 id={id} className="display-sm">{titre}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

const RAISONS: Record<Indisponible['raison'], string> = {
  non_configure: 'pas encore branché, rien n’a été lu',
  delai: 'pas de réponse dans le délai',
  refus: 'accès refusé',
  erreur: 'erreur de lecture',
  quota: QUOTA_SHOPIFY_ADMIN,
};

// Lecture en direct impossible (Gmail, Shopify) : dit pourquoi, avec le code court du connecteur s'il y en a un, en infobulle. Jamais une
// donnée inventée. Équipe : une phrase (ce qui s'est passé, quoi faire), sans code ni marqueur « indisponible ».
export function SourceIndisponible({ source, lecture, role = 'admin' }: { source: string; lecture: Indisponible; role?: Role }) {
  if (role === 'equipe') {
    return (
      <p className="indisponible indisponible-equipe" role="status" data-source={source.toLowerCase()} data-raison={lecture.raison}>
        {lecture.raison === 'quota' ? QUOTA_SHOPIFY_EQUIPE(source) : SOURCE_INDISPONIBLE_EQUIPE[lecture.raison](source)}
      </p>
    );
  }
  return (
    <div className="indisponible" role="status" data-source={source.toLowerCase()} data-raison={lecture.raison}>
      <Marqueur famille="etat-attention" titre={lecture.code ?? undefined}>{source} indisponible</Marqueur>
      <span className="secondaire">{RAISONS[lecture.raison]}</span>
    </div>
  );
}

// Précision « lu en direct » d'une section (à droite du titre) : administration seulement ; l'équipe n'a pas à savoir d'où vient la lecture.
export const LuEnDirect = ({ role = 'admin' }: { role?: Role }) => (role === 'equipe' ? null : <span className="secondaire">lu en direct</span>);

// Commandes Shopify trouvées pour l'expéditrice : « Client connu », « Sans commande », « Non vérifié » pour l'administration
// (lib/categorie.tsx, MentionClient) ; « Cliente Brow.X », « Pas encore cliente », rien si non vérifié, pour l'équipe.
export function MentionCliente({ connu, role = 'admin' }: { connu: boolean | null; role?: Role }) {
  if (role !== 'equipe') return <MentionClient connu={connu} />;
  const mot = CLIENTE_EQUIPE[connu === null ? 'inconnu' : connu ? 'connu' : 'nouveau'];
  return mot === null ? null : <span className="caption secondaire" data-client={connu ? 'connu' : 'nouveau'}>{mot}</span>;
}
