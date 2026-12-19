// Rendu de l'écran « Parcours » (/parcours, flux en blocs) : composants purs, sans lecture ni action (données construites par lib/flux-blocs.ts, positions lues par la
// page). Aucun formulaire : chaque réglage se fait là où il existe déjà (Réponses types, Réglages, écran des flux de l'administration).
import Link from 'next/link';
import type { ReactNode } from 'react';
import { Section } from '../lib/affichage.tsx';
import { PHRASE_SANS_REGLE, motMarche, motMode } from '../lib/flux-blocs.ts';
import type { ActionVue, BlocModele, FluxEnBlocs, Lu } from '../lib/flux-blocs.ts';

function Bloc({ titre, children }: { titre: string; children: ReactNode }) {
  return (
    <div className="fb-bloc" data-bloc={titre}>
      <p className="carte-libelle marge-nulle">{titre}</p>
      {children}
    </div>
  );
}

export function CarteModele({ m }: { m: BlocModele }) {
  return (
    <li className="carte fb-modele" data-code={m.code}>
      <Bloc titre="Quand"><p className="marge-nulle">{m.quand}</p></Bloc>
      {m.verifie.length > 0 && <Bloc titre="Le service vérifie"><ul className="marge-nulle">{m.verifie.map((v) => <li key={v}>{v}</li>)}</ul></Bloc>}
      <Bloc titre="Il répond">
        <p className="marge-nulle fb-nom">{m.nom}</p>
        {m.lien !== null
          ? <Link className="bouton bouton-secondaire fb-lien" href={m.lien} data-lien-modele={m.code}>Voir ou modifier le texte</Link>
          : <p className="caption secondaire marge-nulle">Texte réglé par Simon.</p>}
      </Bloc>
      {m.fait.length > 0 && <Bloc titre="Il fait"><ul className="marge-nulle">{m.fait.map((f) => <li key={f}>{f}</li>)}</ul></Bloc>}
    </li>
  );
}

// Un sujet de plus de REPONSES_REPLIEES_AU_DELA réponses est replié (l'écran faisait plus de 20 000 px) ; le sommaire mène au titre du sujet.
export const REPONSES_REPLIEES_AU_DELA = 3;

export function SectionFlux({ f, r }: { f: FluxEnBlocs; r: Lu }) {
  const marche = f.marcheCle === null ? null : motMarche(r, f.marcheCle);
  return (
    <Section titre={f.nom} id={`fb-${f.cle}`}>
      {f.modeCle !== null && (
        <p className="marge-nulle" data-mode={f.cle}>
          Ce sujet : <strong>{motMode(r, f.modeCle)}</strong>
          {marche !== null && <> · <strong>{marche}</strong></>}
          {f.reglage !== null && <> · <Link href={f.reglage}>Changer dans Réglages</Link></>}
          {f.marche !== null && <> · <Link href={f.marche}>Marche ou arrêt</Link></>}
        </p>
      )}
      {f.modeles.length > REPONSES_REPLIEES_AU_DELA ? (
        <details className="fb-replie" data-replie={f.cle}>
          <summary className="bouton bouton-secondaire"><span className="fb-ferme">Voir les {f.modeles.length} réponses</span><span className="fb-ouvert">Replier</span></summary>
          <ul className="fb-liste">{f.modeles.map((m) => <CarteModele key={m.code} m={m} />)}</ul>
        </details>
      ) : <ul className="fb-liste">{f.modeles.map((m) => <CarteModele key={m.code} m={m} />)}</ul>}
    </Section>
  );
}

export function ActionsService({ actions }: { actions: readonly ActionVue[] }) {
  return (
    <Section titre="Ce que le service peut faire" id="fb-actions">
      <p className="marge-nulle secondaire">Chaque action a une position : coupée, à confirmer par une personne, ou automatique.</p>
      <ul className="fb-liste">
        {actions.map((a) => (
          <li key={a.cle} className="carte fb-action" data-action={a.cle}>
            <p className="marge-nulle"><strong>{a.libelle}</strong> : {a.position} <span className="caption secondaire">(par défaut : {a.defaut})</span></p>
            {a.lien !== null && <Link href={a.lien}>Changer dans Réglages</Link>}
          </li>
        ))}
      </ul>
    </Section>
  );
}

export function EcranFlux({ flux, actions, r }: { flux: readonly FluxEnBlocs[]; actions: readonly ActionVue[]; r: Lu }) {
  return (
    <div className="fb-ecran">
      <p className="marge-nulle" data-sans-regle>{PHRASE_SANS_REGLE}</p>
      {r === null && <p className="marge-nulle secondaire" data-illisible>Je n’arrive pas à lire les réglages : les positions sont marquées « Illisible ».</p>}
      <nav aria-label="Sujets" className="fb-sommaire">
        <ul>{flux.map((f) => <li key={f.cle}><a href={`#fb-${f.cle}`}>{f.nom}</a> <span className="caption secondaire">({f.modeles.length})</span></li>)}</ul>
      </nav>
      {flux.map((f) => <SectionFlux key={f.cle} f={f} r={r} />)}
      <ActionsService actions={actions} />
    </div>
  );
}
