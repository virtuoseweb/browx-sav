// Marketing, onglet Contenu (lot M2, atelier de contenu) : contenus les plus récemment modifiés d'abord, avec leur type, leur statut et l'état de leur
// checklist (respectées, non respectées, non vérifiables). Les archivés sont à part (?archives=1) : rien n'est jamais supprimé.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { base } from '../../../../lib/base.ts';
import { exigerAdmin } from '../../../../lib/role.ts';
import { EnTete, EtatVide, Section, Vide, dateParis } from '../../../../lib/affichage.tsx';
import { reglagesMarketing, urlPubliqueMarketing } from '../../../../lib/marketing.ts';
import { listerContenus } from '../../../../../store/marketing-contenu.ts';
import type { ContenuLu } from '../../../../../store/marketing-contenu.ts';
import { TYPES_EN_CLAIR } from '../../../../../core/marketing-contenu.ts';
import { EtatModule, Onglets } from '../commun.tsx';
import { StatutContenu } from './vues.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Contenu marketing · SAV Brow.X' };

const LIGNES = 100;

function Bilan({ c }: { c: ContenuLu }) {
  if (c.resultat === null) return <Vide>pas encore vérifié</Vide>;
  const n = (e: string): number => c.resultat!.verdicts.filter((v) => v.etat === e).length;
  return (
    <span className="code" data-bilan={`${n('respectee')}-${n('non_respectee')}-${n('non_verifiable')}`}>
      {n('respectee')} respectée{n('respectee') > 1 ? 's' : ''} · {n('non_respectee')} non · {n('non_verifiable')} à vérifier
    </span>
  );
}

export default async function ContenuMarketing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const q = await searchParams;
  const archives = q.archives === '1';
  const liste = await listerContenus(base().db, { archives, limite: LIGNES });
  return (
    <>
      <EnTete titre="Marketing" marqueurs={<EtatModule r={r} urlPublique={urlPubliqueMarketing()} />} />
      <Onglets courant="contenu" />
      {q.fait === 'archive' && <p className="secondaire marge-nulle" role="status" data-fait="archive">Contenu archivé : il reste lisible dans les archives.</p>}
      <Section titre={archives ? `${liste.length} contenu${liste.length > 1 ? 's' : ''} archivé${liste.length > 1 ? 's' : ''}` : `${liste.length} contenu${liste.length > 1 ? 's' : ''}`}
        id="titre-contenus-marketing"
        action={(
          <div className="rangee">
            <Link href={archives ? '/marketing/contenu' : '/marketing/contenu?archives=1'} className="bouton bouton-secondaire">{archives ? 'Contenus en cours' : 'Archives'}</Link>
            <Link href="/marketing/contenu/checklist" className="bouton bouton-secondaire">Checklist</Link>
            <Link href="/marketing/contenu/nouveau" className="bouton bouton-principal">Nouveau contenu</Link>
          </div>
        )}>
        {liste.length === 0
          ? <EtatVide variante="ligne">{archives ? 'Aucun contenu archivé.' : 'Aucun contenu. Choisissez un type, écrivez un brief court, puis laissez l’agent écrire ou collez un texte à revoir.'}</EtatVide>
          : (
            <div className="tableau-cadre">
              <table className="empilable compacte">
                <caption className="masque">Contenus marketing, les plus récemment modifiés d&apos;abord</caption>
                <thead><tr><th>Contenu</th><th>Type</th><th>Statut</th><th>Checklist</th><th>Modifié le</th></tr></thead>
                <tbody>
                  {liste.map((c) => (
                    <tr key={c.id} data-contenu={c.id} data-statut={c.statut}>
                      <td data-libelle="Contenu" data-rang="1" className="td-souple"><Link href={`/marketing/contenu/${c.id}`} className="fort">{c.titre}</Link> <span className="code secondaire">n°&nbsp;{c.id}</span></td>
                      <td data-libelle="Type" data-rang="2">{TYPES_EN_CLAIR[c.type]}</td>
                      <td data-libelle="Statut" data-rang="1"><StatutContenu statut={c.statut} /></td>
                      <td data-libelle="Checklist" data-rang="2"><Bilan c={c} /></td>
                      <td data-libelle="Modifié le" data-rang="2" className="code">{dateParis(c.modifieLe)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      </Section>
      {!archives && <p className="secondaire marge-nulle">Rien n’est publié dans Shopify : un contenu prêt se copie ou s’exporte (texte ou HTML simple).</p>}
    </>
  );
}
