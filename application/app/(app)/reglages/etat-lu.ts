// État du service pour les pages du lot U7 (Réglages, Réponses types) : les mêmes lectures et la même fonction que la barre du haut
// (components/etat-service.tsx, lib/etat-service.ts phraseEtat), en cache pour la requête. Une seule source : en pause, aucun sujet n'est
// dit « Je réponds seule » et aucune réponse n'est dite « partir » ; une lecture en échec ne suppose rien.
import { cache } from 'react';
import { base } from '../../../lib/base.ts';
import { jetonDeclencheur } from '../../../lib/declencheur.ts';
import { DELAI_PASSAGE_MS, departPrevu } from '../../../lib/envoi-manuel.ts';
import { phraseEtat } from '../../../lib/etat-service.ts';
import { auteurPourEquipe } from '../../../lib/modeles.ts';
import { roleDe } from '../../../../store/reglages.ts';
import type { PhraseEtat } from '../../../lib/etat-service.ts';
import { reglagesEnvoiManuel } from '../../../../store/db.ts';
import { reglages } from '../../../../store/tableau.ts';
import type { Lu, ReglagesLus } from '../../../../store/tableau.ts';

export const lireEtatService = cache(async (): Promise<PhraseEtat> => {
  const { db } = base();
  const [r, manuel] = await Promise.all([
    reglages(db).catch((): ReglagesLus | null => null),
    reglagesEnvoiManuel(db).then((m): Lu<boolean> => ({ valeur: m.actif }), (e: unknown): Lu<boolean> => ({ illisible: e instanceof Error ? e.message : 'illisible' })),
  ]);
  const maintenant = new Date();
  return phraseEtat({
    reglages: r, envoiManuelActif: manuel, jeton: jetonDeclencheur(process.env) !== null,
    departImmediat: departPrevu(maintenant).getTime() - maintenant.getTime() <= DELAI_PASSAGE_MS,
  });
});

// Qui a modifié une réponse type, dit à l'équipe : « vous », « Simon » (adresse d'administration) ou « l'équipe », jamais l'adresse.
export const quiPourEquipe = (auteur: string, courante: string): string =>
  auteurPourEquipe(auteur, courante, roleDe(auteur, true, process.env.ADRESSES_ADMIN) === 'admin');
