-- Paiements en ligne (SasPay) : une ligne par tentative de paiement.
--
-- À exécuter UNE fois dans l'éditeur SQL de Supabase.
--
-- Table FERMÉE au rôle anon (RLS activée, aucune politique) : seul le serveur
-- (clé service_role, voir api/_lib/paiements.js) la lit et l'écrit. Elle donne
-- des droits (elle crée des codes d'accès), comme `abonnes` : jamais lisible
-- depuis le navigateur.
--
-- Le téléphone du client n'est PAS stocké en clair (seulement ses derniers
-- chiffres, pour s'y retrouver) ; il part directement chez SasPay.

create table if not exists paiements (
  id uuid primary key,
  saspay_id text unique,                      -- identifiant du paiement chez SasPay
  plan text not null,                         -- creator | pro | jeton
  qte integer not null default 1,             -- nombre de jetons (1 sinon)
  montant integer not null,                   -- prix décidé par le serveur, en FCFA
  devise text not null default 'XOF',
  pays text,
  reseau text,                                -- ex. mtn_bj
  prenom text,
  telephone_masque text,                      -- ex. +229***050
  code_existant text,                         -- renouvellement / ajout de jetons sur un code déjà détenu
  statut text not null default 'en_attente',  -- en_attente | reussi | echoue | anomalie
  mode text not null default 'test',          -- test (sk_test_) | live (sk_live_)
  code_acces text,                            -- code créé ou mis à jour après un paiement réussi
  active_le timestamptz,                      -- réservation de l'activation (une seule fois)
  erreur text,
  cree_le timestamptz not null default now()
);

alter table paiements enable row level security;

-- Comptabilité (ajoutées après coup, sans risque si la table existe déjà) :
-- montant_debite = ce que le client a réellement déboursé (frais compris en
-- mode ADD_ON), montant_net = ce qui revient au marchand (net_amount SasPay).
alter table paiements add column if not exists montant_debite numeric;
alter table paiements add column if not exists montant_net numeric;

create index if not exists paiements_statut_idx on paiements (statut, cree_le desc);
