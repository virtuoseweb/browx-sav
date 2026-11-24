// Nouvelle campagne marketing (lot M1) : une liste préétablie, un nom, l'objet et le texte de l'e-mail, écrits par l'équipe (jamais par l'IA ; l'atelier
// de contenu est le lot MARKETING-M2-CONTENU). Seule variable : {prenom}. Le pied et le lien de désinscription sont ajoutés par le service. Enregistré
// en brouillon : la planification, avec le nombre de destinataires et la confirmation, se fait sur la page de la campagne.
import { notFound } from 'next/navigation';
import { exigerAdmin } from '../../../../../lib/role.ts';
import { EnTete, Section } from '../../../../../lib/affichage.tsx';
import { REFUS_EN_CLAIR, reglagesMarketing, urlPubliqueMarketing } from '../../../../../lib/marketing.ts';
import { LISTES_MARKETING, listeDeCode } from '../../../../../../connectors/shopify-marketing.ts';
import { LIMITES_TEXTE, PHRASE_PIED } from '../../../../../../core/marketing.ts';
import { EtatModule } from '../../commun.tsx';
import { creer } from '../../commandes-marketing.ts';
import '../../../reglages/reglages.css';
import '../../../campagnes/campagnes.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Nouvelle campagne marketing · SAV Brow.X' };

const CODE = /^[a-z_]{1,40}$/;

export default async function NouvelleCampagneMarketing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const q = await searchParams;
  const liste = typeof q.liste === 'string' ? listeDeCode(q.liste) : null;
  const refus = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  return (
    <>
      <EnTete
        ariane={[{ href: '/marketing', libelle: 'Marketing' }, { href: '/marketing/campagnes', libelle: 'Campagnes marketing' }]}
        titre="Nouvelle campagne"
        phrase="Un e-mail écrit par vous, le même pour chaque cliente de la liste. Il est enregistré en brouillon : rien ne part avant que vous le planifiiez."
        marqueurs={<EtatModule r={r} urlPublique={urlPubliqueMarketing()} />}
      />
      <Section titre="E-mail" id="titre-email">
        <form action={creer} className="formulaire carte" data-formulaire-marketing="nouvelle">
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Liste</span>
            <select name="liste" className="champ" defaultValue={liste?.code ?? LISTES_MARKETING[0]!.code} required>
              {LISTES_MARKETING.map((l) => <option key={l.code} value={l.code}>{l.nom}</option>)}
            </select>
          </label>
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Nom de la campagne (pour vous, jamais envoyé)</span>
            <input name="intitule" className="champ" maxLength={LIMITES_TEXTE.intitule} required />
          </label>
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Objet de l’e-mail</span>
            <input name="sujet" className="champ" maxLength={LIMITES_TEXTE.sujet} required />
          </label>
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Texte de l’e-mail ; {'{prenom}'} est remplacé par le prénom de la cliente, ou retiré s’il est inconnu</span>
            <textarea name="contenu" className="champ cp-texte" rows={10} maxLength={LIMITES_TEXTE.contenu} required defaultValue={'Bonjour {prenom},\n\n'} />
          </label>
          <p className="secondaire marge-nulle" role="note">
            Ajouté par le service sous votre texte : « {PHRASE_PIED} » suivi du lien de désinscription. Aucun code promo n’est créé ni offert, aucune date de livraison n’est promise par le service.
          </p>
          <button type="submit" className="bouton bouton-principal">Enregistrer le brouillon</button>
          {refus !== null && <p className="cp-alerte" role="alert" data-refus={refus}>{REFUS_EN_CLAIR[refus] ?? `Refusé (${refus}).`}</p>}
        </form>
      </Section>
    </>
  );
}
