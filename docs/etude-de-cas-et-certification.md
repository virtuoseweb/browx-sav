# Étude de cas, certification et programme partenaires

Statut : recherche du 2026-10-24, en partie de seconde main. À recouper avec les pages officielles avant toute décision.

## 1. Ce que disent les sources

**Programme partenaires (Services Track)**, source officielle : `anthropic.com/news/services-track-partner-hub`.

| Niveau | Personnes certifiées actives | Clients conjoints déployés en production (12 derniers mois) | Histoires clients publiques |
| --- | --- | --- | --- |
| Select | 10 | 2 | 1 |
| Preferred | 100 | 15 | 3 |

- La participation est gratuite ; l'entrée se fait au niveau « Registered », avec un engagement de certifier 10 praticiens ; le partenariat proprement dit commence à Select.
- Les certifications appartiennent aux personnes, pas à l'entreprise, via les examens de la Partner Academy ; le compte exige aussi que la personne ait utilisé Claude dans les 90 derniers jours.
- La page ne définit pas formellement « client conjoint » ni « en production », ni la preuve attendue. Procédure de candidature : `claude.com/partners`.

**Examen Claude Certified Architect (Foundations)**, sources de seconde main (blogs) : pas de prérequis obligatoire, 6 mois d'expérience en production recommandés ; examen surveillé de 60 questions en scénarios (dont un scénario de support client). Une source dit que l'accès à l'examen passe par le Partner Network : **à vérifier sur la page officielle de la Partner Academy**.

## 2. Ce que cela change pour Simon

- Les « un ou deux projets en production » correspondent au niveau **Select** (2 clients conjoints en production + 1 histoire publique), pas à l'examen individuel d'après ce que j'ai trouvé.
- Select exige **10 personnes certifiées** : seul, Select n'est pas atteignable. À clarifier auprès du programme : le niveau Registered convient-il à une structure d'une personne, et sous quelle condition ?
- La certification individuelle est un objectif distinct : ce projet fournit l'expérience de production, pas la réussite à l'examen, dont les sujets (Agent SDK, MCP, Claude Code) ne sont pas tous touchés par ce système.

## 3. Rendre le projet « prouvable »

À mettre en place maintenant, car certains éléments ne se rattrapent pas :

1. **Accord écrit de Brow.X** pour une étude de cas publique : nom, citation, chiffres, éventuellement logo. Sans lui, pas d'histoire publique.
2. **Situation de départ mesurée avant la mise en service** (jalon M1) : volume, temps par ticket, délai de première réponse. Sans mesure avant, pas de gain démontrable.
3. **Date de mise en production et usage Claude documentés** : clé et espace de travail dédiés à Brow.X, journal par cas, dépense. À utiliser comme preuve ; demander au programme quel format de preuve est attendu.
4. **Résultats chiffrés à J+30 puis J+90** (jalon M6), avec taux de cas traités seuls, d'exceptions, de relances client après réponse.
5. **Journal des décisions d'architecture** : déjà tenu dans `docs/` ; il sert de matière à l'étude de cas.
6. **Anonymisation** : l'étude de cas ne contient aucune donnée personnelle de clients finaux de Brow.X.

## 4. Questions à poser au programme

1. Une structure d'une personne peut-elle entrer en Registered, et quel est le délai pour certifier 10 praticiens ?
2. Qu'est-ce qu'un « client conjoint déployé en production » : quelles preuves, et le projet doit-il être déclaré avant la mise en service ?
3. L'examen exige-t-il l'appartenance au réseau ? Prérequis réels ?
4. L'étude de cas publique : format, validation par Anthropic, droits d'utilisation du nom du client.

## 5. Plan d'étude de cas (squelette)

Contexte Brow.X · problème mesuré · solution (architecture, garde-fous, autonomie) · mise en production (date, étapes) · résultats avant/après · coût de fonctionnement · limites et leçons · citation du client · accord de publication.
