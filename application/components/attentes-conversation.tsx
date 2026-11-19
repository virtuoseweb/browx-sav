// VUE-ATTENTES-CONVERSATION (lot 3) : dans l'onglet « En attente » de Demandes, ce que le service attend, lu dans les conversations et les réclamations
// Futurlog ouvertes (store/conversations.ts dossiersEnAttente) : la cliente, Futurlog (H10 c : on attend et on suit, jamais de relance), un clic de
// l'équipe, un événement. Comptes par attente, puis une ligne par demande avec son ancienneté, triée par le tri de la page (les plus récentes
// d'abord par défaut, les plus anciennes avec le tri « attente »). Chaque ligne est nommée par son sujet (`libelles`, lib/journal.ts nomDuLien,
// calculé par la page), jamais par un numéro de demande (docs/ux-equipe.md principe 1). Composant pur : classes existantes de Demandes
// (docs/design.md), aucune nouveauté visuelle.
import Link from 'next/link';
import { Marqueur } from '../lib/affichage.tsx';
import type { Famille } from '../lib/affichage.tsx';
import { ATTENTES_CONVERSATION } from '../lib/vocabulaire-equipe.ts';
import type { DossierEnAttente } from '../../store/conversations.ts';

const JOUR_MS = 86_400_000;
const FAMILLE: Record<DossierEnAttente['attenteDe'], Famille> = { cliente: 'etat-ombre', futurlog: 'etat-attention', equipe: 'etat-attention', evenement: 'etat-ombre' };
const ORDRE: readonly DossierEnAttente['attenteDe'][] = ['equipe', 'cliente', 'futurlog', 'evenement'];

export const anciennete = (depuis: Date, maintenant: Date): number => Math.max(0, Math.floor((maintenant.getTime() - depuis.getTime()) / JOUR_MS));

// Tri : `attente` (les plus anciennes d'abord) ou tout autre (`recentes`, défaut de la page : les plus récentes d'abord) ; à ancienneté égale, par demande.
export function trierAttentes(l: readonly DossierEnAttente[], tri: string): DossierEnAttente[] {
  const s = tri === 'attente' ? 1 : -1;
  return [...l].sort((a, b) => s * (a.depuis.getTime() - b.depuis.getTime()) || a.dossierId - b.dossierId);
}

export function AttentesConversation({ attentes, maintenant, tri, libelles }: { attentes: readonly DossierEnAttente[] | null; maintenant: Date; tri: string; libelles?: ReadonlyMap<number, string> }) {
  if (attentes === null) return <p className="caption secondaire" data-attentes-illisibles>{ATTENTES_CONVERSATION.illisible}</p>;
  if (attentes.length === 0) return null;
  const par = new Map<DossierEnAttente['attenteDe'], number>();
  for (const a of attentes) par.set(a.attenteDe, (par.get(a.attenteDe) ?? 0) + 1);
  return (
    <section className="section" aria-label={ATTENTES_CONVERSATION.titre} data-attentes-conversation>
      <div className="dm-simule-bilan">
        <h2 className="display-sm marge-nulle">{ATTENTES_CONVERSATION.titre}</h2>
        <dl className="dm-simule-comptes">
          {ORDRE.filter((t) => par.has(t)).map((t) => (
            <div key={t} data-attente-compte={t}><dt>{ATTENTES_CONVERSATION.type[t]}</dt><dd>{par.get(t)}</dd></div>
          ))}
        </dl>
        <p className="caption secondaire marge-nulle">{ATTENTES_CONVERSATION.aide}</p>
      </div>
      <ul className="dm-lignes" aria-label={ATTENTES_CONVERSATION.legende}>
        {trierAttentes(attentes, tri).map((a) => {
          const j = anciennete(a.depuis, maintenant);
          return (
            <li key={`${a.dossierId}-${a.attenteDe}`} className="dm-ligne" data-attente={a.attenteDe} data-demande={a.dossierId}>
              <Link href={`/dossiers/${a.dossierId}`}>
                <span className="dm-ligne-nom">{libelles?.get(a.dossierId) ?? ATTENTES_CONVERSATION.demande}</span>
                <span className="dm-ligne-sujet">{ATTENTES_CONVERSATION.type[a.attenteDe]}{a.gelee ? ` · ${ATTENTES_CONVERSATION.prise}` : ''}</span>
                <time className="dm-ligne-quand" dateTime={a.depuis.toISOString()} data-anciennete={j}>{ATTENTES_CONVERSATION.depuis(j)}</time>
                <span className="dm-ligne-etat"><Marqueur famille={FAMILLE[a.attenteDe]}>{ATTENTES_CONVERSATION.qui[a.attenteDe]}</Marqueur></span>
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
