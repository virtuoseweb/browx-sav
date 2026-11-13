'use client';
// « Demander à l'agent » (lot IA-7, docs/ux-equipe.md §5) : un champ, puis un panneau latéral de 420 px au bureau, plein écran au téléphone,
// fermé par Échap avec le focus rendu au champ. À l'ouverture, le focus va au titre du panneau ; au téléphone (plein écran), le panneau est
// modal (aria-modal) et le reste de la page inerte. La question part par fetch vers la route POST /api/agent (pas une action serveur : Next
// les sérialise, une question de 60 s bloquerait les autres actions de la page).
//
// Trois placements, un seul panneau (usePanneauAgent) :
// - DemanderAgent : champ en ligne. U4 le met sur la page d'une demande (portée `demande`). La page lit le réglage (agentOuvert,
//   lib/agent-sav.ts) et le passe en `actif` ; coupé : `repli` est rendu, sinon rien. Bouton principal par défaut, secondaire sur demande.
// - Barre du haut (lot P1) : le champ unique de components/recherche.tsx, qui cherche ou demande, et ouvre ce panneau.
// - Aujourd'hui (lot P1) : DemanderAgentGrand, le champ en grand et des exemples de questions ; la page ne le rend que si l'agent est ouvert.
//
// Échap est lue en capture sur window et arrêtée là tant que le panneau est ouvert : ni la recherche, ni la barre du téléphone (qui rendrait le
// focus à son bouton), ni le menu ne la reçoivent. Le panneau porte data-panneau-agent : la barre du téléphone ignore un clic venu de lui.
// Un lien du panneau se ferme avec lui, sans rendre le focus au champ (même s'il ramène à la page courante : un renvoi vers `/` ne change pas le
// chemin). Un seul panneau par page : en ouvrir un (barre, Aujourd'hui) ferme l'autre, sans focus rendu ; sinon deux panneaux se
// superposeraient et Échap fermerait celui du dessous.
//
// Fermer pendant « Je regarde… » abandonne la réponse : elle sera ignorée à son arrivée, et les boutons redeviennent actifs. Reposer la même
// question juste après une réponse rouvre le panneau sur cette réponse (rouvrir), sans nouvelle question ; un exemple cliqué la repose.
// Agent coupé entre-temps (réponse « coupe ») : la phrase le dit, l'événement COUPE prévient la barre du haut (qui repasse en recherche seule)
// et la page est relue à la fermeture du panneau (le bloc d'Aujourd'hui disparaît). Le serveur n'appelle pas le modèle quand l'agent est coupé.
//
// Styles : classes de app/globals.css (agent-panneau et suivantes, posées par le lot P1 à rendu identique, captures comparées) ; la largeur suit
// une media query à 600 px, le matchMedia ne garde que aria-modal et l'inertie.
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { ReactNode, RefObject } from 'react';
import type { EtatReponse, ReponseRendue } from '../lib/agent-sav.ts';
import { AGENT_BOUTIQUE } from '../lib/vocabulaire-equipe.ts';

type Portee = 'demande' | 'boutique';
type Action = (portee: Portee, dossierId: number | null, question: string) => Promise<EtatReponse>;
const ETATS = new Set(['reponse', 'coupe', 'quota', 'erreur', 'question_invalide']);
const OUVERTURE = 'agent:ouverture'; // événement de window : un panneau s'ouvre, les autres se ferment
export const COUPE = 'agent:coupe'; // événement de window : le serveur a répondu que l'agent est coupé

// Appel de la route (même origine, JSON). Tout statut ou corps inattendu : « erreur » ; 400 : question invalide.
export async function demanderParRoute(portee: Portee, dossierId: number | null, question: string): Promise<EtatReponse> {
  const r = await fetch('/api/agent', {
    method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ portee, dossierId, question }), cache: 'no-store', redirect: 'error',
  });
  if (r.status === 400) return { etat: 'question_invalide' };
  if (!r.ok) return { etat: 'erreur' };
  const corps: unknown = await r.json();
  return typeof corps === 'object' && corps !== null && ETATS.has((corps as { etat?: unknown }).etat as string) ? corps as EtatReponse : { etat: 'erreur' };
}

export const TEXTES_AGENT = {
  etiquette: 'Demander à l’agent',
  indicatifDemande: 'Que s’est-il passé avec ce colis ?',
  indicatifBoutique: 'Combien de colis sont bloqués ?',
  envoyer: 'Demander',
  enCours: 'Je regarde…',
  quota: 'J’ai atteint la limite de questions pour aujourd’hui. Je reprends demain matin.',
  erreur: 'Je n’ai pas pu répondre. Réessayez dans une minute.',
  coupe: 'L’agent est coupé pour l’instant.',
  invalide: 'Posez une question de 500 caractères au plus.',
  fermer: 'Fermer',
  etAutres: (n: number) => `et ${n} autre${n > 1 ? 's' : ''}`,
  verifieA: (heure: string) => `vérifié à ${heure}`,
} as const;

type Etat = { phase: 'vide' } | { phase: 'en_cours'; question: string } | { phase: 'fini'; question: string; resultat: EtatReponse };

const heureDeParis = (iso: string): string => {
  const p = new Intl.DateTimeFormat('fr-FR', { timeZone: 'Europe/Paris', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(iso));
  const h = Number(p.find((x) => x.type === 'hour')?.value ?? '0');
  return `${h} h ${p.find((x) => x.type === 'minute')?.value ?? '00'}`;
};

function Reponse({ r }: { r: ReponseRendue }) {
  return (
    <div className="pile agent-reponse">
      <p className="body-md agent-phrase">{r.phrase}</p>
      {r.lignes.length > 0 && (
        <ul className="agent-lignes">
          {r.lignes.map((l, i) => <li key={i} className="body-md">{l}</li>)}
          {r.autres > 0 && (r.voirTout
            ? <li><Link href={r.voirTout.href} className="lien-bouton">{r.voirTout.libelle}</Link></li>
            : <li className="caption secondaire">{TEXTES_AGENT.etAutres(r.autres)}</li>)}
        </ul>
      )}
      {r.source && <p className="caption secondaire marge-nulle">{r.source}{r.luLe ? `, ${TEXTES_AGENT.verifieA(heureDeParis(r.luLe))}` : ''}.</p>}
      {r.action && <Link href={r.action.href} className="bouton bouton-secondaire agent-action">{r.action.libelle}</Link>}
      {r.relance && <p className="body-md agent-relance">{r.relance}</p>}
    </div>
  );
}

export interface PanneauAgent {
  poser(question: string): void;
  // Même question que la dernière réponse, panneau fermé : le rouvre sur elle et rend vrai. Sinon rien, et faux.
  rouvrir(question: string): boolean;
  ouvert: boolean;
  enCours: boolean;
  idPanneau: string;
  // Vrai une fois, juste après que le panneau a rendu le focus au champ : le champ n'y rouvre pas son aide.
  focusRendu(): boolean;
  panneau: ReactNode;
}

// Le panneau et son état, pour un champ donné (celui qui reçoit le focus à la fermeture).
export function usePanneauAgent({ portee, dossierId = null, action = demanderParRoute, champ }: {
  portee: Portee; dossierId?: number | null; action?: Action; champ: RefObject<HTMLInputElement | null>;
}): PanneauAgent {
  const id = useId();
  const titre = useRef<HTMLHeadingElement>(null);
  const aside = useRef<HTMLElement>(null);
  const rendreFocus = useRef(false);
  const rendu = useRef(false);
  const numero = useRef(0);
  const [etat, setEtat] = useState<Etat>({ phase: 'vide' });
  const [ouvert, setOuvert] = useState(false);
  const [telephone, setTelephone] = useState(false);
  const chemin = usePathname();
  const router = useRouter();
  const relire = useRef(false);

  useEffect(() => {
    const m = window.matchMedia('(max-width: 600px)');
    const suivre = () => setTelephone(m.matches);
    suivre();
    m.addEventListener('change', suivre);
    return () => m.removeEventListener('change', suivre);
  }, []);

  // Toute fermeture passe ici. Une réponse attendue est abandonnée (numéro avancé : elle sera ignorée), le panneau revient à vide.
  const fermerPanneau = useRef((rendre: boolean) => {
    rendreFocus.current = rendre;
    numero.current += 1;
    setOuvert(false);
    setEtat((e) => (e.phase === 'en_cours' ? { phase: 'vide' } : e));
  }).current;

  // Changement de page (navigation pendant la réponse) : panneau fermé, focus laissé à la nouvelle page.
  useEffect(() => fermerPanneau(false), [chemin, fermerPanneau]);

  // Un autre panneau s'ouvre : celui-ci se ferme, sans rendre le focus.
  useEffect(() => {
    const autre = (e: Event) => { if ((e as CustomEvent<string>).detail !== id) fermerPanneau(false); };
    window.addEventListener(OUVERTURE, autre);
    return () => window.removeEventListener(OUVERTURE, autre);
  }, [id, fermerPanneau]);

  // Ouverture : focus au titre. Plein écran : le reste de la page inerte (frères du panneau, rendu dans le body), rétabli à la fermeture.
  useEffect(() => {
    if (!ouvert) return;
    titre.current?.focus();
    if (!telephone || aside.current === null) return;
    const freres = [...document.body.children].filter((x) => x !== aside.current && !x.hasAttribute('inert')) as HTMLElement[];
    for (const x of freres) x.inert = true;
    return () => { for (const x of freres) x.inert = false; };
  }, [ouvert, telephone]);

  // Fermeture après « coupé » : la page est relue (le réglage aussi), le champ de la barre et le bloc d'Aujourd'hui suivent.
  useEffect(() => {
    if (ouvert || !relire.current) return;
    relire.current = false;
    router.refresh();
  }, [ouvert, router]);

  // Fermeture : focus rendu au champ APRÈS le retrait de l'inertie (nettoyage de l'effet ci-dessus, joué avant les effets du rendu suivant).
  useEffect(() => {
    if (ouvert || !rendreFocus.current) return;
    rendreFocus.current = false;
    rendu.current = true;
    champ.current?.focus();
  }, [ouvert, champ]);

  useEffect(() => {
    if (!ouvert) return;
    const touche = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopImmediatePropagation();
      fermerPanneau(true);
    };
    window.addEventListener('keydown', touche, true);
    return () => window.removeEventListener('keydown', touche, true);
  }, [ouvert, fermerPanneau]);

  const poser = (texte: string) => {
    const question = texte.trim();
    if (question === '') return;
    const n = ++numero.current;
    window.dispatchEvent(new CustomEvent(OUVERTURE, { detail: id }));
    setOuvert(true);
    setEtat({ phase: 'en_cours', question });
    // Hors transition : « Je regarde… » s'affiche tout de suite (une action de formulaire ou une transition retiendrait l'état jusqu'à la fin).
    // Une question posée entre-temps remplace la précédente : la réponse périmée est ignorée.
    void (async () => {
      let resultat: EtatReponse;
      try {
        resultat = await action(portee, dossierId, question);
      } catch {
        resultat = { etat: 'erreur' };
      }
      if (n !== numero.current) return;
      setEtat({ phase: 'fini', question, resultat });
      if (resultat.etat === 'coupe') {
        relire.current = true;
        window.dispatchEvent(new Event(COUPE));
      }
    })();
  };

  const rouvrir = (texte: string) => {
    if (ouvert || etat.phase !== 'fini' || etat.resultat.etat !== 'reponse' || etat.question !== texte.trim()) return false;
    window.dispatchEvent(new CustomEvent(OUVERTURE, { detail: id }));
    setOuvert(true);
    return true;
  };

  const focusRendu = () => {
    const r = rendu.current;
    rendu.current = false;
    return r;
  };

  const panneau = ouvert ? createPortal(
    <aside ref={aside} id={`${id}-panneau`} role="dialog" aria-modal={telephone} aria-labelledby={`${id}-titre`} className="agent-panneau" data-panneau-agent=""
      onClick={(e) => { if (e.target instanceof Element && e.target.closest('a[href]') !== null) fermerPanneau(false); }}
    >
      <div className="agent-panneau-corps">
        <div className="rangee agent-panneau-tete">
          <h2 ref={titre} id={`${id}-titre`} tabIndex={-1} className="panneau-titre">{TEXTES_AGENT.etiquette}</h2>
          <button type="button" className="bouton bouton-secondaire" onClick={() => fermerPanneau(true)}>{TEXTES_AGENT.fermer}</button>
        </div>
        {etat.phase !== 'vide' && <p className="body-md-strong marge-nulle">{etat.question}</p>}
        <div aria-live="polite">
          {etat.phase === 'en_cours' && (
            <div className="pile agent-attente">
              <p className="body-md marge-nulle">{TEXTES_AGENT.enCours}</p>
              <div className="squelette agent-squelette" aria-hidden="true" />
            </div>
          )}
          {etat.phase === 'fini' && etat.resultat.etat === 'reponse' && <Reponse r={etat.resultat.reponse} />}
          {etat.phase === 'fini' && etat.resultat.etat === 'quota' && <p className="body-md marge-nulle">{TEXTES_AGENT.quota}</p>}
          {etat.phase === 'fini' && etat.resultat.etat === 'erreur' && <p className="message-erreur">{TEXTES_AGENT.erreur}</p>}
          {etat.phase === 'fini' && etat.resultat.etat === 'coupe' && <p className="body-md marge-nulle">{TEXTES_AGENT.coupe}</p>}
          {etat.phase === 'fini' && etat.resultat.etat === 'question_invalide' && <p className="message-erreur">{TEXTES_AGENT.invalide}</p>}
        </div>
      </div>
    </aside>,
    document.body,
  ) : null;

  return { poser, rouvrir, ouvert, enCours: etat.phase === 'en_cours', idPanneau: `${id}-panneau`, focusRendu, panneau };
}

export function DemanderAgent({ portee, dossierId = null, actif, repli = null, action = demanderParRoute, bouton = 'principal' }: {
  portee: Portee;
  dossierId?: number | null;
  actif: boolean;
  repli?: ReactNode;
  action?: Action;
  // Secondaire là où l'écran a déjà son action principale en encre (docs/design.md §1).
  bouton?: 'principal' | 'secondaire';
}) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  const agent = usePanneauAgent({ portee, dossierId, action, champ });

  if (!actif) return <>{repli}</>;

  return (
    <div className="recherche" data-agent={portee}>
      <form
        className="recherche-form" role="search"
        onSubmit={(e) => {
          e.preventDefault();
          const q = String(new FormData(e.currentTarget).get('question') ?? '');
          if (!agent.rouvrir(q)) agent.poser(q);
        }}
      >
        <label htmlFor={id} className="masque">{TEXTES_AGENT.etiquette}</label>
        <input
          ref={champ} id={id} name="question" type="text" className="champ" maxLength={500} autoComplete="off" required
          placeholder={portee === 'demande' ? TEXTES_AGENT.indicatifDemande : TEXTES_AGENT.indicatifBoutique}
          aria-controls={agent.ouvert ? agent.idPanneau : undefined}
        />
        <button type="submit" className={`bouton bouton-${bouton}`} disabled={agent.enCours}>{TEXTES_AGENT.envoyer}</button>
      </form>
      {agent.panneau}
    </div>
  );
}

// Aujourd'hui (lot P1) : le champ en grand, posé comme une note à une collègue, puis des exemples qui posent la question d'un clic. Rendu
// seulement si l'agent est ouvert (aucun bloc sinon). Bouton secondaire : l'action principale d'Aujourd'hui reste « Lire et répondre ».
export function DemanderAgentGrand({ titreId, action = demanderParRoute }: { titreId: string; action?: Action }) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  const agent = usePanneauAgent({ portee: 'boutique', action, champ });
  const exemple = (q: string) => {
    if (champ.current) champ.current.value = q;
    agent.poser(q);
  };
  return (
    <>
    <form
      className="agent-grand" aria-labelledby={titreId} data-agent="boutique"
      onSubmit={(e) => {
        e.preventDefault();
        const q = String(new FormData(e.currentTarget).get('question') ?? '');
        if (!agent.rouvrir(q)) agent.poser(q);
      }}
    >
      <div className="agent-compositeur">
        <label htmlFor={id} className="masque">{AGENT_BOUTIQUE.champ}</label>
        <input
          ref={champ} id={id} name="question" type="text" className="agent-compositeur-champ" maxLength={500} autoComplete="off" required
          placeholder={AGENT_BOUTIQUE.indicatifGrand} aria-controls={agent.ouvert ? agent.idPanneau : undefined}
        />
        <button type="submit" className="bouton bouton-secondaire" disabled={agent.enCours}>{TEXTES_AGENT.envoyer}</button>
      </div>
      <ul className="agent-exemples" aria-label={AGENT_BOUTIQUE.exemplesTitre}>
        {AGENT_BOUTIQUE.exemples.map((q) => (
          <li key={q}>
            <button type="button" className="bouton bouton-secondaire agent-exemple" disabled={agent.enCours} onClick={() => exemple(q)}>{q}</button>
          </li>
        ))}
      </ul>
    </form>
    {agent.panneau}
    </>
  );
}
