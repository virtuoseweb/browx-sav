// Marketing, onglet Campagnes (lot M1) : campagnes les plus récentes d'abord, avec leur liste, leur statut et l'avancement par issue (une requête).
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { base } from '../../../../lib/base.ts';
import { exigerAdmin } from '../../../../lib/role.ts';
import { EnTete, EtatVide, Section, dateParis } from '../../../../lib/affichage.tsx';
import { STATUTS_EN_CLAIR, reglagesMarketing, urlPubliqueMarketing } from '../../../../lib/marketing.ts';
import { comptesParIssue, requeteCampagnesMarketing } from '../../../../../store/marketing.ts';
import { listeDeCode } from '../../../../../connectors/shopify-marketing.ts';
import { EtatModule, Onglets } from '../commun.tsx';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Campagnes marketing · SAV Brow.X' };

const LIGNES = 50;
const exclues = (c: Record<string, number>): number => Object.entries(c).reduce((n, [k, v]) => (k.startsWith('exclu_') ? n + v : n), 0);

export default async function CampagnesMarketing() {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const { db } = base();
  const liste = await requeteCampagnesMarketing(db, LIGNES);
  const comptes = await comptesParIssue(db, liste.map((c) => c.id));
  return (
    <>
      <EnTete titre="Marketing" marqueurs={<EtatModule r={r} urlPublique={urlPubliqueMarketing()} />} />
      <Onglets courant="campagnes" />
      <Section titre={`${liste.length} campagne${liste.length > 1 ? 's' : ''}`} id="titre-campagnes-marketing"
        action={<Link href="/marketing/campagnes/nouvelle" className="bouton bouton-principal">Nouvelle campagne</Link>}>
        {liste.length === 0
          ? <EtatVide variante="ligne">Aucune campagne. Choisissez une liste, écrivez l’e-mail, puis planifiez-le.</EtatVide>
          : (
            <div className="tableau-cadre">
              <table className="empilable compacte">
                <caption className="masque">Campagnes marketing, les plus récentes d&apos;abord</caption>
                <thead><tr><th>Campagne</th><th>Liste</th><th>Statut</th><th>Créée le</th><th className="nombre">Envoyés</th><th className="nombre">Simulés</th><th className="nombre">En attente</th><th className="nombre">Exclues</th><th className="nombre">Échecs</th></tr></thead>
                <tbody>
                  {liste.map((c) => {
                    const n = comptes.get(c.id) ?? {};
                    return (
                      <tr key={c.id} data-campagne={c.id} data-statut={c.statut}>
                        <td data-libelle="Campagne" data-rang="1" className="td-souple"><Link href={`/marketing/campagnes/${c.id}`} className="fort">{c.intitule}</Link> <span className="code secondaire">n°&nbsp;{c.id}</span></td>
                        <td data-libelle="Liste" data-rang="2" title={c.liste}>{listeDeCode(c.liste)?.nom ?? c.liste}</td>
                        <td data-libelle="Statut" data-rang="1" title={c.statut}>{STATUTS_EN_CLAIR[c.statut] ?? c.statut}</td>
                        <td data-libelle="Créée le" data-rang="2" className="code">{dateParis(c.creeLe)}</td>
                        <td data-libelle="Envoyés" data-rang="1" className="nombre">{n.envoye ?? 0}</td>
                        <td data-libelle="Simulés" data-rang="2" className="nombre">{n.simule ?? 0}</td>
                        <td data-libelle="En attente" data-rang="1" className="nombre">{(n.en_attente ?? 0) + (n.en_cours ?? 0)}</td>
                        <td data-libelle="Exclues" data-rang="2" className="nombre">{exclues(n) + (c.nonAbonnees ?? 0)}</td>
                        <td data-libelle="Échecs" data-rang="2" className="nombre">{n.echec ?? 0}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      </Section>
    </>
  );
}
