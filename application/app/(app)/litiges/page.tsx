// « Litiges Futurlog » (LITIGES-FUTURLOG-1222, demande de Brow.X du 2026-12-22) : ce que le logisticien doit à Brow.X, ce qui a été réclamé, ce qui a
// été réglé. En tête les totaux, puis les commandes à vérifier (dérivées à l'affichage, jamais écrites), puis les litiges notés par état, et le texte
// à copier pour Futurlog. Lecture seule ici ; les clics passent par commandes-litiges.ts. L'application n'envoie rien à Futurlog. Table absente
// (déploiement avant migration) : l'écran le dit.
import { EnTete, EtatVide } from '../../../lib/affichage.tsx';
import { base } from '../../../lib/base.ts';
import { LITIGES, retourLitige } from '../../../lib/vocabulaire-litiges.ts';
import { ListePropositions, SectionLitiges, TexteFuturlog, TotauxLitiges } from '../../../components/litiges-vues.tsx';
import { listerLitiges, propositionsLitiges, tableLitigesPresente } from '../../../../store/litiges.ts';
import type { LitigeLu } from '../../../../store/litiges.ts';
import { hacheurDeLEnvironnement } from '../../../../store/ventes.ts';
import { ajouterAuxLitiges, changerEtat, corrigerLitige, ecarterProposition } from './commandes-litiges.ts';
import '../dossiers/demandes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: LITIGES.ongletNavigateur };

const ACTIONS = { ajouter: ajouterAuxLitiges, ecarter: ecarterProposition, changer: changerEtat, corriger: corrigerLitige };

export default async function PageLitiges({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const { litige } = await searchParams;
  const note = retourLitige(typeof litige === 'string' ? litige : null);
  const { db } = base();
  const entete = <EnTete titre={LITIGES.titre} phrase={LITIGES.intro} />;
  const presente = await tableLitigesPresente(db).catch(() => null);
  if (presente !== true) return <>{entete}<EtatVide>{presente === false ? LITIGES.indisponible : LITIGES.illisible}</EtatVide></>;
  const [litiges, candidats] = await Promise.all([listerLitiges(db).catch((): LitigeLu[] | null => null), (async () => propositionsLitiges(db, hacheurDeLEnvironnement().commande))().catch(() => null)]);
  if (litiges === null) return <>{entete}<EtatVide>{LITIGES.illisible}</EtatVide></>;
  const parmi = (...etats: string[]) => litiges.filter((l) => etats.includes(l.etat));
  const aReclamer = parmi('a_reclamer');
  return (
    <>
      {entete}
      {note !== null && <p className={`message-etat ${note.erreur ? 'etat-attention' : 'etat-envoi'}`} role="status" data-note-litige={String(litige)}>{note.texte}</p>}
      <TotauxLitiges litiges={litiges} />
      <ListePropositions candidats={candidats} actions={ACTIONS} />
      <SectionLitiges cle="a_reclamer" titre={LITIGES.aReclamer} vide={LITIGES.videAReclamer} litiges={aReclamer} actions={ACTIONS} />
      <TexteFuturlog litiges={aReclamer} />
      <SectionLitiges cle="reclames" titre={LITIGES.reclames} vide={LITIGES.videReclames} litiges={parmi('reclame', 'accepte')} actions={ACTIONS} />
      <SectionLitiges cle="clos" titre={LITIGES.clos} vide={LITIGES.videClos} litiges={parmi('regle', 'refuse', 'sans_suite')} actions={ACTIONS} />
    </>
  );
}
