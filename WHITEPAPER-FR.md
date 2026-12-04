# Landing Pad : livre blanc

Version 0.1 · 22 novembre 2026 · Phase de réseau de test

Landing Pad est une plateforme de lancement de meme coins où chaque jeton a un prix plancher couvert par de l'argent conservé dans un contrat dont personne ne peut retirer les fonds. Ce document explique son fonctionnement, ce qu'elle protège, ce qu'elle ne protège pas, et ce qui est construit aujourd'hui.

## 1. Le problème

La plupart des lancements de meme coins finissent de la même manière. Les premiers acheteurs et le créateur détiennent des jetons qui ne leur ont presque rien coûté, et ils les vendent à ceux qui arrivent ensuite. Sur une courbe de liaison classique, l'argent du pool ne représente qu'une fraction de la valeur de marché : le prix n'a donc rien sous lui quand les ventes commencent. Les protections habituelles (blocages, libération progressive, taxes à la vente) reposent sur une promesse à tenir ou sur une règle qui peut être modifiée.

Landing Pad supprime les jetons bon marché du début et place de l'argent réel sous chaque jeton.

## 2. Fonctionnement d'un jeton

Tous les jetons lancés sur Landing Pad ont les mêmes conditions. Le créateur choisit seulement le nom, le symbole, l'image, la description et les liens.

| Condition | Valeur |
|---|---|
| Offre totale | 1,000,000,000 jetons, créés une seule fois |
| Vente | Les 800,000,000 premiers jetons à un prix fixe unique |
| Prix de vente (réserve en dollars) | $0.0001 par jeton, soit une capitalisation de $100,000 |
| Au-dessus du plancher | Les 200,000,000 derniers jetons, sur une courbe de prix croissante |
| Frais de transaction | 1.25 % de chaque achat et de chaque vente |
| Limite par portefeuille | 2.5 % de l'offre (25,000,000 jetons) par portefeuille |
| Jetons donnés au créateur | Aucun |

### 2.1 Un seul prix pour tous

Les 800 premiers millions de jetons sont vendus au même prix à tout le monde, créateur compris. Il n'y a pas de tour initial à bas prix : personne ne détient de jetons qui lui ont coûté moins cher que les vôtres.

### 2.2 Le plancher couvert

Chaque jeton qui sort du marché dépose un prix plancher dans la **réserve du plancher** de ce jeton. La réserve contient donc toujours de quoi racheter tous les jetons en circulation au prix plancher. Tout détenteur peut revendre au marché à tout moment et recevoir le prix plancher, moins les frais de 1.25 %.

Exemple avec une réserve en dollars :

| Étape | Montant |
|---|---|
| Vous payez | $1,000.00 |
| Frais à l'achat (1.25 %) | $12.50 |
| Jetons reçus | 9,875,000 |
| Vous les revendez tous au prix plancher | $987.50 avant frais |
| Frais à la vente (1.25 %) | $12.34 |
| Vous recevez | $975.16 |

Un achat suivi d'une vente au prix plancher coûte 2.48 % de frais. C'est le maximum qu'un acheteur au prix plancher peut perdre du fait du mécanisme lui-même. Les risques de la section 6 sont distincts.

### 2.3 Graduation et plancher croissant

Quand les 800 millions de jetons de la vente sont vendus, le jeton est **gradué**. À partir de là, les 0.45 % de chaque transaction qui restent dans la réserve la rendent plus grande que nécessaire, et le prix plancher est relevé en conséquence :

> prix plancher = réserve du plancher ÷ le plus grand de (jetons en circulation, 800,000,000)

Le prix plancher ne baisse jamais. À la graduation, la réserve contient environ $80,365 pour un jeton à $100,000 : le plancher démarre donc environ 0.46 % au-dessus du prix de vente et monte avec le volume des échanges.

### 2.4 Au-dessus du plancher

Les 200 derniers millions de jetons coûtent le prix plancher plus une prime qui augmente à mesure qu'ils s'épuisent. La prime est conservée dans une **réserve de primes** distincte et elle est restituée quand les jetons sont revendus le long de la même ligne.

| Jetons de la courbe vendus | Prix du jeton suivant | Valeur de marché à ce prix |
|---|---|---|
| 0 | $0.0001 | $100,000 |
| 100,000,000 | environ $0.0004 | environ $400,000 |
| 150,000,000 | environ $0.0016 | environ $1,600,000 |
| 190,000,000 (fin de la courbe) | environ $0.04 | environ $40,000,000 |

Le plancher ne couvre que le prix plancher. Un acheteur qui paie une prime au-dessus du plancher peut perdre cette prime si d'autres vendent avant lui.

### 2.5 Où vont les 1.25 %

| Part | Destinataire | But |
|---|---|---|
| 0.30 % | Le créateur du jeton | Versé seulement quand le jeton est échangé |
| 0.45 % | La réserve du plancher du jeton | Relève le plancher pour tous les détenteurs après la graduation |
| 0.50 % | Le portefeuille de la plateforme | Fait fonctionner la plateforme |

### 2.6 La limite par portefeuille

Aucun portefeuille ne peut détenir plus de 2.5 % de l'offre d'un jeton. Cela s'applique à tous les portefeuilles, celui du créateur compris. La limite restreint ce qu'une adresse peut vendre d'un coup. Elle ne peut pas empêcher une personne d'utiliser plusieurs portefeuilles : une blockchain ne sait pas que deux adresses appartiennent à la même personne.

### 2.7 Sur les réseaux de test : trois plans

Le plan 1 est la monnaie décrite ci-dessus. Deux changements fonctionnent uniquement sur les réseaux de test (Sepolia et Solana devnet), avec de l'argent de test sans valeur, pour que chacun puisse les essayer et voter. Aucun ne fonctionne sur un réseau réel.

**Plan 2 : protection facultative.** Avant un achat au-delà de la vente, l'acheteur peut mettre de côté à son nom 0 %, 30 %, 50 % ou 70 % de la somme. Cette part n'achète aucune monnaie et ne fait pas bouger le prix. À la vente, elle revient sans frais, au prorata des monnaies vendues, et un portefeuille qui a tout vendu peut reprendre le reste. Un achat protégé n'a pas de limite par portefeuille ; les autres achats gardent la limite de 2,5 %. La protection réduit la perte de celui qui vend en dernier. Elle ne la supprime pas.

**Plan 3 : une courbe en deux phases.** Dans la première phase, les 100 premiers millions de monnaies de la courbe montent vite, jusqu'à une valeur de marché proche de 100 millions de dollars. Dans la seconde, les 100 derniers millions s'échangent comme un pool à produit constant d'une profondeur de départ d'environ 10 millions de dollars : le prix bouge lentement, jusqu'à environ 112 milliards de dollars quand 197 millions de monnaies de la courbe sont vendues.

| Valeur de marché | Monnaies de la courbe vendues | Argent versé, environ |
|---|---|---|
| 100 millions $ | 100 millions | 0,4 million $ |
| 1 milliard $ | 168 millions | 22 millions $ |
| 10 milliards $ | 190 millions | 90 millions $ |
| 100 milliards $ | 196,8 millions | 307 millions $ |

Dans la seconde phase, faire bouger le prix de 1 % demande environ 50 000 $ d'achats à 100 millions et environ 160 000 $ à 1 milliard, et les ventes le font baisser tout aussi graduellement. Sous 100 millions, la courbe monte plus vite que dans le plan 1. Dans tous les plans, un acheteur qui paie au-dessus du plancher et vend après les autres peut perdre ce qu'il a payé au-dessus du plancher ; le plancher ne couvre que le prix plancher.

## 3. Qui contrôle quoi

| Élément | Qui peut déplacer ses fonds ou le modifier |
|---|---|
| Les réserves d'un jeton | Personne. L'argent ne sort que vers un vendeur selon la formule, vers le créateur au titre des frais de 0.30 %, ou vers le portefeuille de la plateforme au titre des frais de 0.50 % |
| Un jeton | Ses détenteurs uniquement. Pas de nouvelle émission, pas de pause, pas de liste noire, pas de frais au-delà de 2 % |
| Le portefeuille de la plateforme | L'équipe de la plateforme. Il reçoit les frais de 0.50 % |
| Le propriétaire de la fabrique | Peut changer le portefeuille de la plateforme et fixer les frais de trading et leur répartition, jamais au-delà de 2 % au total, y compris des promotions de 90 jours au plus. Rien d'autre : pas de pause, pas de gel, pas d'accès aux réserves. Les correctifs de sécurité sortent dans une nouvelle version |

Les contrats du jeton et du marché n'ont ni propriétaire, ni mise à jour, ni pause, ni fonction de retrait. Le créateur n'a aucun droit particulier après le lancement. Les tests figent la liste complète des fonctions qui peuvent modifier l'état : ajouter une fonction d'administration fait échouer la compilation.

Le coût de cette conception : si un bug est découvert après le lancement, personne ne peut mettre en pause ni corriger un marché en service.

**Règles contre les attaques sandwich.** Un sandwich, c'est un bot qui achète juste avant un trader et revend juste après, en gardant la différence. Les versions de test les plus récentes refusent sa forme rapide. Sur les réseaux EVM, un portefeuille ne peut ni vendre ni envoyer une pièce dans le bloc où il l'a achetée (fabrique `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` sur Sepolia). Sur Solana, une pièce doit être conservée 10 slots, environ 4 secondes, avant d'être vendue ou envoyée ; le transfer hook de Token-2022 le vérifie à chaque transfert entre portefeuilles. Un test d'attaque de 718 transactions sur Solana devnet n'a enfreint aucune des deux règles. Un sandwich plus lent, qui attend la fin du délai, peut encore gagner aux dépens d'un trader qui accepte un large glissement de prix. Le supprimer complètement exige un règlement par lots, ce que fait PoEF (section 7).

## 4. Pour les créateurs

- Lancer un jeton coûte une transaction réseau. Il n'y a pas de frais de listing.
- Le créateur ne reçoit aucun jeton. Pour en détenir, il achète au prix de vente comme tout le monde, dans la même limite de 2.5 % ; avec les achats protégés (plan 2), le portefeuille du créateur s'arrête à 5 %.
- Le créateur gagne 0.30 % de chaque transaction sur son jeton, versé automatiquement dans son portefeuille au fil des transactions.
- Règles de lancement pour le portefeuille du créateur lui-même, imposées par les contrats : il ne vend rien pendant 30 jours après le lancement ; ensuite, 3 % des jetons qu'il a achetés se libèrent chaque jour (99 % au jour 63, tous au jour 64) ; et il ne peut pas envoyer de jetons vers un autre portefeuille avant le jour 64. Ces règles lient un seul portefeuille. Un créateur qui achète par d'autres portefeuilles n'est pas arrêté par elles ; le rapport des 100 premiers acheteurs, sur la page de chaque jeton, montre les portefeuilles liés au créateur.

## 5. Réseaux et monnaies de réserve

- **Réseaux.** Les contrats fonctionnent sur tout réseau EVM : Ethereum, BNB Chain, Base, Arbitrum, Optimism, Polygon, Avalanche, Robinhood Chain et d'autres. Un jeton vit sur le réseau où il a été lancé.
- **Monnaie de réserve.** Chaque déploiement de la plateforme fixe le prix de ses jetons et les couvre dans un seul token : un stablecoin en dollars (USDT ou USDC) ou un autre token standard, comme une action tokenisée. Avec une action tokenisée, le plancher est un nombre d'actions : sa valeur en dollars suit donc l'action.
- **Payer avec la monnaie du réseau.** Là où un routeur d'échange est connecté, les acheteurs peuvent payer et être payés en ETH ou en BNB. Le paiement est converti à l'entrée et à la sortie ; la réserve ne contient que le token de réserve.
- **Recevoir sur un autre réseau.** Sur une plateforme adossée à l'USDC, un vendeur peut vendre sur le réseau du jeton et recevoir les dollars sur un autre réseau. Le transfert passe par le pont USDC de Circle (CCTP), et la plateforme ne détient rien entre-temps. Circle prélève ses propres frais sur le montant. Ce n'est pas disponible sur une plateforme adossée à l'USDT ou à une action tokenisée, ni sur BNB Chain et Robinhood Chain, que le pont de Circle ne dessert pas.

## 6. Risques

Lisez cette section avant d'utiliser la plateforme avec quoi que ce soit de valeur.

- **Non audité.** Les contrats ont passé leurs propres tests, dont des échanges aléatoires et des simulations d'attaques. Ils n'ont pas été examinés par un auditeur de sécurité indépendant. Un bug pourrait entraîner une perte de fonds. Une revue interne menée par IA, avec les méthodes et les outils libres des cabinets d'audit (Slither, fuzzing à états, cargo-audit, listes OWASP et Solana), n'a trouvé aucun problème critique, élevé ou moyen ouvert ; ce n'est pas un audit externe (SECURITY-REVIEW.md, 3 décembre 2026).
- **Pas de secours.** Personne ne peut mettre en pause ni réparer un marché en service. Cela protège la réserve contre les personnes et supprime le filet de sécurité contre les bugs.
- **Frais.** Acheter puis vendre au prix plancher coûte 2.48 % au total.
- **Risque de prime.** Le plancher protège le prix plancher. L'argent payé au-dessus du plancher n'est pas protégé.
- **Risque du token de réserve.** Un stablecoin peut perdre sa parité et son émetteur peut geler une adresse. Une action tokenisée suit son action et peut restreindre qui a le droit de la détenir. Les contrats ne peuvent se défendre contre rien de cela.
- **Risque d'échange.** Payer avec la monnaie du réseau dépend du routeur et de sa liquidité, et peut coûter plus cher que payer avec le token de réserve.
- **Risque de pont.** Une vente payée sur un autre réseau dépend du pont de Circle pour y livrer les dollars. Si Circle est lent ou s'arrête, la livraison attend. Les contrats ne peuvent ni l'accélérer ni annuler la vente.
- **Portefeuilles liés.** La limite de 2.5 % s'applique par adresse.
- **Les jetons envoyés au marché par simple transfert**, au lieu d'une vente, sont perdus pour l'expéditeur.
- **Le plancher est un mécanisme.** C'est le montant que le contrat paiera, en token de réserve, pour un jeton. Ce n'est pas une promesse de gain ni une assurance.

## 7. PoEF : Preuve d'équité économique

PoEF est le protocole de recherche de Landing Pad pour des marchés vérifiables. Il a deux parties : un marché par lots dont les règles de règlement sont écrites dans le contrat, et un ensemble de vérifications que chacun peut exécuter sur chaque lot réglé. Les pièces Landing Pad ne s'échangent pas encore via PoEF ; il fonctionne sur ses propres marchés de test, et son intégration à Landing Pad est en cours.

**Un seul prix par lot.** Les ordres sont collectés pendant une fenêtre fixe (cinq minutes sur le marché de test Sepolia), leur argent ou leurs pièces placés en séquestre. À la fermeture, chacun peut soumettre le règlement ; le contrat le recalcule à partir des ordres et rejette tout ce qui diffère. Tous les ordres du lot s'exécutent à un prix de compensation unique, celui auquel le plus de pièces changent de mains. Si un côté dépasse l'autre à ce prix, le côté court est partagé au prorata de la taille. Arriver le premier ne donne donc aucun meilleur prix, et un bot n'a personne devant qui passer. Le contrat du marché n'a ni propriétaire, ni mise à jour, ni fonction d'administration, et il stocke le hash du texte de ses règles pour les comparer aux règles publiées.

**Huit moteurs.** Chaque lot réglé est vérifié par huit moteurs. Chacun dit ce qu'il a vérifié et ce qu'il ne couvre pas.

| Moteur | Ce qu'il vérifie |
|---|---|
| Fair Genesis | Le contrat est la version publiée, avec les paramètres publiés et sans propriétaire, et il a démarré vide |
| Fair Inclusion | Chaque ordre accepté par le contrat est dans le lot, et aucun n'est arrivé hors de la fenêtre |
| Fair Execution | Le prix et chaque exécution sont ceux que donnent les règles publiques pour les ordres acceptés |
| Fair Exit | S'il n'y a pas assez pour tous les vendeurs, chacun reçoit la même part, et personne ne vend sous sa limite |
| Solvency | Ce que détient le marché couvre tout ce qu'il doit aux ordres non réclamés, plus les frais |
| Anti-Extraction | Dans un lot, arriver le premier ne rapporte rien : un prix, et les mêmes exécutions quel que soit l'ordre d'arrivée |
| Economic Integrity | Chaque unité entrée égale chaque unité sortie, jusqu'à la dernière |
| Accountability | Un lot laissé expirer est prouvé par l'état du marché lui-même et payé par la caution de l'opérateur |

Sur le marché de test Sepolia, le lot 8 a passé sept moteurs ; Accountability ne s'appliquait pas, car un lot réglé n'a rien à compenser. Fair Genesis et Solvency tournent aussi sur les marchés des pièces Landing Pad : offre fixe, contrats de pièce et de marché copiés des modèles publiés, chaque pièce hors du marché achetée auprès de lui, et le créateur sous 5 %.

**Des registres que chacun peut recalculer.** Un lot réglé devient un registre : les ordres, le prix, chaque exécution et les résultats des moteurs, avec un rejeu indépendant. Une fois le lot final, son registre est stocké avec le hash SHA-256 de son texte, et la liste des hashes est publiée dans le dépôt de code public toutes les six heures. Le navigateur d'un visiteur peut récupérer un registre, le hacher et comparer ; modifier une seule unité fait échouer la vérification.

**Où il fonctionne.**

- Ethereum Sepolia : marché par lots `0xC3fDE2dE316849cD1Acf5F07bbCC978f5589Cd8b`, hash des règles `0x40dd5e91…2c4477`.
- Solana devnet : programme par lots `FLRUDiWr8DfhZEz9cfpSdqzupFRpV8EquxRQZq6TKwxB`, marché `BKd5Fm52SezRKEPBeJVsRnDAXfx5VuNPW96uLhGRhaSt`, échangé depuis la page PoEF avec Phantom. Une copie JavaScript des règles de règlement donne les mêmes exécutions que le moteur de référence dans 400 cas de test sur 400.
- Autres marchés : chacun peut déployer sur Sepolia la version publiée du marché par lots (`poef-market-0.2.json` : code de création, ABI et constructeur) avec ses propres jetons et paramètres, puis l'enregistrer via `landingpad.fun/poef-api/v1/registrations`. Tout autre code est refusé. Ses lots sont alors lus, rejoués et enregistrés de la même façon. L'enregistrement n'est pas une caution.
- Pour les développeurs : un client en lecture seule, `poef.js`, et une description OpenAPI sur `landingpad.fun/poef-api/v1/openapi.json`.

**Limites.** PoEF couvre les ordres arrivés au contrat. Un ordre bloqué avant d'arriver ne laisse aucune trace. Anti-Extraction parle d'un lot, pas de stratégies sur plusieurs. Les contrats ne sont pas audités, et aucun registre n'est marqué VERIFIED ; cet état exige un audit et un réseau réel. Les règles de règlement sont publiques dans les contrats. L'étude de recherche, le laboratoire de simulation et le code du service sont propriétaires ; les copier ou les réutiliser sans autorisation écrite est interdit.

## 8. État d'avancement

| Partie | État |
|---|---|
| Contrats EVM | Construits et testés (95 tests de contrats) |
| Application web et page de déploiement | Construites et testées (26 tests dans le navigateur), en ligne |
| Déploiement de test | En ligne sur le réseau de test Sepolia, avec de l'argent de test sans valeur |
| Audit de sécurité indépendant | Non réalisé |
| Déploiement sur des réseaux réels | Non réalisé. Bientôt, après la revue de sécurité interne |
| Solana | Programme et page construits et testés ensemble. En ligne sur Solana devnet, un réseau de test avec de l'argent de test, et déployé de façon à ne jamais pouvoir être modifié. Pas sur le réseau réel |
| Vendre sur un réseau et recevoir sur un autre (pont) | Construit et testé avec des substituts des contrats de Circle. Pas encore exécuté sur le pont réel de Circle |
| Règles contre les attaques sandwich | Actives sur les réseaux de test : règle du même bloc sur Sepolia, attente de 10 slots sur Solana devnet |
| Marchés par lots PoEF | Actifs sur Sepolia et Solana devnet avec des jetons de test. Huit moteurs, registres stockés, hashes publiés. Non audités |
| Échange des pièces Landing Pad via PoEF | En développement |

Déploiement de test sur Sepolia :

- Fabrique de la plateforme : `0xB9d7b3021fe6B6ba389aFbdB01533b5c08B79AD6` (plan 2), `0xd0fb3Fc72Bb98FeE8C1c52c94DdF0DEF6bd52f19` (plan 3), `0x457E3C01DDD350600015CA1c8481631dFDffe4Ac` (la plus récente, avec la règle du même bloc)
- Solana devnet: `GA9iZ7pTKbZCb15WzjpmoBu45zGEPUxRWFJD3zAKSk5W` (plan 2), `DLADaheHNKzh8fnXX7893u8r6c3qAcByLqVEahbBJ4JZ` (plan 3), `9Ns5zaDEQDESF2r1ZkxGTxUkicviLHaQvToqnXQYzzww` (la plus récente : Token-2022 avec l'attente de 10 slots)
- Site : https://landingpad.fun/
- Code : https://github.com/w8nwzbf9h5-svg/jisr-launchpad

## 9. Avertissement

Ce document décrit un logiciel. Ce n'est ni une offre d'un jeton ni un conseil financier. Les jetons lancés sur Landing Pad sont créés par leurs créateurs, pas par la plateforme. Toute personne qui utilise la plateforme est responsable de ses propres décisions.

Ceci est une traduction. La version anglaise fait référence ; en cas de différence, le texte anglais s'applique.
