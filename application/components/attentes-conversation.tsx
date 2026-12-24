// VUE-ATTENTES-CONVERSATION (lot 3) : dans l'onglet « En attente » de Demandes, ce que le service attend, lu dans les conversations et les réclamations
// Futurlog ouvertes (store/conversations.ts dossiersEnAttente) : la cliente, Futurlog (H10 c : on attend et on suit, jamais de relance), un clic de
// l'équipe, un événement. Comptes par attente, puis une ligne par demande avec son ancienneté, triée par le tri de la page (les plus récentes
// d'abord par défaut, les plus anciennes avec le tri « attente »). Chaque ligne est nommée par son sujet (`libelles`, lib/journal.ts nomDuLien,
// calculé par la page), jamais par un numéro de demande (docs/ux-equipe.md principe 1). Composant pur : classes existantes de Demandes
// (docs/design.md), aucune nouveauté visuelle.
import { FAMILLE_A_VOUS, FAMILLE_ATTENTE } from '../lib/demandes-etat.ts';
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { ATTENTES_CONVERSATION } from '../lib/vocabulaire-equipe.ts';
import type { DossierEnAttente } from '../../store/attentes.ts';

const JOUR_MS = 86_400_000;
// Couleurs de lib/demandes-etat.ts (réunion du 17/12) : à vous en bleu, on attend quelqu'un (cliente, Futurlog, un événement) en gris neutre.
const FAMILLE: Record<DossierEnAttente['attenteDe'], Famille> = { cliente: FAMILLE_ATTENTE, futurlog: FAMILLE_ATTENTE, equipe: FAMILLE_A_VOUS, evenement: FAMILLE_ATTENTE };
const ORDRE: readonly DossierEnAttente['attenteDe'][] = ['equipe', 'cliente', 'futurlog', 'evenement'];

export const anciennete = (depuis: Date, maintenant: Date): number => Math.max(0, Math.floor((maintenant.getTime() - depuis.getTime()) / JOUR_MS));

// Tri : `attente` (les plus anciennes d'abord) ou tout autre (`recentes`, défaut de la page : les plus récentes d'abord) ; à ancienneté égale, par demande.
export function trierAttentes(l: readonly DossierEnAttente[], tri: string): DossierEnAttente[] {
  const s = tri === 'attente' ? 1 : -1;
  return [...l].sort((a, b) => s * (a.depuis.getTime() - b.depuis.getTime()) || a.dossierId - b.dossierId);
}

// `noms` (ATTENTES-NOMS) : le nom court de la cliente par demande, lu dans Shopify par la page (components/dossiers-nommes.tsx AttentesNommees) ;
// `chargement` : lecture en cours (squelette) ; absent, null (Shopify sans réponse) ou une demande sans nom lu : son sujet en tête. Avec un nom, le
// sujet passe après lui.
// `cadre` (revue adverse du lot C) : `onglet` (Demandes, onglet « En attente de la cliente ») compte les demandes « Réponse de la cliente » sans les
// lister (la liste juste dessous les montre déjà, une seule fois) et dit la définition ; `fiche` (fiche d'une cliente) liste tout, sans les comptes ni la
// phrase sur l'onglet, et l'aide (Futurlog, la cliente) seulement si l'un des deux est attendu. `filtre` : un filtre de la page est actif ; le Journal du jour, sans filtre, n'est alors plus cité comme le même nombre.
export function AttentesConversation({ attentes, maintenant, tri, libelles, noms, cadre = 'fiche', filtre = false }: { attentes: readonly DossierEnAttente[] | null; maintenant: Date; tri: string; libelles?: ReadonlyMap<number, string>; noms?: ReadonlyMap<number, string> | null | 'chargement'; cadre?: 'onglet' | 'fiche'; filtre?: boolean }) {
  if (attentes === null) return <p className="caption secondaire" data-attentes-illisibles>{ATTENTES_CONVERSATION.illisible}</p>;
  if (attentes.length === 0) return null;
  const par = new Map<DossierEnAttente['attenteDe'], number>();
  for (const a of attentes) par.set(a.attenteDe, (par.get(a.attenteDe) ?? 0) + 1);
  const listees = cadre === 'onglet' ? attentes.filter((a) => a.attenteDe !== 'cliente') : attentes;
  const aide = cadre === 'onglet' || par.has('futurlog') || par.has('cliente');
  return (
    <section className="section" aria-label={ATTENTES_CONVERSATION.titre} data-attentes-conversation={cadre}>
      {/* FICHE-SANS-DOUBLON-1223 : sur la fiche, « Ses demandes » donne déjà les comptes juste au-dessus ; le titre seul, puis la liste. */}
      {cadre === 'fiche' ? <>
        <div className="entete-section"><h2 className="display-sm">{ATTENTES_CONVERSATION.titre}</h2></div>
        {aide && <p className="caption secondaire marge-nulle" data-attentes-aide>{ATTENTES_CONVERSATION.aide}</p>}
      </> : <div className="dm-simule-bilan">
        <h2 className="display-sm marge-nulle">{ATTENTES_CONVERSATION.titre}</h2>
        <dl className="dm-simule-comptes">
          {ORDRE.filter((t) => par.has(t)).map((t) => (
            <div key={t} data-attente-compte={t}><dt>{ATTENTES_CONVERSATION.type[t]}</dt><dd>{par.get(t)}</dd></div>
          ))}
        </dl>
        <p className="caption secondaire marge-nulle" data-attentes-definition>{ATTENTES_CONVERSATION.definition(filtre)}</p>
        <p className="caption secondaire marge-nulle" data-attentes-aide>{ATTENTES_CONVERSATION.aide}</p>
      </div>}
      {listees.length > 0 && <ul className="dm-lignes" aria-label={ATTENTES_CONVERSATION.legende}>
        {trierAttentes(listees, tri).map((a) => {
          const j = anciennete(a.depuis, maintenant);
          const sujet = libelles?.get(a.dossierId) ?? ATTENTES_CONVERSATION.demande;
          const nom = noms === 'chargement' ? undefined : noms?.get(a.dossierId) ?? null;
          return (
            <li key={`${a.dossierId}-${a.attenteDe}`} className="dm-ligne" data-attente={a.attenteDe} data-demande={a.dossierId}>
              <Link href={`/dossiers/${a.dossierId}`}>
                <span className="dm-ligne-nom" data-nom-attente={nom ? '' : undefined}>
                  {nom === undefined ? <span className="squelette dm-squelette-nom" aria-label={ATTENTES_CONVERSATION.nomEnCours} /> : nom ?? sujet}
                </span>
                <span className="dm-ligne-sujet">{nom ? `${sujet} · ` : ''}{a.attenteDe === 'equipe' && a.source === 'liste' ? ATTENTES_CONVERSATION.votreReponse : ATTENTES_CONVERSATION.type[a.attenteDe]}</span>
                <time className="dm-ligne-quand" dateTime={a.depuis.toISOString()} data-anciennete={j}>{ATTENTES_CONVERSATION.depuis(j)}</time>
                <span className="dm-ligne-etat"><Marqueur famille={FAMILLE[a.attenteDe]}>{ATTENTES_CONVERSATION.qui[a.attenteDe]}</Marqueur></span>
                {/* ATTENTES-LIGNE-390 : sur sa propre rangée, qui passe à la ligne au lieu d'être coupée au téléphone. */}
                {a.gelee && <span className="dm-ligne-traitement secondaire" data-attente-prise>{ATTENTES_CONVERSATION.prise}</span>}
              </Link>
            </li>
          );
        })}
      </ul>}
    </section>
  );
}
