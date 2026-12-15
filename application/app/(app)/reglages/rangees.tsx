// Une rangée par entrée de l'inventaire, selon son genre (conception `h12/reglages-h13.md` §3 à §5). L'équipe voit un état, une phrase et au plus un
// geste ; Simon voit en plus le contrôle à positions et ses panneaux. Toute phrase d'effet vient du code : carteAction (lib/actions-reglages.ts →
// core/gestes.ts effetReel), phraseEtat (sujets), phrasesPlafond, PREUVE_TEXTE et PREUVE_EFFET ; les phrases fixes, de l'inventaire.
import Link from 'next/link';
import type { ReactNode } from 'react';
import { MOTS_PERIMETRE, PREUVE_EFFET, PREUVE_TEXTE, perimetreVuParLEquipe, phrasesPlafond } from '../../../lib/actions-reglages.ts';
import type { CarteAction } from '../../../lib/actions-reglages.ts';
import { FAMILLE_SUJET, phraseSujet } from '../../../lib/etat-service.ts';
import type { PhraseEtat } from '../../../lib/etat-service.ts';
import { MODELES_AGENT, etatEnvois } from '../../../lib/journal-reglages.ts';
import { MODE_PASSAGE } from '../../../lib/libelles.ts';
import { texteSurPourEquipe } from '../../../lib/mots-equipe.ts';
import {
  ETIQUETTES_EQUIPE,
  ETAT_SUJET_EQUIPE, FAIT_REGLAGE_AUTRE, FAIT_REGLAGE_EQUIPE, INCHANGE_REGLAGE, MODELE_EQUIPE, PHRASES as PHRASES_EQUIPE, REGLAGES_EQUIPE,
} from '../../../lib/vocabulaire-equipe.ts';
import { dollars } from '../../../lib/vocabulaire-couts.ts';
import { CLES_PLAFONDS_BASE, CLES_PLAFONDS_REMBOURSEMENT, SANS_PLAFOND } from '../../../../core/gestes-positions.ts';
import type { PerimetreRemboursement } from '../../../../core/gestes-positions.ts';
import { euros } from '../../../../core/remboursement.ts';
import { sensDuChangement } from '../../../../store/reglages.ts';
import type { ReglageAffiche, Role } from '../../../../store/reglages.ts';
import { MODELES_AGENT_BASE, MODES_PASSAGE } from '../../../../store/schema.ts';
import { LEVEES_TOUTES } from '../../../../core/route/types.ts';
import { POSITIONS_ETIQUETTE, SUJET_SANTE } from '../../../../core/etiquettes.ts';
import { Case, ChampValeur, Etat, GesteConfirme, ILLISIBLE_REGLAGE, MessageReglage, Panneau, Positions, Rangee, SousRangee, idPanneau, typo } from './gabarits.tsx';
import type { Action } from './gabarits.tsx';
import { texteDuRefus } from './refus-reglage.ts';
import { FormulairePhrases } from './formulaire-phrases.tsx';
import type { ActionPhrases } from './formulaire-phrases.tsx';
import {
  baisseEquipe, cleDeAncre, entree, equipeVoitRangee, familleEffet, gesteEquipeVu, phraseArretActions, protege, reponsesSeules, retenueDuReglage, sansEffetParDependance, sousRangees,
} from './inventaire.ts';
import type { Entree } from './inventaire.ts';
import type { UsageAgent } from './lecture.ts';

export type Retour = Readonly<Record<string, string | string[] | undefined>>;
export interface Contexte {
  r: Readonly<Record<string, ReglageAffiche>>;
  q: Retour; // retour d'un changement (?fait, ?inchange, ?refus&a) : rendu dans la rangée qu'il touche
  role: Role;
  action: Action;
  phrases: ActionPhrases; // phrases de Futurlog : action à état (formulaire-phrases.tsx), la saisie refusée revient dans le formulaire
  etat: PhraseEtat;
  cartes: ReadonlyMap<string, CarteAction>; // par clé de position
  usage: UsageAgent | null;
  depenseMois: number | null;
  reclamationValidee?: boolean; // le texte de T66 validé (lecture.ts) : condition de la réponse sur une réclamation dans « Part sans votre clic »
  relanceValidee?: boolean; // un texte de relance validé (lecture.ts) : condition de la relance dans « Part sans votre clic »
}

const OUI_NON = (e: Entree) => [{ valeur: 'oui', mot: e.mots?.oui ?? 'Ouvert' }, { valeur: 'non', mot: e.mots?.non ?? 'Coupé' }];
const nombre = (n: number): string => new Intl.NumberFormat('fr-FR').format(n);
const argent = (cle: string): boolean => cle.endsWith('_centimes');
const POSITIONS_ACTION = [{ valeur: 'coupe', mot: 'Coupé' }, { valeur: 'confirme', mot: 'À confirmer' }, { valeur: 'auto', mot: 'Automatique' }];
const EFFET_COUPE = 'Plus rien n’est préparé ni fait pour cette action, même une fiche déjà confirmée qui n’a pas commencé.';
// « (par défaut) » : pour Simon seulement (l'équipe n'en fait rien), sauf la relance, que l'équipe règle (docs/ux-equipe.md §3.8).
const parDefautVu = (c: Contexte, absent: boolean): boolean => c.role === 'admin' && absent;
// Délais que l'équipe règle dans les deux sens (un délai ne fait partir aucun message seul : store/reglages.ts sensDuChangement).
const DELAIS_JOURS = ['relance_delai_jours_ouvres', 'cloture_apres_relance_jours_ouvres'];
const un = (q: Retour, k: string): string | null => (typeof q[k] === 'string' ? q[k] : null);

// Retour d'un changement, dans la rangée (ou sous-rangée) qu'il touche, sous son état : la redirection mène à `#r-<ancre>` (commandes-reglages.ts).
export function RetourRangee({ q, ancre, role }: { q: Retour; ancre: string; role: Role }) {
  const [refus, fait, inchange] = [un(q, 'refus'), un(q, 'fait'), un(q, 'inchange')];
  if ((refus !== null ? un(q, 'a') : fait ?? inchange) !== ancre) return null;
  const cle = cleDeAncre(ancre);
  if (refus !== null) return <MessageReglage texte={texteDuRefus(refus, cle)} famille="etat-echec" alerte code={refus} />;
  if (fait !== null) {
    const nom = cle === null ? '' : entree(cle)?.libelle ?? '';
    const t = role === 'admin' ? `Enregistré et journalisé : ${nom}.` : texteSurPourEquipe((cle === null ? undefined : FAIT_REGLAGE_EQUIPE[cle]) ?? FAIT_REGLAGE_AUTRE, FAIT_REGLAGE_AUTRE);
    return <MessageReglage texte={t} famille="etat-envoi" alerte={false} code="fait" />;
  }
  return <MessageReglage texte={INCHANGE_REGLAGE} famille="etat-ombre" alerte={false} code="inchange" />;
}
const retourDe = (e: Entree, c: Contexte) => <RetourRangee q={c.q} ancre={e.ancre} role={c.role} />;

// Panneaux de Simon pour chaque valeur autre que la courante (ou toutes si la valeur est illisible).
function panneaux(e: Entree, c: Contexte, valeurs: readonly { valeur: string; mot: string }[], effet: (v: string) => string, extra?: (v: string) => { verifie?: string; arret?: boolean; titre?: string }) {
  if (c.role !== 'admin') return null;
  const courante = c.r[e.cle]?.effective ?? null;
  return valeurs.filter((v) => v.valeur !== courante).map((v) => (
    <Panneau key={v.valeur} ancre={e.ancre} valeur={v.valeur} effet={effet(v.valeur)} oui={ouiDe(e, v.valeur, v.mot)} action={c.action}
      protege={protege(e.cle, v.valeur)} nom={e.libelle} arrete={sensDuChangement(e.cle, c.r[e.cle]?.brute ?? null, v.valeur) === 'arret'} {...extra?.(v.valeur)} />
  ));
}
// Bouton du panneau : le verbe de l'effet (« Oui, couper », « Oui, passer en automatique »).
function ouiDe(e: Entree, valeur: string, mot: string): string {
  if (e.genre === 'pause_sujet') return valeur === 'ouvert' ? 'Oui, mettre en pause' : 'Oui, reprendre';
  if (e.genre === 'arret_actions') return valeur === 'ouvert' ? 'Oui, arrêter' : 'Oui, lever l’arrêt';
  if (e.genre === 'preuve') return valeur === 'oui' ? 'Oui, poser la preuve' : 'Oui, retirer la preuve';
  if (valeur === 'auto') return 'Oui, passer en automatique';
  if (valeur === 'coupe' || valeur === 'non') return 'Oui, couper';
  if (valeur === 'oui') return 'Oui, ouvrir';
  return `Oui, passer à « ${mot} »`;
}
const controleSimon = (e: Entree, c: Contexte, valeurs: readonly { valeur: string; mot: string }[]) =>
  (c.role === 'admin' ? <Positions ancre={e.ancre} libelle={e.libelle} valeurs={valeurs} courante={c.r[e.cle]?.effective ?? null} /> : null);

// Geste de l'équipe, s'il existe (un arrêt jugé par le magasin) : bouton, phrase qui nomme l'effet, « Oui, … ».
function gesteDeLEquipe(e: Entree, c: Contexte, destructif = false): ReactNode {
  if (c.role === 'admin') return null;
  const lu = c.r[e.cle];
  const vers = lu === undefined ? null : gesteEquipeVu(e, lu.brute, lu.effective, c.cartes); // arrêt des actions : seulement s'il y a quelque chose à arrêter
  if (vers === null || e.equipeBouton === undefined || e.equipeEffet === undefined) return null;
  return <GesteConfirme ancre={e.ancre} valeur={vers} bouton={e.equipeBouton} oui={destructif ? 'Oui, arrêter' : REGLAGES_EQUIPE.ouiCouper} effet={e.equipeEffet} destructif={destructif} action={c.action} />;
}

const infobulle = (e: Entree, c: Contexte): string | undefined => (c.role === 'admin' ? e.cle : undefined);

function Interrupteur({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle]!;
  const v = lu.effective;
  const envois = e.cle === 'envoi_manuel_actif' || e.cle === 'envoi_actif' ? etatEnvois(c.etat, v) : null;
  const pause = envois === 'pause';
  const etat = v === null ? <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} />
    : pause ? <Etat famille="etat-echec" mot={REGLAGES_EQUIPE.enPause} />
      : <Etat famille={v === 'oui' ? 'etat-envoi' : 'etat-clos'} mot={e.mots?.[v] ?? v} parDefaut={parDefautVu(c, lu.brute === null)} />;
  const phrase = pause ? (e.cle === 'envoi_manuel_actif' ? REGLAGES_EQUIPE.envoisPausePhrase : 'Le service est en pause : rien ne part.') : v === null ? null : e.phrases?.[v];
  const usage = e.cle === 'agent_actif' && c.usage !== null ? REGLAGES_EQUIPE.usageEquipe(c.usage.questionsEquipe) : e.cle === 'agent_actif' ? REGLAGES_EQUIPE.usageIllisible : null;
  const sous = sousRangees(e.ancre);
  const sansEffet = sansEffetParDependance(e.cle, c.r);
  // Vos envois ouverts : quand vos réponses partent (phraseEtat, même lecture que la barre d'état), dans cette rangée et nulle part ailleurs.
  const quand = e.cle === 'envoi_manuel_actif' && v === 'oui' && !pause ? c.etat.vosReponses : null;
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} etat={etat} retour={retourDe(e, c)}
      controle={controleSimon(e, c, OUI_NON(e)) ?? gesteDeLEquipe(e, c)}
      panneaux={panneaux(e, c, OUI_NON(e), (x) => e.effets?.[x] ?? '')} sous={sous.map((s) => <Sous key={s.ancre} e={s} c={c} />)}>
      {sansEffet !== null && <p className="marge-nulle secondaire" data-sans-effet="">{typo(sansEffet)}</p>}
      {phrase !== undefined && phrase !== null && <p className="marge-nulle secondaire">{typo(phrase)}</p>}
      {quand !== null && <p className="marge-nulle rg-usage" data-vos-reponses>{typo(quand)}</p>}
      {usage !== null && <p className="marge-nulle rg-usage">{usage}</p>}
      {e.cle === 'envoi_actif' && c.role !== 'admin' && !pause && <p className="caption secondaire marge-nulle">Pour tout arrêter : « Mettre en pause », en haut de la page.</p>}
    </Rangee>
  );
}

function Sujet({ e, c }: { e: Entree; c: Contexte }) {
  const flux = e.cle.slice('mode_'.length);
  const s = c.etat.sujets.find((x) => x.flux === flux);
  const etat = s !== undefined ? <Etat famille={FAMILLE_SUJET[s.etat]} mot={s.texte} />
    : c.etat.cas === 'pause' ? <Etat famille="etat-echec" mot={REGLAGES_EQUIPE.enPause} /> : <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} />;
  const valeurs = MODES_PASSAGE.map((m) => ({ valeur: m, mot: ETAT_SUJET_EQUIPE[m === 'ombre' ? 'observe' : m === 'brouillon' ? 'prepare' : 'repond'] }));
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} etat={etat} filet={s?.etat === 'repond'} retour={retourDe(e, c)}
      controle={controleSimon(e, c, valeurs) ?? gesteDeLEquipe(e, c)} panneaux={panneaux(e, c, valeurs, (x) => e.effets?.[x] ?? '')}
      sous={c.role === 'admin' && sousRangees(e.ancre).map((x) => <Sous key={x.ancre} e={x} c={c} />)}>
      {s !== undefined && <p className="marge-nulle secondaire" data-phrase-sujet>{typo(phraseSujet(flux, s.etat))}</p>}
    </Rangee>
  );
}

function ActionReglee({ e, c }: { e: Entree; c: Contexte }) {
  const carte = c.cartes.get(e.cle)!;
  const f = familleEffet(carte.effet.code, carte.action);
  const admin = c.role === 'admin';
  // Panneaux de Simon : l'effet réel de chaque position, réglages actuels (carteAction → effetReel), jamais une phrase fixe.
  const effet = (v: string): string => (v === 'auto' ? carte.effetSiAuto ?? carte.effet.phrase : v === 'coupe' ? EFFET_COUPE : carte.effetSiConfirme ?? carte.effet.phrase);
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} filet={f.filet} retour={retourDe(e, c)}
      etat={<Etat famille={f.famille} mot={f.mot} parDefaut={parDefautVu(c, carte.parDefaut && carte.effet.code !== 'illisible')} />}
      controle={controleSimon(e, c, POSITIONS_ACTION) ?? gesteDeLEquipe(e, c)} panneaux={panneaux(e, c, POSITIONS_ACTION, effet)}
      sous={sousRangees(e.ancre).map((s) => <Sous key={s.ancre} e={s} c={c} />)}>
      <p className="marge-nulle rg-effet" data-effet-reel={carte.effet.code}>{typo(admin ? carte.effet.phrase : carte.effetEquipe)}</p>
      {(admin ? carte.complements : carte.complementsEquipe).length > 0 && (
        <ul className="rg-complements">{(admin ? carte.complements : carte.complementsEquipe).map((x) => <li key={x}>{typo(x)}</li>)}</ul>
      )}
    </Rangee>
  );
}

// Sous-rangées : renvoi après une perte, fiches remboursées, destinataires des alertes, pause d'un sujet (Simon).
function Sous({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle]!;
  const v = lu.effective;
  if (e.genre === 'perimetre') {
    const carte = c.cartes.get('geste_remboursement');
    const p = carte?.perimetre;
    // L'équipe ne voit le périmètre que si le service rembourse lui-même (equipeVoitRangee) : sinon la carte dit déjà qui rembourse.
    if (carte === undefined || p === undefined || (c.role !== 'admin' && !equipeVoitRangee(e, c.cartes))) return null;
    const valeurs = (Object.keys(MOTS_PERIMETRE) as PerimetreRemboursement[]).map((v) => ({ valeur: v, mot: MOTS_PERIMETRE[v] }));
    const phrase = c.role === 'admin' || !perimetreVuParLEquipe(carte) ? p.phrase : p.equipe!;
    return (
      <SousRangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} retour={retourDe(e, c)}
        etat={<Etat famille={p.valeur === null ? 'etat-echec' : 'etat-clos'} mot={p.valeur === null ? ILLISIBLE_REGLAGE : MOTS_PERIMETRE[p.valeur]} parDefaut={parDefautVu(c, p.parDefaut)} />}
        controle={controleSimon(e, c, valeurs)}
        panneaux={panneaux(e, c, valeurs, (v) => p.effets[v as PerimetreRemboursement], () => ({ titre: 'ce qui change' }))}>
        <p className="marge-nulle secondaire" data-effet-perimetre>{typo(phrase)}</p>
      </SousRangee>
    );
  }
  if (e.genre === 'liste') {
    const n = v === null ? null : v === '' ? 0 : v.split(',').length;
    return (
      <SousRangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} retour={retourDe(e, c)}
        etat={<Etat famille={n === null ? 'etat-echec' : n === 0 ? 'etat-attention' : 'etat-clos'} mot={n === null ? ILLISIBLE_REGLAGE : n === 0 ? 'Personne : aucune alerte ne part' : `${n} adresse${n > 1 ? 's' : ''} de l’équipe`} />}
        controle={c.role === 'admin' ? <Destinataires e={e} c={c} /> : gesteDeLEquipe(e, c)} />
    );
  }
  const valeurs = e.genre === 'pause_sujet' ? [{ valeur: 'ferme', mot: 'Pas en pause' }, { valeur: 'ouvert', mot: 'En pause' }] : OUI_NON(e);
  const mot = v === null ? ILLISIBLE_REGLAGE : e.mots?.[v] ?? v;
  const famille = v === null || v === 'ouvert' ? 'etat-echec' : v === 'oui' ? 'etat-attention' : 'etat-clos';
  return (
    <SousRangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} retour={retourDe(e, c)}
      etat={<Etat famille={famille} mot={mot} parDefaut={parDefautVu(c, lu.brute === null && v !== null)} />}
      controle={controleSimon(e, c, valeurs)}
      panneaux={panneaux(e, c, valeurs, (x) => e.effets?.[x] ?? '', (x) => (e.genre === 'pause_sujet' && x === 'ferme'
        ? { verifie: 'Le jeu d’or passe à 0 erreur et les 20 dernières actions en ombre de ce sujet ont été vérifiées.' } : { arret: x === 'ouvert' }))}>
      {v !== null && e.phrases?.[v] !== undefined && <p className="marge-nulle secondaire">{typo(e.phrases[v])}</p>}
    </SousRangee>
  );
}

function Destinataires({ e, c }: { e: Entree; c: Contexte }) {
  const v = c.r[e.cle]!.effective;
  return (
    <details className="rg-geste" data-champ={e.ancre}>
      <summary className="bouton bouton-secondaire"><span className="rg-geste-ferme">Changer</span><span className="rg-geste-ouvert">{REGLAGES_EQUIPE.annuler}</span></summary>
      <form action={c.action} className="rg-confirmation">
        <input type="hidden" name="a" value={e.ancre} />
        <input type="hidden" name="confirme" value="oui" />
        <label className="rg-champ">
          <span className="rg-etiquette">Adresses de l’équipe, une par ligne (10 au plus)</span>
          <textarea className="champ" name="valeur" rows={4} spellCheck={false} autoComplete="off" defaultValue={(v ?? '').split(',').join('\n')} />
        </label>
        <p className="marge-nulle">{e.effets?.[''] ?? ''}</p>
        <button type="submit" className="bouton bouton-secondaire">Enregistrer</button>
      </form>
    </details>
  );
}

function ArretActions({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle]!;
  const v = lu.effective;
  const valeurs = [{ valeur: 'ferme', mot: e.mots!.ferme! }, { valeur: 'ouvert', mot: e.mots!.ouvert! }];
  const phrase = phraseArretActions(v, c.cartes);
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} retour={retourDe(e, c)}
      etat={<Etat famille={v === null || v === 'ouvert' ? 'etat-echec' : 'etat-clos'} mot={v === null ? ILLISIBLE_REGLAGE : e.mots![v]!} parDefaut={parDefautVu(c, lu.brute === null && v !== null)} />}
      controle={controleSimon(e, c, valeurs) ?? gesteDeLEquipe(e, c, true)}
      panneaux={panneaux(e, c, valeurs, (x) => e.effets?.[x] ?? '', (x) => (x === 'ferme' ? { verifie: 'J’ai vérifié les dernières actions et leurs plafonds.' } : { arret: true }))}>
      {phrase !== null && <p className="marge-nulle secondaire" data-phrase-arret>{typo(phrase)}</p>}
    </Rangee>
  );
}

// Valeur d'un nombre ou d'un plafond : en euros pour les centimes, « Pas encore fixée » pour un plafond absent (la phrase dessous dit que rien ne part seul).
const PAS_FIXEE = 'Pas encore fixée';
function valeurLue(e: Entree, v: string): string {
  if (v === 'aucun') return PAS_FIXEE;
  if (v === SANS_PLAFOND) return 'Sans plafond';
  if (argent(e.cle)) return euros(Number(v));
  if (DELAIS_JOURS.includes(e.cle)) return REGLAGES_EQUIPE.relanceJours(Number(v));
  const u = typeof e.unite === 'string' ? e.unite : e.unite?.[Number(v) > 1 ? 1 : 0];
  return `${nombre(Number(v))}${u === undefined ? '' : ` ${u}`}`;
}

// Baisser une limite (équipe) : un arrêt pour le magasin ; la remonter reste à Simon.
const EFFET_BAISSE = 'La nouvelle limite s’applique dès la tournée suivante. Seul Simon peut la remonter.';
function Nombre({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle]!;
  const v = lu.effective;
  const plafond = e.genre === 'plafond';
  // Phrases d'effet du code (phrasesPlafond) pour les plafonds et les limites de la réponse tirée de la base ; les autres, de l'inventaire. Aucun repli
  // générique : une limite sans phrase n'en affiche pas. « Au-delà » seulement quand une valeur est fixée.
  const ph = plafond || CLES_PLAFONDS_BASE.includes(e.cle) ? phrasesPlafond(e.cle) : null;
  const duCode = v === null ? undefined : v === 'aucun' ? ph?.sans : v === SANS_PLAFOND ? ph?.sansLimite : ph?.avec;
  const sansPlafondPossible = plafond && CLES_PLAFONDS_REMBOURSEMENT.includes(e.cle) && c.role === 'admin';
  const phrase = (duCode !== undefined && duCode !== '' ? duCode : undefined) ?? (e.cle === 'relance_delai_jours_ouvres' ? REGLAGES_EQUIPE.relancePhrase
    : v === null ? undefined : e.phrases?.[v] ?? e.phrases?.['*']);
  const relance = DELAIS_JOURS.includes(e.cle);
  // Équipe : la relance dans les deux sens (illisible : seul Simon la remplace, magasin) ; une limite qu'elle peut baisser, jusqu'à la valeur moins un.
  const baisse = c.role === 'admin' ? null : baisseEquipe(e, lu.brute, v);
  const peutChanger = c.role === 'admin' || (relance && v !== null) || baisse !== null;
  const b = baisse ?? e.bornes!;
  const euroBornes = argent(e.cle) ? { min: euros(b.min), max: euros(b.max) } : undefined;
  const volume = e.cle === 'agent_jetons_jour' && c.usage !== null && v !== null
    ? `Aujourd’hui : ${Math.min(100, Math.round((c.usage.jetonsEquipe / Number(v)) * 100))} % utilisé.` : null;
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)}
      etat={v === null ? <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} />
        : <span className="rg-etat"><span className={v === 'aucun' ? 'rg-valeur-vide' : 'rg-valeur'}>{valeurLue(e, v)}</span>{lu.brute !== v && v !== 'aucun' && (c.role === 'admin' || relance) && <span className="caption secondaire">{REGLAGES_EQUIPE.parDefaut}</span>}</span>}
      retour={retourDe(e, c)}
      controle={peutChanger ? (
        <div className="rg-gestes">
          <ChampValeur ancre={e.ancre} libelle={argent(e.cle) ? 'Montant en euros' : relance ? REGLAGES_EQUIPE.relanceChamp : baisse !== null ? 'Nouvelle limite, plus basse' : 'Nombre'} bornes={b}
            actuelle={v === 'aucun' || v === SANS_PLAFOND ? null : baisse !== null ? String(baisse.max) : v} effet={baisse !== null ? EFFET_BAISSE : ph?.fixer ?? 'Le nouveau nombre s’applique dès la tournée suivante.'}
            protege={plafond} euros={euroBornes} action={c.action} bouton={baisse !== null ? 'Baisser' : plafond && (v === 'aucun' || v === SANS_PLAFOND) ? 'Fixer' : 'Changer'} />
          {plafond && c.role === 'admin' && v !== 'aucun' && v !== null && <a className="rg-lien" href={`#${idPanneau(e.ancre, 'aucun')}`}>Retirer la limite</a>}
          {sansPlafondPossible && v !== SANS_PLAFOND && v !== null && <a className="rg-lien" href={`#${idPanneau(e.ancre, SANS_PLAFOND)}`}>Mettre sans plafond</a>}
        </div>
      ) : null}
      panneaux={<>
        {plafond && c.role === 'admin' && v !== 'aucun' && v !== null
          ? <Panneau ancre={e.ancre} valeur="aucun" effet={ph!.retirer} oui="Oui, retirer la limite" action={c.action} protege /> : null}
        {sansPlafondPossible && v !== SANS_PLAFOND && v !== null
          ? <Panneau ancre={e.ancre} valeur={SANS_PLAFOND} effet={ph!.mettreSansLimite!} oui="Oui, mettre sans plafond" action={c.action} protege /> : null}
      </>}>
      {phrase !== undefined && <p className="marge-nulle secondaire">{typo(phrase)}</p>}
      {volume !== null && <p className="marge-nulle rg-usage">{volume}</p>}
    </Rangee>
  );
}

// Deux valeurs fixes (`valeurs`) : la position d'une réponse de la conversation (coupé ou automatique) ou l'issue d'une attente sans réponse. L'équipe ne
// peut poser que l'arrêt (`equipeVers`, jugé par le magasin) ; l'autre valeur est à Simon, avec le panneau qui nomme l'effet (`automatique` : panneau renforcé).
// « Une fois ouverte : » ne précède que la position automatique, celle que la retenue empêche (revue de l'intégration, constat 18) ; la phrase qui suit
// les deux-points commence par une minuscule.
const minuscule = (s: string) => s.replace(/^./, (x) => x.toLocaleLowerCase('fr-FR'));
function DeuxPositions({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle]!;
  const v = lu.effective;
  const valeurs = e.valeurs!.map((x) => ({ valeur: x, mot: e.mots![x]! }));
  // Le trait d'encre et l'état d'envoi, seulement pour ce qui part réellement seul (la même condition que la tête, reponsesSeules) ; une position
  // automatique que ses portes retiennent, ou qui n'écrit à personne (« Merci » seul), reste « à regarder ».
  const part = reponsesSeules(c.r, undefined, c.relanceValidee === true, c.reclamationValidee === true).some((x) => x.ancre === e.ancre);
  const retenue = retenueDuReglage(e.cle);
  const sansEffet = sansEffetParDependance(e.cle, c.r);
  const famille = v === null ? 'etat-echec' : part ? 'etat-envoi' : v === 'auto' || v === 'clore' || v === 'envoi' ? 'etat-attention' : 'etat-clos';
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} filet={part} retour={retourDe(e, c)}
      etat={v === null ? <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} /> : <Etat famille={famille} mot={e.mots![v] ?? v} parDefaut={parDefautVu(c, lu.brute === null)} />}
      controle={controleSimon(e, c, valeurs) ?? gesteDeLEquipe(e, c)}
      panneaux={panneaux(e, c, valeurs, (x) => (retenue && x === 'auto' ? `${retenue.phrase} ${retenue.suite} ${minuscule(e.effets?.[x] ?? '')}` : e.effets?.[x] ?? ''))}>
      {retenue && <p className="marge-nulle secondaire" data-sans-effet="">{typo(retenue.phrase)}</p>}
      {sansEffet !== null && <p className="marge-nulle secondaire" data-sans-effet="">{typo(sansEffet)}</p>}
      {v !== null && sansEffet === null && e.phrases?.[v] !== undefined && <p className="marge-nulle secondaire">{typo(retenue && v === 'auto' ? `${retenue.suite} ${minuscule(e.phrases[v]!)}` : e.phrases[v]!)}</p>}
    </Rangee>
  );
}

// Lot V4 : brouillons de la marque ouverts (T19 à T22). Simon saisit les codes (panneau) ; l'équipe ne peut que tout fermer (un arrêt, jugé par le magasin).
function Brouillons({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle]!;
  const v = lu.effective;
  const n = v === null ? null : v === '' ? 0 : v.split(',').length;
  // L'équipe lit le nom de la réponse type (vocabulaire-equipe.ts MODELE_EQUIPE), jamais son code ; Simon lit les codes qu'il saisit.
  const noms = v === null || v === '' ? [] : v.split(',').map((code) => (c.role === 'admin' ? code : MODELE_EQUIPE[code] ?? PHRASES_EQUIPE.motifALire));
  const mot = n === null ? ILLISIBLE_REGLAGE : n === 0 ? 'Tous fermés' : `${noms.join(', ')} ouvert${n > 1 ? 's' : ''}`;
  const phrase = v === null ? undefined : e.phrases?.[v === '' ? '' : '*'];
  const part = reponsesSeules(c.r, undefined, c.relanceValidee === true, c.reclamationValidee === true).some((x) => x.ancre === e.ancre);
  const id = `champ-${e.ancre}`;
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} filet={part} retour={retourDe(e, c)}
      etat={<Etat famille={n === null ? 'etat-echec' : n === 0 ? 'etat-clos' : part ? 'etat-envoi' : 'etat-attention'} mot={mot} parDefaut={parDefautVu(c, lu.brute === null)} />}
      controle={c.role === 'admin' ? (
        <details className="rg-geste" data-champ={e.ancre}>
          <summary className="bouton bouton-secondaire"><span className="rg-geste-ferme">Changer</span><span className="rg-geste-ouvert">{REGLAGES_EQUIPE.annuler}</span></summary>
          <form action={c.action} className="rg-confirmation rg-conf-protege">
            <input type="hidden" name="a" value={e.ancre} />
            <input type="hidden" name="confirme" value="oui" />
            <p className="rg-conf-titre">{`${e.libelle}\u00a0: ce qui change`}</p>
            <label className="rg-champ" htmlFor={id}>
              <span className="rg-etiquette">Codes des brouillons à ouvrir, séparés par une virgule (T19, T20, T21 ou T22 ; vide : tous fermés)</span>
              <input id={id} className="champ" name="valeur" spellCheck={false} autoComplete="off" defaultValue={v ?? ''} />
            </label>
            <p className="marge-nulle" data-effet>{typo(e.effets?.['*'] ?? '')}</p>
            <Case name="panneau" texte="J’ai lu ce qui partira seul." />
            <button type="submit" className="bouton bouton-secondaire">Enregistrer</button>
          </form>
        </details>
      ) : gesteDeLEquipe(e, c)}>
      {phrase !== undefined && <p className="marge-nulle secondaire">{typo(phrase)}</p>}
    </Rangee>
  );
}

function Choix({ e, c }: { e: Entree; c: Contexte }) {
  const v = c.r[e.cle]!.effective;
  const valeurs = e.cle === 'mode_cron'
    ? MODES_PASSAGE.map((m) => ({ valeur: m, mot: MODE_PASSAGE[m].libelle.replace(/^./, (x) => x.toLocaleUpperCase('fr-FR')) }))
    : e.cle === 'moteur_levees' ? [{ valeur: '', mot: 'Aucune' }, { valeur: LEVEES_TOUTES, mot: 'Toutes' }]
    : e.cle === 'recours_motifs' ? [{ valeur: '', mot: 'Toutes (hors exclusions dures)' }]
    : MODELES_AGENT_BASE.map((m) => ({ valeur: m, mot: MODELES_AGENT[m] ?? m }));
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={e.cle} retour={retourDe(e, c)}
      etat={v === null ? <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} /> : <Etat famille="etat-clos" mot={valeurs.find((x) => x.valeur === v)?.mot ?? v} parDefaut={c.r[e.cle]!.brute === null} />}
      controle={controleSimon(e, c, valeurs)} panneaux={panneaux(e, c, valeurs, (x) => e.effets?.[x] ?? e.effets?.['*'] ?? '')} />
  );
}

function Preuve({ e, c }: { e: Entree; c: Contexte }) {
  const v = c.r[e.cle]!.effective;
  const valeurs = OUI_NON(e);
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={e.cle} retour={retourDe(e, c)}
      etat={v === null ? <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} /> : <Etat famille={v === 'oui' ? 'etat-envoi' : 'etat-clos'} mot={e.mots![v]!} />}
      controle={controleSimon(e, c, valeurs)}
      panneaux={panneaux(e, c, valeurs, (x) => (x === 'oui' ? PREUVE_EFFET[e.cle]! : 'Le service ne fait plus cet appel lui-même : une personne s’en charge de nouveau.'))}>
      <p className="marge-nulle secondaire">{PREUVE_TEXTE[e.cle]}</p>
    </Rangee>
  );
}

// Clé lue hors de CLES_REGLABLES : la valeur en vigueur, sans commande (lot R2).
function Lecture({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle];
  const v = lu?.effective ?? null;
  const texte = v === null ? null : e.cle === 'plafond_cout_mensuel_usd' ? (v === 'aucun' ? PAS_FIXEE : `${dollars(Number(v))} par mois`)
    : e.mots?.[v] ?? v;
  const phraseLue = v === null ? undefined : e.phrases?.[v] ?? e.phrases?.['*'];
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)}
      etat={texte === null ? <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} />
        : <span className="rg-etat"><span className={v === 'aucun' ? 'rg-valeur-vide' : 'rg-valeur'}>{texte}</span>{parDefautVu(c, lu?.brute === null) && <span className="caption secondaire">{REGLAGES_EQUIPE.parDefaut}</span>}</span>}
      retour={retourDe(e, c)}
      controle={e.cle === 'plafond_cout_mensuel_usd' && c.role === 'admin' ? <Link className="bouton bouton-secondaire" href="/couts-ia">Changer sur Coûts IA</Link> : null}>
      {phraseLue !== undefined && <p className="marge-nulle secondaire">{typo(phraseLue)}</p>}
      {e.cle === 'plafond_cout_mensuel_usd' && (
        <p className="marge-nulle rg-usage">{c.depenseMois === null ? 'Je n’arrive pas à lire la dépense du mois.' : `Ce mois-ci : ${dollars(c.depenseMois)} au plus.`}</p>
      )}
    </Rangee>
  );
}

// Lot A2 : phrases relevées sur de vrais e-mails de Futurlog (une par ligne) ou séparateur de l'historique. Simon seul les pose ou les vide, panneau
// coché ; la rangée dit combien de phrases sont posées, jamais rien sans elles (vide : chaque réponse va à l'équipe).
function Phrases({ e, c }: { e: Entree; c: Contexte }) {
  const v = c.r[e.cle]!.effective;
  const n = v === null ? null : v === '' ? 0 : v.split('\n').length;
  const separateur = e.cle === 'futurlog_separateur_historique';
  const mot = n === null ? ILLISIBLE_REGLAGE : n === 0 ? 'Vide' : separateur ? 'Posé' : `${n} phrase${n > 1 ? 's' : ''}`;
  const phrase = v === null ? undefined : e.phrases?.[v === '' ? '' : '*'];
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} retour={retourDe(e, c)}
      etat={<Etat famille={n === null ? 'etat-echec' : n === 0 ? 'etat-clos' : 'etat-attention'} mot={mot} />}
      controle={c.role === 'admin' ? (
        <FormulairePhrases action={c.phrases} p={{
          ancre: e.ancre, libelle: e.libelle, separateur, valeur: v, effet: typo(e.effets?.['*'] ?? ''), caseTexte: 'J’ai relevé ces phrases sur de vrais e-mails de Futurlog, sans texte d’une cliente.',
          consigne: separateur ? 'Une ligne, de 6 à 120 caractères, sans chiffre (vide : aucune)' : 'Une phrase par ligne, 10 au plus, de 6 à 120 caractères, sans chiffre (vide : aucune)',
        }} />
      ) : null}>
      {phrase !== undefined && <p className="marge-nulle secondaire">{typo(phrase)}</p>}
    </Rangee>
  );
}

// Étiquettes par sujet (ETIQUETTES-1215) : l'état, sa phrase, et un bouton par autre position, confirmé (toute l'équipe : sensDuChangement rend
// un arrêt ; une valeur illisible : administration seule). La santé n'a jamais « Le service répond » (refusé au magasin, core/etiquettes.ts).
function Etiquette({ e, c }: { e: Entree; c: Contexte }) {
  const lu = c.r[e.cle]!;
  const v = lu.effective;
  const sante = e.cle === `etiquette_${SUJET_SANTE}`;
  // Valeur illisible : le magasin réserve tout changement à l'administration (changerReglage) ; l'équipe ne voit alors aucun bouton.
  const choix = v === null && c.role !== 'admin' ? [] : POSITIONS_ETIQUETTE.filter((p) => p !== v && !(sante && p === 'service'));
  const famille = v === null ? 'etat-echec' : v === 'service' ? 'etat-envoi' : v === 'a_valider' ? 'etat-attention' : 'etat-clos';
  return (
    <Rangee ancre={e.ancre} titre={e.libelle} titreInfobulle={infobulle(e, c)} retour={retourDe(e, c)}
      etat={v === null ? <Etat famille="etat-echec" mot={ILLISIBLE_REGLAGE} /> : <Etat famille={famille} mot={e.mots![v] ?? v} parDefaut={parDefautVu(c, lu.brute === null)} />}
      controle={<span className="rg-etiquettes">{choix.map((p) => (
        <GesteConfirme key={p} ancre={e.ancre} valeur={p} bouton={e.mots![p]!} oui={`Oui, ${e.mots![p]!.toLocaleLowerCase('fr-FR')}`} effet={e.effets![p]!} destructif={false} action={c.action} />
      ))}</span>}>
      {v !== null && e.phrases?.[v] !== undefined && <p className="marge-nulle secondaire">{typo(e.phrases[v]!)}</p>}
      {sante && <p className="marge-nulle secondaire">{typo(ETIQUETTES_EQUIPE.phraseSante)}</p>}
    </Rangee>
  );
}

export function RangeeDe({ e, c }: { e: Entree; c: Contexte }): ReactNode {
  if (c.r[e.cle] === undefined || (c.role !== 'admin' && !equipeVoitRangee(e, c.cartes))) return null;
  switch (e.genre) {
    case 'interrupteur': return <Interrupteur e={e} c={c} />;
    case 'sujet': return <Sujet e={e} c={c} />;
    case 'action': return <ActionReglee e={e} c={c} />;
    case 'arret_actions': return <ArretActions e={e} c={c} />;
    case 'plafond': case 'nombre': return <Nombre e={e} c={c} />;
    case 'choix': return <Choix e={e} c={c} />;
    case 'deux_positions': return <DeuxPositions e={e} c={c} />;
    case 'preuve': return <Preuve e={e} c={c} />;
    case 'lecture': return <Lecture e={e} c={c} />;
    case 'phrases': return <Phrases e={e} c={c} />;
    case 'brouillons': return <Brouillons e={e} c={c} />;
    case 'etiquette': return <Etiquette e={e} c={c} />;
    default: return null;
  }
}
