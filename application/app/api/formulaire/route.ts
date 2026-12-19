// Formulaire de contact de la boutique avec photos : route publique (hors proxy.ts), gardée par lib/formulaire-photos.ts (origine, champ piège,
// tailles, signature des photos, plafond horaire). Ce fichier ne branche que les dépendances réelles : boîte SAV et jeton Gmail de l'application.
import { cleFormulaire } from '../../../../connectors/formulaire-signature.ts';
import { deposerFormulaire, deposesRecemment } from '../../../../connectors/gmail-formulaire.ts';
import { creerOptions, creerPost } from '../../../lib/formulaire-photos.ts';
import { accesGmail, avecJetonGmail, boiteSav } from '../../../lib/lecture-directe.ts';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const acces = () => {
  const a = accesGmail(process.env);
  if (a === null) throw new Error('gmail non configuré');
  return a;
};

export const OPTIONS = creerOptions();
export const POST = creerPost({
  cle: cleFormulaire(process.env.GOOGLE_CLIENT_SECRET),
  boite: boiteSav(process.env),
  deposesRecemment: () => avecJetonGmail(acces(), {}, (jeton) => deposesRecemment(jeton)),
  deposer: async (mime) => { await avecJetonGmail(acces(), {}, (jeton) => deposerFormulaire(jeton, mime)); },
});
