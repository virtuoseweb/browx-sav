'use server';
// Server Actions du module Marketing (lot M1, docs/application.md §3 ter), réservées à l'administration : chacune relit la session (une action se poste
// sans passer par la page) et le réglage du module (coupé : refus). Aucun envoi ici : planifier écrit les destinataires, le job jobs/marketing.ts envoie.
// - creer : brouillon (texte de l'équipe, seule variable {prenom}), puis la page de la campagne.
// - planifier : aperçu RECALCULÉ ici (liste relue, exclusions refaites en base), case et nombre affiché revérifiés par store/marketing.ts planifier ;
//   jamais un aperçu venu du navigateur.
// - arreter : la campagne ne prend plus aucun destinataire.
import { redirect } from 'next/navigation';
import { auth, autorisee } from '../../../auth.ts';
import { base } from '../../../lib/base.ts';
import { apercuDeListe, reglagesMarketing } from '../../../lib/marketing.ts';
import { arreter as arreterCampagne, creerBrouillon, lireCampagne, planifier as planifierCampagne } from '../../../../store/marketing.ts';
import { roleDe } from '../../../../store/reglages.ts';
import type { Role } from '../../../../store/reglages.ts';
import { listeDeCode } from '../../../../connectors/shopify-marketing.ts';

const champ = (f: FormData, nom: string): string => {
  const v = f.get(nom);
  return typeof v === 'string' ? v : '';
};
const ID = /^[1-9]\d{0,9}$/;

// Session, administration, module ouvert ; service hors pause pour ce qui fait avancer une campagne. Rend le membre ou le code du refus.
async function garde(avancer: boolean): Promise<{ adresse: string; role: Role } | string> {
  const session = await auth();
  const adresse = session?.user?.email ?? '';
  const role = roleDe(adresse, autorisee(adresse), process.env.ADRESSES_ADMIN);
  if (role === null) redirect('/connexion');
  if (role !== 'admin') return 'reserve_admin';
  const r = await reglagesMarketing();
  if (r === null || !r.actif) return 'module_coupe';
  if (avancer && r.arret) return 'arret_general';
  return { adresse, role };
}

export async function creer(f: FormData): Promise<void> {
  const retour = `/marketing/campagnes/nouvelle?liste=${encodeURIComponent(listeDeCode(champ(f, 'liste'))?.code ?? '')}`;
  const m = await garde(false);
  if (typeof m === 'string') redirect(`${retour}&refus=${m}`);
  const r = await creerBrouillon(base().db, { role: m.role, auteur: m.adresse, liste: champ(f, 'liste'), intitule: champ(f, 'intitule'), sujet: champ(f, 'sujet'), contenu: champ(f, 'contenu') });
  if (!r.ok) redirect(`${retour}&refus=${r.refus}`);
  redirect(`/marketing/campagnes/${r.id}`);
}

export async function planifier(f: FormData): Promise<void> {
  const id = champ(f, 'campagne');
  if (!ID.test(id)) redirect('/marketing/campagnes');
  const page = `/marketing/campagnes/${id}`;
  const m = await garde(true);
  if (typeof m === 'string') redirect(`${page}?refus=${m}`);
  const { db } = base();
  const c = await lireCampagne(db, Number(id));
  const liste = c === null ? null : listeDeCode(c.liste);
  if (liste === null) redirect(`${page}?refus=campagne_inconnue`);
  const r = await reglagesMarketing();
  const a = await apercuDeListe(db, liste.code, r!.frequenceJours, new Date());
  if (a.etat !== 'ok') redirect(`${page}?refus=shopify_indisponible`);
  const nombre = /^\d{1,4}$/.test(champ(f, 'nombre')) ? Number(champ(f, 'nombre')) : null;
  const p = await planifierCampagne(db, { role: m.role, auteur: m.adresse, campagneId: Number(id), confirme: champ(f, 'confirme') === 'oui', nombre, apercu: a.valeur });
  redirect(p.ok ? `${page}?fait=planifiee` : `${page}?refus=${p.refus}`);
}

export async function arreter(f: FormData): Promise<void> {
  const id = champ(f, 'campagne');
  if (!ID.test(id)) redirect('/marketing/campagnes');
  const page = `/marketing/campagnes/${id}`;
  const m = await garde(false);
  if (typeof m === 'string') redirect(`${page}?refus=${m}`);
  const r = await arreterCampagne(base().db, { role: m.role, auteur: m.adresse, campagneId: Number(id) });
  redirect(r.ok ? `${page}?fait=arretee` : `${page}?refus=${r.refus}`);
}
