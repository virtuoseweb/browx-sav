'use client';
// « Demander à l'agent » (lot IA-7, docs/ux-equipe.md §5) : un champ, puis un panneau latéral de 420 px au bureau, plein écran au téléphone,
// fermé par Échap avec le focus rendu au champ. À l'ouverture, le focus va au titre du panneau ; au téléphone (plein écran), le panneau est
// modal (aria-modal) et le reste de la page inerte. La question part par fetch vers la route POST /api/agent (pas une action serveur : Next
// les sérialise, une question de 60 s bloquerait les autres actions de la page). Le composant n'est placé nulle part ici : U4 le met sur la page d'une demande (portée
// `demande`), U1 et U3 dans la barre du haut et sur Aujourd'hui (portée `boutique`). La page qui le place lit le réglage (agentOuvert,
// lib/agent-sav.ts) et le passe en `actif` ; coupé : `repli` est rendu (la recherche, pour la barre du haut), sinon rien.
//
// Styles : classes existantes (champ, bouton, panneau, squelette, message-erreur, caption). Le panneau latéral et le plein écran n'ont pas de
// classe dans app/globals.css (fichier d'un autre lot) : styles en ligne, sur les jetons existants (--canvas, --o-5, --e-*, --r-sm), largeur
// choisie par matchMedia (pas de media query en ligne). À reprendre en classe par le lot qui possède globals.css.
import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CSSProperties, ReactNode } from 'react';
import type { EtatReponse, ReponseRendue } from '../lib/agent-sav.ts';

type Portee = 'demande' | 'boutique';
const ETATS = new Set(['reponse', 'coupe', 'quota', 'erreur', 'question_invalide']);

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
    <div className="pile" style={{ gap: 'var(--e-3)' }}>
      <p className="body-md" style={{ margin: 0, color: 'var(--ink)' }}>{r.phrase}</p>
      {r.lignes.length > 0 && (
        <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'grid', gap: 'var(--e-1)' }}>
          {r.lignes.map((l, i) => <li key={i} className="code" style={{ fontSize: 13 }}>{l}</li>)}
          {r.autres > 0 && (r.voirTout
            ? <li><Link href={r.voirTout.href} className="lien-bouton">{r.voirTout.libelle}</Link></li>
            : <li className="caption secondaire">{TEXTES_AGENT.etAutres(r.autres)}</li>)}
        </ul>
      )}
      {r.source && <p className="caption secondaire" style={{ margin: 0 }}>{r.source}{r.luLe ? `, ${TEXTES_AGENT.verifieA(heureDeParis(r.luLe))}` : ''}.</p>}
      {r.action && <Link href={r.action.href} className="bouton bouton-secondaire" style={{ justifySelf: 'start' }}>{r.action.libelle}</Link>}
      {r.relance && <p className="body-md" style={{ margin: 0, color: 'var(--body)' }}>{r.relance}</p>}
    </div>
  );
}

export function DemanderAgent({ portee, dossierId = null, actif, repli = null, action = demanderParRoute }: {
  portee: Portee;
  dossierId?: number | null;
  actif: boolean;
  repli?: ReactNode;
  action?: (portee: Portee, dossierId: number | null, question: string) => Promise<EtatReponse>;
}) {
  const id = useId();
  const champ = useRef<HTMLInputElement>(null);
  const titre = useRef<HTMLHeadingElement>(null);
  const aside = useRef<HTMLElement>(null);
  const rendreFocus = useRef(false);
  const [etat, setEtat] = useState<Etat>({ phase: 'vide' });
  const [ouvert, setOuvert] = useState(false);
  const [telephone, setTelephone] = useState(false);

  useEffect(() => {
    const m = window.matchMedia('(max-width: 600px)');
    const suivre = () => setTelephone(m.matches);
    suivre();
    m.addEventListener('change', suivre);
    return () => m.removeEventListener('change', suivre);
  }, []);

  // Ouverture : focus au titre. Plein écran : le reste de la page inerte (frères du panneau, rendu dans le body), rétabli à la fermeture.
  useEffect(() => {
    if (!ouvert) return;
    titre.current?.focus();
    if (!telephone || aside.current === null) return;
    const freres = [...document.body.children].filter((x) => x !== aside.current && !x.hasAttribute('inert')) as HTMLElement[];
    for (const x of freres) x.inert = true;
    return () => { for (const x of freres) x.inert = false; };
  }, [ouvert, telephone]);

  // Fermeture : focus rendu au champ APRÈS le retrait de l'inertie (nettoyage de l'effet ci-dessus, joué avant les effets du rendu suivant).
  useEffect(() => {
    if (ouvert || !rendreFocus.current) return;
    rendreFocus.current = false;
    champ.current?.focus();
  }, [ouvert]);

  useEffect(() => {
    if (!ouvert) return;
    const touche = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      rendreFocus.current = true;
      setOuvert(false);
    };
    document.addEventListener('keydown', touche);
    return () => document.removeEventListener('keydown', touche);
  }, [ouvert]);

  if (!actif) return <>{repli}</>;

  const fermer = () => {
    rendreFocus.current = true;
    setOuvert(false);
  };

  const poser = (f: FormData) => {
    const question = String(f.get('question') ?? '').trim();
    if (question === '') return;
    setOuvert(true);
    setEtat({ phase: 'en_cours', question });
    // Hors transition : « Je regarde… » s'affiche tout de suite (une action de formulaire ou une transition retiendrait l'état jusqu'à la fin).
    void (async () => {
      let resultat: EtatReponse;
      try {
        resultat = await action(portee, dossierId, question);
      } catch {
        resultat = { etat: 'erreur' };
      }
      setEtat({ phase: 'fini', question, resultat });
    })();
  };

  const enCours = etat.phase === 'en_cours';
  const panneau: CSSProperties = telephone
    ? { position: 'fixed', inset: 0, zIndex: 50, background: 'var(--canvas)', overflowY: 'auto' }
    : { position: 'fixed', top: 0, right: 0, bottom: 0, width: 420, zIndex: 50, background: 'var(--canvas)', boxShadow: 'var(--o-5)', overflowY: 'auto' };

  return (
    <div className="recherche" data-agent={portee}>
      <form onSubmit={(e) => { e.preventDefault(); poser(new FormData(e.currentTarget)); }} className="recherche-form" role="search">
        <label htmlFor={id} className="masque">{TEXTES_AGENT.etiquette}</label>
        <input
          ref={champ} id={id} name="question" type="text" className="champ" maxLength={500} autoComplete="off" required
          placeholder={portee === 'demande' ? TEXTES_AGENT.indicatifDemande : TEXTES_AGENT.indicatifBoutique}
          aria-controls={ouvert ? `${id}-panneau` : undefined}
        />
        <button type="submit" className="bouton bouton-principal" disabled={enCours}>{TEXTES_AGENT.envoyer}</button>
      </form>
      {ouvert && createPortal(
        <aside ref={aside} id={`${id}-panneau`} role="dialog" aria-modal={telephone} aria-labelledby={`${id}-titre`} style={panneau}>
          <div style={{ display: 'grid', gap: 'var(--e-4)', padding: 'var(--e-4)' }}>
            <div className="rangee" style={{ justifyContent: 'space-between' }}>
              <h2 ref={titre} id={`${id}-titre`} tabIndex={-1} className="panneau-titre">{TEXTES_AGENT.etiquette}</h2>
              <button type="button" className="bouton bouton-secondaire" onClick={fermer}>{TEXTES_AGENT.fermer}</button>
            </div>
            {etat.phase !== 'vide' && <p className="body-md-strong" style={{ margin: 0 }}>{etat.question}</p>}
            <div aria-live="polite">
              {etat.phase === 'en_cours' && (
                <div className="pile" style={{ gap: 'var(--e-2)' }}>
                  <p className="body-md" style={{ margin: 0 }}>{TEXTES_AGENT.enCours}</p>
                  <div className="squelette" style={{ height: 20 }} aria-hidden="true" />
                </div>
              )}
              {etat.phase === 'fini' && etat.resultat.etat === 'reponse' && <Reponse r={etat.resultat.reponse} />}
              {etat.phase === 'fini' && etat.resultat.etat === 'quota' && <p className="body-md" style={{ margin: 0 }}>{TEXTES_AGENT.quota}</p>}
              {etat.phase === 'fini' && etat.resultat.etat === 'erreur' && <p className="message-erreur">{TEXTES_AGENT.erreur}</p>}
              {etat.phase === 'fini' && etat.resultat.etat === 'coupe' && <p className="body-md" style={{ margin: 0 }}>{TEXTES_AGENT.coupe}</p>}
              {etat.phase === 'fini' && etat.resultat.etat === 'question_invalide' && <p className="message-erreur">{TEXTES_AGENT.invalide}</p>}
            </div>
          </div>
        </aside>,
        document.body,
      )}
    </div>
  );
}
