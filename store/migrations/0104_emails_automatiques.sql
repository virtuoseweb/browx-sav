-- E-mails automatiques (EMAILS-AUTO-1222) : deux tables, purement additives, et cinq e-mails prêts, COUPÉS.
-- `emails_auto` : un e-mail écrit par l'équipe pour un évènement de commande Shopify. `emails_auto_envois` : une ligne par e-mail, commande et occurrence,
-- réservée AVANT l'appel (clé primaire : jamais deux fois le même e-mail pour une commande). Aucune adresse ni aucun nom de cliente.
-- « Facture à l'expédition » remplace le réglage `factures_envoi_auto` (migration 0103) : il reste ouvert depuis le même instant s'il l'était, et les
-- factures déjà parties sont reprises (aucune facture en double).
-- Retour arrière, à la main :
--   DROP TABLE IF EXISTS "emails_auto_envois"; DROP TABLE IF EXISTS "emails_auto";
--   DELETE FROM "drizzle"."__drizzle_migrations" WHERE "created_at" = 1801650000000;
CREATE TABLE "emails_auto" (
  "id" integer PRIMARY KEY GENERATED ALWAYS AS IDENTITY,
  "intitule" text NOT NULL,
  "evenement" text NOT NULL,
  "delai_jours" integer DEFAULT 0 NOT NULL,
  "sujet" text NOT NULL,
  "contenu" text NOT NULL,
  "piece" text,
  "actif_depuis" timestamp with time zone,
  "archive_le" timestamp with time zone,
  "maj_par" text NOT NULL,
  "maj_le" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "emails_auto_evenement" CHECK ("evenement" in ('commande_passee', 'paiement_attendu', 'expediee_en_partie', 'commande_expediee', 'en_livraison', 'livraison_echouee', 'commande_livree', 'commande_annulee', 'commande_remboursee')),
  CONSTRAINT "emails_auto_piece" CHECK ("piece" is null or "piece" in ('facture', 'avoir', 'bon_livraison', 'recu', 'retour')),
  CONSTRAINT "emails_auto_delai" CHECK ("delai_jours" between 0 and 30),
  CONSTRAINT "emails_auto_longueurs" CHECK (char_length("intitule") between 1 and 80 and char_length("sujet") between 1 and 150 and char_length("contenu") between 1 and 5000 and char_length("maj_par") between 1 and 200),
  CONSTRAINT "emails_auto_archive" CHECK ("archive_le" is null or "actif_depuis" is null)
);
--> statement-breakpoint
CREATE TABLE "emails_auto_envois" (
  "email_id" integer NOT NULL REFERENCES "emails_auto"("id"),
  "commande" text NOT NULL,
  "occurrence" text NOT NULL,
  "piece" text,
  "etat" text NOT NULL,
  "detail" text,
  "message_id" text,
  "fil_id" text,
  "cree_le" timestamp with time zone DEFAULT now() NOT NULL,
  "maj_le" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "emails_auto_envois_pk" PRIMARY KEY ("email_id", "commande", "occurrence"),
  CONSTRAINT "emails_auto_envois_commande" CHECK ("commande" ~ '^#[A-Z0-9-]{1,20}$'),
  CONSTRAINT "emails_auto_envois_occurrence" CHECK ("occurrence" ~ '^(unique|r[0-9]{1,3})$'),
  CONSTRAINT "emails_auto_envois_etat" CHECK ("etat" in ('en_cours', 'envoye', 'echec', 'sans_objet')),
  CONSTRAINT "emails_auto_envois_detail" CHECK ("detail" is null or char_length("detail") <= 80)
);
--> statement-breakpoint
CREATE INDEX "emails_auto_envois_maj" ON "emails_auto_envois" ("etat", "maj_le");
--> statement-breakpoint
CREATE INDEX "emails_auto_envois_fil" ON "emails_auto_envois" ("fil_id");
--> statement-breakpoint
CREATE INDEX "emails_auto_envois_commande_idx" ON "emails_auto_envois" ("commande");
--> statement-breakpoint
INSERT INTO "emails_auto" ("intitule", "evenement", "delai_jours", "sujet", "contenu", "piece", "actif_depuis", "maj_par") VALUES
  ('Commande passée', 'commande_passee', 0, 'Merci pour votre commande {numero}', 'Bonjour {prenom},

Merci pour votre commande {numero} ! 💗 Nous la préparons.

Une question ? Répondez simplement à cet e-mail.

Belle journée,
L’équipe Brow.X Professionnel ✨', null, null, 'service'),
  ('Facture à l’expédition', 'commande_expediee', 0, 'Votre facture Brow.X, commande {numero}', 'Bonjour {prenom},

Merci pour votre commande ! 💗

Votre commande {numero} a été préparée. Vous trouverez votre facture en pièce jointe.

Une question ? Répondez simplement à cet e-mail.

Belle journée,
L’équipe Brow.X Professionnel ✨', 'facture', (SELECT "maj_le" FROM "parametres" WHERE "cle" = 'factures_envoi_auto' AND "valeur" = 'oui'), 'service'),
  ('Commande livrée', 'commande_livree', 0, 'Votre commande {numero} est arrivée', 'Bonjour {prenom},

Votre commande {numero} a été livrée. Nous espérons qu’elle vous plaît ! 💗

Si quelque chose ne va pas, répondez à cet e-mail : nous nous en occupons.

Belle journée,
L’équipe Brow.X Professionnel ✨', null, null, 'service'),
  ('Commande annulée', 'commande_annulee', 0, 'Votre commande {numero} est annulée', 'Bonjour {prenom},

Votre commande {numero} a bien été annulée.

Une question ? Répondez simplement à cet e-mail.

Belle journée,
L’équipe Brow.X Professionnel ✨', null, null, 'service'),
  ('Remboursement et avoir', 'commande_remboursee', 0, 'Votre remboursement, commande {numero}', 'Bonjour {prenom},

Nous avons remboursé {montant_rembourse} pour votre commande {numero}. Vous trouverez votre avoir en pièce jointe.

Le délai d’affichage sur votre compte dépend de votre banque.

Une question ? Répondez simplement à cet e-mail.

Belle journée,
L’équipe Brow.X Professionnel ✨', 'avoir', null, 'service');
--> statement-breakpoint
INSERT INTO "emails_auto_envois" ("email_id", "commande", "occurrence", "piece", "etat", "detail", "message_id", "fil_id", "cree_le", "maj_le")
SELECT e."id", f."commande", 'unique', 'facture', CASE f."etat" WHEN 'envoyee' THEN 'envoye' ELSE f."etat" END, f."detail", f."gmail_id", f."fil_id", f."cree_le", f."maj_le"
FROM "factures_envoyees" f CROSS JOIN (SELECT "id" FROM "emails_auto" WHERE "evenement" = 'commande_expediee' ORDER BY "id" LIMIT 1) e;
