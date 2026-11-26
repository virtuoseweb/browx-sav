// Onglet « Suivi du service » de Demandes (lot S1, conception de l'écran de suivi §2.3, §2.5) : la synthèse en tête (une phrase, puis quatre cartes de
// mesure, chacune un lien qui pose le filtre État), puis une ligne par demande : nom, sujet, mode, bande d'étapes, phrase de la pire étape, date. Une
// seconde ligne dit ce qu'a fait le service puis votre équipe, sauf quand tout est vert : les verts se lisent vite, les autres se lisent.
// Composant serveur, lecture seule (l'avis se donne sur la page d'une demande). Styles : app/(app)/dossiers/suivi.css.
import { EtiquettePerimetre } from './etiquette-perimetre.tsx';
import { etiquetteSujet } from '../lib/perimetre.ts';
import Link from 'next/link';
import { BandeEtapes } from './bande-etapes.tsx';
import { dateAffichee, nomCourt, quandCourt, sujetAffiche, titreDate } from '../lib/demandes.ts';
import { nomAffiche } from '../lib/nom-affiche.ts';
import type { NomsClients } from '../lib/nom-affiche.ts';
import { phraseSimulee } from '../lib/simule.ts';
import { phraseSource, phraseSuivi, phraseSynthese } from '../lib/suivi.ts';
import type { EtatEtape, LectureSuivi, SyntheseSuivi } from '../lib/suivi.ts';
import type { LigneSuivi } from '../lib/suivi-base.ts';
import { PROCESSUS_EQUIPE } from '../lib/vocabulaire-simulations.ts';
import { DEMANDES } from '../lib/vocabulaire-equipe.ts';
import { SUIVI } from '../lib/vocabulaire-suivi.ts';

export type LiensCartes = Record<'comme_equipe' | 'different' | 'attend' | 'bloque', string>;

// Quatre cartes, deux par rangée au téléphone. Les demandes mises de côté sont dans la phrase, dans aucune carte.
export function SyntheseSuiviVue({ s, liens, etat }: { s: SyntheseSuivi; liens: LiensCartes; etat: EtatEtape | null }) {
  // Aucune demande sur la fenêtre et les filtres : l'état vide de la liste le dit, une seule fois ; jamais « 0 demande » au-dessus, ni quatre cartes
  // à zéro, ni « sur 0 comparée » (reste du lot S1).
  if (s.total === 0) return null;
  const p = s.parEtat;
  const cartes: { cle: keyof LiensCartes; titre: string; valeur: number; sous: string | null }[] = [
    { cle: 'comme_equipe', titre: SUIVI.cartes.comme, valeur: p.comme_equipe, sous: s.comparees > 0 ? SUIVI.cartes.commeSous(s.comparees) : null },
    { cle: 'different', titre: SUIVI.cartes.different, valeur: p.different, sous: s.apresDifference > 0 ? SUIVI.cartes.differentSous(s.apresDifference) : null },
    { cle: 'attend', titre: SUIVI.cartes.attend, valeur: p.attend, sous: null },
    { cle: 'bloque', titre: SUIVI.cartes.bloque, valeur: p.bloque, sous: p.bloque > 0 ? SUIVI.cartes.bloqueSous : null },
  ];
  return (
    <section className="sv-synthese" aria-labelledby="sv-titre-synthese" data-synthese-suivi>
      <h2 id="sv-titre-synthese" className="masque">{SUIVI.titreSynthese}</h2>
      <p className="body-md marge-nulle sv-phrase-synthese" data-phrase-synthese>{phraseSynthese(s)}</p>
      <ul className="sv-cartes">
        {cartes.map((c) => (
          <li key={c.cle}>
            <Link href={liens[c.cle]} className="sv-carte" data-carte-suivi={c.cle} data-etat={c.cle} aria-current={etat === c.cle ? 'true' : undefined}>
              <span className="sv-carte-titre">{c.titre}</span>
              <span className="sv-carte-valeur">{c.valeur}</span>
              {c.sous !== null && <span className="sv-carte-sous">{c.sous}</span>}
            </Link>
          </li>
        ))}
      </ul>
      {(s.jours === 90 || s.reel > 0) && (
        <p className="caption secondaire marge-nulle" data-notes-suivi>{[s.jours === 90 ? SUIVI.note90 : '', s.reel > 0 ? SUIVI.noteReel : ''].filter((x) => x !== '').join(' ')}</p>
      )}
    </section>
  );
}

// Seconde ligne : à l'étape de la pire, ce qu'a fait (ou aurait fait) le service, ce qu'a fait votre équipe, et d'où vient le verdict. Rien quand tout est vert.
export function detailSuivi(l: LectureSuivi): string | null {
  if (l.k === null || l.pire === 'comme_equipe' || l.pire === 'fait') return null;
  const e = l.etapes[l.k - 1]!;
  // Laissée ou mise de côté : la phrase de la ligne dit déjà la raison ; la répéter (« Il vous l'aurait laissée : … ») doublerait la ligne.
  const service = e.mode === 'rejeu' && l.pire !== 'bloque' && l.pire !== 'mis_de_cote' ? phraseSimulee(e.decision) : null;
  const equipe = e.processusEquipe !== null && Object.hasOwn(PROCESSUS_EQUIPE, e.processusEquipe) ? PROCESSUS_EQUIPE[e.processusEquipe]! : null;
  const t = [service, equipe, phraseSource(e.source)].filter((x): x is string => x !== null).join(' ');
  return t === '' ? null : t;
}

// Le nom court de la cliente, comme dans les autres onglets (même lecture Shopify) : rendu d'abord sans nom (un squelette), puis avec ; `noms` absent = en cours.
export function LignesSuivi({ lignes, maintenant, noms, legende, debut }: { lignes: LigneSuivi[]; maintenant: Date; noms?: NomsClients; legende: string; debut: Date }) {
  return (
    <ul className="sv-lignes" aria-label={legende} data-lignes-suivi>
      {lignes.map((l) => {
        const lu = l.lecture;
        const nom = noms === undefined ? null : nomCourt(l.client === null || noms === null ? undefined : noms[l.client]?.nom) ?? nomAffiche(noms, l.client, 'equipe');
        const detail = detailSuivi(lu);
        return (
          <li key={l.id} className="sv-ligne" data-demande={l.id} data-mode={lu.mode} data-etat={lu.pire}>
            <Link href={`/dossiers/${l.id}`}>
              <span className="sv-nom">{nom ?? <span className="squelette dm-squelette-nom" aria-label={DEMANDES.nomEnCours} />}</span>
              <span className="sv-sujet">{sujetAffiche(l.sujet)}<EtiquettePerimetre perimetre={etiquetteSujet(l.sujet)} /></span>
              <span className="sv-mode" data-mode={lu.mode}>{SUIVI.marqueurMode[lu.mode]}</span>
              <BandeEtapes etapes={lu.etapes} horsPeriode={lu.etapes.map((e) => e.le !== null && e.le.getTime() < debut.getTime())} />
              <span className="sv-phrase">{phraseSuivi(lu)}</span>
              {lu.dernierLe !== null
                ? <time className="sv-quand" dateTime={lu.dernierLe.toISOString()}>{quandCourt(lu.dernierLe, maintenant)}</time>
                : <time className="sv-quand" dateTime={l.recuLe.toISOString()} title={titreDate(l.recuSource, null)}>{dateAffichee(l.recuLe, l.recuSource, maintenant, null)}</time>}
              {detail !== null && <span className="sv-detail">{detail}</span>}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
