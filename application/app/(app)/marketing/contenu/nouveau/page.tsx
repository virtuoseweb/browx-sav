// Nouveau contenu (lot M2, atelier de contenu) : un type (article de blog, fiche produit, page du site, e-mail de campagne), un titre et un brief court.
// Enregistré en brouillon ; l'écriture par l'agent, la revue d'un texte collé et la vérification se font sur la page du contenu.
import { notFound } from 'next/navigation';
import { base } from '../../../../../lib/base.ts';
import { exigerAdmin } from '../../../../../lib/role.ts';
import { EnTete, Section } from '../../../../../lib/affichage.tsx';
import { reglagesMarketing, urlPubliqueMarketing } from '../../../../../lib/marketing.ts';
import { REFUS_CONTENU_EN_CLAIR } from '../../../../../lib/marketing-contenu.ts';
import { produitsDuCatalogue } from '../../../../../../store/marketing-contenu.ts';
import { TYPES_CONTENU, TYPES_EN_CLAIR } from '../../../../../../core/marketing-contenu.ts';
import type { TypeContenu } from '../../../../../../core/marketing-contenu.ts';
import { EtatModule } from '../../commun.tsx';
import { creer } from '../commandes-contenu.ts';
import { ChampsBrief } from '../vues.tsx';
import '../../../reglages/reglages.css';
import '../../../campagnes/campagnes.css';
import '../contenu.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Nouveau contenu marketing · SAV Brow.X' };

const CODE = /^[a-z_]{1,40}$/;

export default async function NouveauContenu({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const q = await searchParams;
  const type = typeof q.type === 'string' && (TYPES_CONTENU as readonly string[]).includes(q.type) ? q.type as TypeContenu : null;
  const refus = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  const produits = await produitsDuCatalogue(base().db);
  return (
    <>
      <EnTete
        ariane={[{ href: '/marketing', libelle: 'Marketing' }, { href: '/marketing/contenu', libelle: 'Contenu marketing' }]}
        titre="Nouveau contenu"
        phrase="Un brief court suffit : l’agent écrit ensuite, ou vous collez un texte existant à revoir. Rien n’est publié : le contenu prêt se copie ou s’exporte."
        marqueurs={<EtatModule r={r} urlPublique={urlPubliqueMarketing()} />}
      />
      <Section titre="Brief" id="titre-brief">
        <form action={creer} className="formulaire carte" data-formulaire-contenu="nouveau">
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Type de contenu</span>
            <select name="type" className="champ" defaultValue={type ?? 'article'} required>
              {TYPES_CONTENU.map((t) => <option key={t} value={t}>{TYPES_EN_CLAIR[t]}</option>)}
            </select>
          </label>
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Titre de travail (pour un e-mail : l’objet) ; vide = le sujet</span>
            <input name="titre" className="champ" maxLength={200} />
          </label>
          <ChampsBrief brief={null} type={null} produits={produits} />
          <button type="submit" className="bouton bouton-principal">Créer le brouillon</button>
          {refus !== null && <p className="cp-alerte" role="alert" data-refus={refus}>{REFUS_CONTENU_EN_CLAIR[refus] ?? `Refusé (${refus}).`}</p>}
        </form>
      </Section>
    </>
  );
}
