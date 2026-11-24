// Checklist du contenu marketing (lot M2) : les exigences que l'agent suit et que le code vérifie, modifiables par l'administration, versionnées et
// journalisées (journal des réglages, `marketing_checklist`). Chaque exigence : un code, un libellé, un mode (par le code : un contrôle connu, lexique
// santé compris ; par l'agent : jugée par l'agent, extrait exigé), bloquante ou non, active ou non, et les types de contenu concernés.
// Les interdits (santé, chiffres, prix et remise, code promo, date de livraison, donnée de cliente) restent actifs et bloquants.
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { exigerAdmin } from '../../../../../lib/role.ts';
import { base } from '../../../../../lib/base.ts';
import { EnTete, Section, dateParis } from '../../../../../lib/affichage.tsx';
import { reglagesMarketing, urlPubliqueMarketing } from '../../../../../lib/marketing.ts';
import { REFUS_CONTENU_EN_CLAIR } from '../../../../../lib/marketing-contenu.ts';
import { lireChecklist } from '../../../../../../store/marketing-contenu.ts';
import { CONTROLES_CODE, INTERDITS, LIBELLE_EXIGENCE_MAX, TYPES_CONTENU, TYPES_EN_CLAIR } from '../../../../../../core/marketing-contenu.ts';
import type { Exigence } from '../../../../../../core/marketing-contenu.ts';
import { EtatModule } from '../../commun.tsx';
import { enregistrerChecklistAction } from '../commandes-contenu.ts';
import '../../../reglages/reglages.css';
import '../../../campagnes/campagnes.css';
import '../contenu.css';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Checklist du contenu marketing · SAV Brow.X' };

const CODE = /^[a-z_]{1,40}$/;
const VIDE: Exigence = { code: '', libelle: '', mode: 'agent', bloquante: false, actif: true, types: [...TYPES_CONTENU] };

function LigneExigence({ e, i }: { e: Exigence; i: number }) {
  const interdit = (INTERDITS as readonly string[]).includes(e.code);
  return (
    <fieldset className="cc-exigence" data-ligne-exigence={e.code || 'nouvelle'}>
      <legend className="masque">{e.code === '' ? 'Nouvelle exigence' : `Exigence ${e.code}`}</legend>
      <div className="cc-exigence-champs">
        <label className="champ-etiquete">
          <span className="caption-mono secondaire">Code</span>
          <input name={`code_${i}`} className="champ code" defaultValue={e.code} pattern="[a-z][a-z0-9_]{1,39}" list="controles-code" />
        </label>
        <label className="champ-etiquete">
          <span className="caption-mono secondaire">Libellé</span>
          <input name={`libelle_${i}`} className="champ" defaultValue={e.libelle} maxLength={LIBELLE_EXIGENCE_MAX} />
        </label>
        <label className="champ-etiquete">
          <span className="caption-mono secondaire">Vérifiée</span>
          <select name={`mode_${i}`} className="champ" defaultValue={e.mode}>
            <option value="code">par le code</option>
            <option value="agent">par l’agent</option>
          </select>
        </label>
      </div>
      <div className="rangee">
        <label className="rg-case"><input type="checkbox" name={`bloquante_${i}`} value="oui" defaultChecked={e.bloquante} /><span>Bloquante</span></label>
        <label className="rg-case"><input type="checkbox" name={`actif_${i}`} value="oui" defaultChecked={e.actif} /><span>Active</span></label>
        {TYPES_CONTENU.map((t) => (
          <label key={t} className="rg-case"><input type="checkbox" name={`types_${i}`} value={t} defaultChecked={e.types.includes(t)} /><span>{TYPES_EN_CLAIR[t]}</span></label>
        ))}
        {interdit && <span className="caption-mono secondaire">interdit : toujours actif et bloquant</span>}
      </div>
    </fieldset>
  );
}

export default async function ChecklistContenu({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await exigerAdmin(); // réservé à l'administration (lib/role.ts) ; module coupé : introuvable
  const r = await reglagesMarketing();
  if (r === null || !r.actif) notFound();
  const q = await searchParams;
  const refus = typeof q.refus === 'string' && CODE.test(q.refus) ? q.refus : null;
  const codes = typeof q.codes === 'string' ? q.codes.split(',').filter((c) => CODE.test(c)).slice(0, 5) : [];
  const fait = typeof q.fait === 'string' && /^\d{1,6}$/.test(q.fait) ? q.fait : null;
  const c = await lireChecklist(base().db);
  return (
    <>
      <EnTete
        ariane={[{ href: '/marketing', libelle: 'Marketing' }, { href: '/marketing/contenu', libelle: 'Contenu marketing' }]}
        titre="Checklist du contenu"
        phrase="Ce que l’agent doit suivre pour chaque contenu, et ce que le code vérifie avant « prêt ». Chaque enregistrement crée une version, journalisée."
        marqueurs={<EtatModule r={r} urlPublique={urlPubliqueMarketing()} />}
      />
      {fait !== null && <p className="secondaire marge-nulle" role="status" data-fait={fait}>Version {fait} enregistrée : elle vaut pour les prochaines vérifications.</p>}
      {refus !== null && <p className="cp-alerte" role="alert" data-refus={refus}>{REFUS_CONTENU_EN_CLAIR[refus] ?? `Refusé (${refus}).`}{codes.length > 0 && ` (${codes.join(', ')})`}</p>}
      <Section titre={`Version ${c.version}${c.version === 0 ? ', par défaut' : ''}`} id="titre-checklist-version"
        action={<Link href="/marketing/contenu" className="bouton bouton-secondaire">Retour aux contenus</Link>}>
        <p className="secondaire marge-nulle">
          {c.creeLe === null ? 'Checklist par défaut, écrite pour une marque de cosmétiques professionnels.' : <>Enregistrée le {dateParis(c.creeLe)} par <span className="code coupe">{c.auteur}</span>.</>}
          {' '}Un contrôle « par le code » doit être l’un de : <span className="code">{CONTROLES_CODE.join(', ')}</span>. Pour retirer une exigence, videz son code et son libellé.
        </p>
        <form action={enregistrerChecklistAction} className="formulaire carte" data-formulaire-checklist={c.version}>
          <input type="hidden" name="version" value={c.version} />
          <datalist id="controles-code">{CONTROLES_CODE.map((k) => <option key={k} value={k} />)}</datalist>
          {c.exigences.map((e, i) => <LigneExigence key={e.code} e={e} i={i} />)}
          <LigneExigence e={VIDE} i={c.exigences.length} />
          <button type="submit" className="bouton bouton-principal">Enregistrer une nouvelle version</button>
        </form>
      </Section>
    </>
  );
}
