// Nouvelle campagne marketing (lot M1) : une liste préétablie, un nom, l'objet et le texte de l'e-mail, écrits par l'équipe, ou repris d'un e-mail
// « prêt » de l'atelier de contenu (lot M2, ?contenu=<id> : objet, texte et liste préremplis, modifiables ; checklist respectée et texte valide pour
// une campagne, sinon rien n'est prérempli). Seule variable : {prenom}. Le pied et le lien de désinscription sont ajoutés par le service. Enregistré
// en brouillon : la planification, avec le nombre de destinataires et la confirmation, se fait sur la page de la campagne ; rien ne part sans elle.
import { notFound } from 'next/navigation';
import { base } from '../../../../../lib/base.ts';
import { exigerAdmin } from '../../../../../lib/role.ts';
import { EnTete, Section } from '../../../../../lib/affichage.tsx';
import { REFUS_EN_CLAIR, reglagesMarketing, urlPubliqueMarketing } from '../../../../../lib/marketing.ts';
import { LISTES_MARKETING, listeDeCode } from '../../../../../../connectors/shopify-marketing.ts';
import { LIMITES_TEXTE, PHRASE_PIED, validerTexteCampagne } from '../../../../../../core/marketing.ts';
import { lireContenu } from '../../../../../../store/marketing-contenu.ts';
import { EtatModule } from '../../commun.tsx';
import { creer } from '../../commandes-marketing.ts';
import '../../../reglages/reglages.css';
import '../../../campagnes/campagnes.css';
import { ChampsDynamiques } from '../../../../../components/champs-dynamiques.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Nouvelle campagne marketing · SAV Brow.X' };

const CODE = /^[a-z_]{1,40}$/;

export default async function NouvelleCampagneMarketing({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const q = await searchParams;
  const refus = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  // E-mail prêt de l'atelier de contenu : repris seulement s'il est prêt et valide pour une campagne (objet sur une ligne, {prenom} seule variable).
  const source = typeof q.contenu === 'string' && /^[1-9]\d{0,9}$/.test(q.contenu) ? await lireContenu(base().db, Number(q.contenu)) : null;
  const reprise = source !== null && source.type === 'email' && source.statut === 'pret'
    ? validerTexteCampagne({ intitule: source.titre.slice(0, LIMITES_TEXTE.intitule), sujet: source.texte.titre, contenu: source.texte.corps }) : null;
  const pre = reprise?.ok === true ? { ...reprise.texte, liste: source!.brief.liste } : null;
  const repriseRefusee = typeof q.contenu === 'string' && pre === null;
  const liste = typeof q.liste === 'string' ? listeDeCode(q.liste) : pre?.liste ? listeDeCode(pre.liste) : null;
  return (
    <>
      <EnTete
        ariane={[{ href: '/marketing', libelle: 'Marketing' }, { href: '/marketing/campagnes', libelle: 'Campagnes marketing' }]}
        titre="Nouvelle campagne"
        phrase="Un e-mail écrit par vous, le même pour chaque cliente de la liste. Il est enregistré en brouillon : rien ne part avant que vous le planifiiez."
        marqueurs={<EtatModule r={r} urlPublique={urlPubliqueMarketing()} />}
      />
      {pre !== null && <p className="secondaire marge-nulle" role="status" data-reprise-contenu={source!.id}>Repris du contenu prêt n°&nbsp;{source!.id} de l’atelier : relisez puis enregistrez le brouillon.</p>}
      {repriseRefusee && <p className="cp-alerte" role="alert" data-reprise-refusee="">Ce contenu n’est pas un e-mail prêt et valide pour une campagne : rien n’a été prérempli.</p>}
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
            <input name="intitule" className="champ" maxLength={LIMITES_TEXTE.intitule} required defaultValue={pre?.intitule ?? ''} />
          </label>
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Objet de l’e-mail</span>
            <input name="sujet" className="champ" maxLength={LIMITES_TEXTE.sujet} required defaultValue={pre?.sujet ?? ''} />
          </label>
          <label className="champ-etiquete">
            <span className="caption-mono secondaire">Texte de l’e-mail ; {'{prenom}'} est remplacé par le prénom de la cliente, ou retiré s’il est inconnu</span>
            <textarea name="contenu" className="champ cp-texte" rows={10} maxLength={LIMITES_TEXTE.contenu} required defaultValue={pre?.contenu ?? 'Bonjour {prenom},\n\n'} />
          </label>
          <ChampsDynamiques cible='textarea[name="contenu"]' mode="marqueur" champs={[{ nom: 'prenom', libelle: 'Prénom' }]} />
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
