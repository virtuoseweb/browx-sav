// Vues partagées de l'atelier de contenu (lot M2) : statut d'un contenu, champs du brief et checklist en trois états (respectée, non respectée avec
// l'extrait, non vérifiable). Système existant (globals.css, campagnes.css) : aucune couleur ni taille ici.
import { Marqueur } from '../../../../lib/affichage.tsx';
import type { StatutContenuMarketing } from '../../../../../store/schema-marketing.ts';
import { LIMITES_BRIEF, applicable } from '../../../../../core/marketing-contenu.ts';
import type { Brief, Exigence, ResultatChecklist, TypeContenu } from '../../../../../core/marketing-contenu.ts';
import { LISTES_MARKETING } from '../../../../../connectors/shopify-marketing.ts';

export function StatutContenu({ statut }: { statut: StatutContenuMarketing }) {
  if (statut === 'pret') return <Marqueur famille="etat-succes" titre="pret">Prêt</Marqueur>;
  if (statut === 'archive') return <Marqueur famille="etat-clos" titre="archive">Archivé</Marqueur>;
  return <Marqueur famille="etat-brouillon" titre="brouillon">Brouillon</Marqueur>;
}

// Champs du brief : sujet (requis), public, objectif, mots-clés (le premier est le principal), produits (fiches Shopify déjà relevées), liste M1 (e-mail).
export function ChampsBrief({ brief, type, produits }: { brief: Brief | null; type: TypeContenu | null; produits: { id: number; titre: string }[] }) {
  const choisis = new Set(brief?.produits ?? []);
  return (
    <>
      <label className="champ-etiquete">
        <span className="caption-mono secondaire">Sujet</span>
        <input name="sujet" className="champ" maxLength={LIMITES_BRIEF.sujet} required defaultValue={brief?.sujet ?? ''} />
      </label>
      <label className="champ-etiquete">
        <span className="caption-mono secondaire">Public</span>
        <input name="public" className="champ" maxLength={LIMITES_BRIEF.public} defaultValue={brief?.public ?? 'Professionnelles des sourcils et des cils'} />
      </label>
      <label className="champ-etiquete">
        <span className="caption-mono secondaire">Objectif</span>
        <input name="objectif" className="champ" maxLength={LIMITES_BRIEF.objectif} defaultValue={brief?.objectif ?? ''} />
      </label>
      <label className="champ-etiquete">
        <span className="caption-mono secondaire">Mots-clés, séparés par des virgules ; le premier est le principal ({LIMITES_BRIEF.motsCles} au plus)</span>
        <input name="mots_cles" className="champ" defaultValue={brief?.motsCles.join(', ') ?? ''} />
      </label>
      <label className="champ-etiquete">
        <span className="caption-mono secondaire">Produits cités ({LIMITES_BRIEF.produits} au plus ; leurs fiches Shopify sont lues pour l’agent)</span>
        {produits.length === 0
          ? <span className="secondaire">Aucune fiche relevée par la base de connaissance : aucun produit à choisir.</span>
          : (
            <select name="produits" className="champ" multiple size={Math.min(8, produits.length)} defaultValue={[...choisis].map(String)}>
              {produits.map((p) => <option key={p.id} value={p.id}>{p.titre}</option>)}
            </select>
          )}
      </label>
      {(type === null || type === 'email') && (
        <label className="champ-etiquete">
          <span className="caption-mono secondaire">Liste de la campagne (e-mail seulement : son critère et son nombre d’abonnées, jamais une cliente)</span>
          <select name="liste" className="champ" defaultValue={brief?.liste ?? ''}>
            <option value="">Aucune</option>
            {LISTES_MARKETING.map((l) => <option key={l.code} value={l.code}>{l.nom}</option>)}
          </select>
        </label>
      )}
    </>
  );
}

const ETAT: Record<string, { famille: 'etat-succes' | 'etat-echec' | 'etat-attention'; libelle: string }> = {
  respectee: { famille: 'etat-succes', libelle: 'Respectée' },
  non_respectee: { famille: 'etat-echec', libelle: 'Non respectée' },
  non_verifiable: { famille: 'etat-attention', libelle: 'Non vérifiable' },
};

// Checklist d'un contenu : chaque exigence applicable au type, son état, l'extrait en cause et qui l'a jugée (le code ou l'agent).
export function Checklist({ exigences, type, resultat }: { exigences: readonly Exigence[]; type: TypeContenu; resultat: ResultatChecklist | null }) {
  const lignes = exigences.filter((e) => applicable(e, type));
  return (
    <ul className="cc-checklist" aria-label="Checklist du contenu">
      {lignes.map((e) => {
        const v = resultat?.verdicts.find((x) => x.code === e.code);
        const etat = ETAT[v?.etat ?? 'non_verifiable']!;
        return (
          <li key={e.code} data-exigence={e.code} data-etat={v?.etat ?? 'non_verifiable'}>
            <div className="rangee">
              <Marqueur famille={etat.famille} titre={e.code}>{etat.libelle}</Marqueur>
              {e.bloquante && <span className="caption-mono secondaire">bloquante</span>}
              <span className="caption-mono secondaire">{e.mode === 'code' ? 'par le code' : 'par l’agent'}</span>
            </div>
            <p className="marge-nulle">{e.libelle}</p>
            {v === undefined && <p className="secondaire marge-nulle">Pas encore vérifiée.</p>}
            {v !== undefined && v.extrait !== null && <p className={v.etat === 'non_respectee' ? 'cc-extrait marge-nulle' : 'secondaire marge-nulle'}>{v.extrait}</p>}
          </li>
        );
      })}
    </ul>
  );
}
