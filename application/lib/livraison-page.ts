// Livraison Shopify d'une commande, lue une seule fois par affichage de page (cache de React) : la colonne de droite, les réponses types et la réponse
// préparée montrent le même n° et le même lien. Rien n'est gardé après le rendu (adresse, lien qui porte souvent le code postal).
import 'server-only';
import { cache } from 'react';
import { lireLivraisonShopify } from './lecture-directe.ts';

export const livraisonDeLaPage = cache((numero: string) => lireLivraisonShopify(process.env, numero));
