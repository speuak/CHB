# Comité de Beaulieu — application du comité (CHB)

Application web collaborative du **Comité des Habitants Monteux le lac** (CHB, Comité des habitants de Beaulieu), organisation à but non lucratif, Monteux 84170.
« Œuvrer ensemble pour le bien-être de tous ».
Contact du comité : comitehabitantsbeaulieu@outlook.fr — Page Facebook : « Comité des Habitants Monteux le lac ».

Connexion **sans mot de passe**, par lien magique envoyé par email. Invitation uniquement : un administrateur crée l'adhérent et lui envoie son invitation.

## Ce que contient l'application

- **Infos** : fil d'informations publié par les administrateurs.
- **Calendrier** : animations du quartier (tenu par les administrateurs). Préchargé, modifiable : tournoi de pétanque et vide-grenier en début d'année, fête du quartier l'été, Noël des Restos du Cœur (bourse aux jouets) fin novembre/début décembre. Une animation par trimestre.
- **Propositions** : les adhérents proposent des événements, commentent et soutiennent.
- **Questions** : les adhérents posent des questions, tout le monde peut répondre.
- **Disponibilités** : sondages oui/non par événement (type Framadate), avec la liste des personnes disponibles.
- **Adhérents** (administrateurs) : créer un adhérent (nom, prénom, résidence, téléphone, email, adhésion personne 15 € / famille 20 €), bouton « Envoyer l'invitation » (renvoyable si la personne a perdu le lien), promouvoir/rétrograder administrateur, désactiver/réactiver, supprimer.
- **Statistiques** (administrateurs) : nombre d'adhérents, familles, personnes individuelles, cotisations attendues, répartition par résidence.
- **Aide** : comment ajouter l'icône à l'écran d'accueil (Android, iPhone, PC, Mac).
- **PWA** : installable comme une vraie application, nom « Comité de Beaulieu », icône = logo du comité, plein écran. À la première connexion, une bulle explique comment l'ajouter à l'écran d'accueil selon l'appareil.

Adhésion : **15 € par personne, 20 € par famille** (couvre l'assurance, les statuts et les frais de base).

## Sécurité

- Aucun mot de passe, donc rien à voler ni à réutiliser ailleurs.
- Les jetons des liens (invitation valable 7 jours, connexion valable 15 minutes, usage unique) et des sessions (6 mois) sont stockés uniquement sous forme d'empreinte hachée SHA-256.
- Rôles administrateur / adhérent vérifiés côté serveur. Un administrateur peut désactiver (coupe les sessions) ou supprimer un compte.
- Données minimales : nom, prénom, résidence, téléphone, email, type d'adhésion.
- HTTPS automatique sur Render.

## Choix d'hébergement et base de données (vérifié en décembre 2026)

L'application tourne sur **Render gratuit** (comme le jeu Imposteur), mais **pas** avec la base gratuite de Render :

- **Render Postgres gratuit expire 30 jours après sa création**, puis est supprimé après 14 jours de grâce. Inutilisable pour des comptes permanents.
- **Le disque de Render gratuit est éphémère** : un fichier SQLite/JSON local est perdu à chaque redéploiement ou redémarrage, et l'instance gratuite ne peut pas attacher de disque persistant.
- Supabase gratuit met le projet en pause après 1 semaine d'inactivité (réactivation manuelle). Turso gratuit archive les bases inactives.
- **Choix retenu : Neon Postgres gratuit** — offre permanente sans carte bancaire, sans date d'expiration, 1 Go de stockage par projet (très largement assez pour un comité), le calcul se met en veille après 5 minutes et se réveille automatiquement à la première requête (quelques centaines de millisecondes). Limites : 100 CU-heures de calcul et 5 Go de transfert par mois, sans conséquence à cette échelle ; restauration limitée à 6 heures d'historique.

Sans `DATABASE_URL`, l'application utilise un fichier JSON local : uniquement pour tester sur son ordinateur, **jamais en production sur Render** (données perdues).

## Envoi des emails (liens magiques)

Render gratuit bloque les ports SMTP : l'envoi passe donc par l'API HTTPS d'un service d'email.

- **Recommandé : Brevo** (français/européen, gratuit 300 emails/jour, sans carte). Créez un compte sur brevo.com, validez l'adresse expéditrice, créez une clé API, puis réglez sur Render `BREVO_API_KEY` et `EMAIL_FROM`.
  - Attention : `EMAIL_FROM` doit être une adresse validée chez Brevo. Vous pouvez valider `comitehabitantsbeaulieu@outlook.fr` comme expéditeur si vous avez accès à cette boîte pour cliquer le lien de validation. Sinon, utilisez une adresse que vous contrôlez.
- Alternative : **Resend** (gratuit 3 000 emails/mois, 100/jour, domaine vérifié en pratique). Réglez `RESEND_API_KEY` et `EMAIL_FROM`.
- **Mode de secours, toujours actif** : si l'email n'est pas configuré ou échoue, le bouton « Envoyer l'invitation » affiche le lien à l'administrateur, qui peut le copier et l'envoyer lui-même par SMS, WhatsApp ou email. Pour un lien de connexion demandé par un adhérent sans email configuré, le lien est écrit dans les journaux (Logs) du service Render, visibles uniquement par vous.

## Déploiement pas à pas (Xavier)

### 1. Créer la base Neon (5 minutes, une seule fois)
1. Allez sur neon.tech, créez un compte gratuit (avec GitHub ou Google, pas de carte demandée).
2. Créez un projet, par exemple « comite-beaulieu », région Europe si proposée.
3. Copiez la **connection string** affichée (elle commence par `postgresql://…`). C'est un secret : ne la mettez jamais dans GitHub, seulement dans Render à l'étape 3.

### 2. Mettre les fichiers sur GitHub
1. Créez un nouveau dépôt, par exemple `comite-beaulieu` (public ou privé, au choix ; privé est très bien).
2. Déposez les fichiers plats à la racine du dépôt : `server.js`, `index.html`, `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png`, `package.json`, `README.md` (et éventuellement le dossier `test`).
3. Commit.

### 3. Créer le service Render
1. Render → New → Web Service → connectez le dépôt `comite-beaulieu`.
2. Runtime : Node. Build Command : `npm install`. Start Command : `npm start`. Instance : **Free (0 $/mois)** — attention, l'option payante est parfois présélectionnée.
3. Dans Environment, ajoutez les variables :
   - `DATABASE_URL` = la connection string Neon copiée à l'étape 1.
   - `ADMIN_EMAIL` = `xavier.guilloz@gmail.com` (premier administrateur, créé automatiquement au premier démarrage).
   - `ADMIN_NAME` = `Xavier Guilloz`.
   - `APP_URL` = l'adresse Render du service, par exemple `https://comite-beaulieu.onrender.com` (à régler après le premier déploiement si vous ne la connaissez pas encore, puis redéployer).
   - Optionnel email : `BREVO_API_KEY` + `EMAIL_FROM` (voir ci-dessus).
   - Optionnel : `CONTACT_EMAIL` (par défaut comitehabitantsbeaulieu@outlook.fr) et `FACEBOOK_URL` (par défaut un lien de recherche Facebook sur « Comité des Habitants Monteux le lac », faute d'URL exacte connue : remplacez-la par l'adresse exacte de la page dès que vous l'avez).
4. Déployez. Le premier démarrage crée les tables, les exemples d'animations et votre compte administrateur.

### 4. Première connexion
1. Ouvrez l'adresse Render de l'application, entrez `xavier.guilloz@gmail.com`, demandez le lien.
2. Si l'email est configuré, vous le recevez. Sinon, ouvrez Render → votre service → Logs : le lien de connexion y est écrit (ligne `[LIEN DE CONNEXION …]`). Cliquez-le.
3. Ajoutez l'icône à votre écran d'accueil (la bulle d'aide s'affiche).
4. Onglet **Adhérents** : créez les premiers adhérents, puis « Envoyer l'invitation » pour chacun. Testez d'abord avec une ou deux personnes du comité avant d'inviter tout le monde.

### Mises à jour
Comme pour le jeu : déposez les fichiers modifiés sur GitHub, Render redéploie tout seul. Les données restent dans Neon, rien n'est perdu.

## Variables d'environnement

| Variable | Obligatoire | Rôle |
|---|---|---|
| `DATABASE_URL` | Oui en production | Connection string Neon Postgres. Sans elle : fichier local éphémère. |
| `ADMIN_EMAIL` | Recommandée | Email du premier administrateur (défaut : xavier.guilloz@gmail.com). |
| `ADMIN_NAME` | Non | Nom du premier administrateur. |
| `APP_URL` | Recommandée | Adresse publique de l'application, pour des liens corrects dans les emails. |
| `BREVO_API_KEY` + `EMAIL_FROM` | Non | Envoi d'email via Brevo (recommandé). |
| `RESEND_API_KEY` + `EMAIL_FROM` | Non | Envoi d'email via Resend (alternative). |
| `CONTACT_EMAIL` | Non | Adresse de contact affichée (défaut : comitehabitantsbeaulieu@outlook.fr). |
| `FACEBOOK_URL` | Non | URL exacte de la page Facebook (défaut : lien de recherche). |
| `PORT` | Non | Fourni par Render. |

Aucun secret n'est dans le code : tout passe par ces variables.

## Limites connues de cette première version

- Render gratuit s'endort après 15 minutes sans visite : le premier accès peut prendre environ une minute. Normal, prévenez les adhérents.
- Pas de notifications push ni d'email automatique quand une info/proposition est publiée : les adhérents voient les nouveautés en ouvrant l'application. Évolution possible plus tard.
- Pas de photos/pièces jointes, pas de paiement d'adhésion en ligne (le suivi des cotisations est statistique, pas comptable).
- Les données sont stockées dans un document JSON unique en Postgres : parfait pour quelques dizaines/centaines d'adhérents, à faire évoluer si le comité devient très gros.
- L'icône PWA est extraite de la capture d'écran Facebook du 13/12/2026 (recadrage propre, 512×512) : si vous avez le logo original en haute qualité, remplacez `icon-192.png` et `icon-512.png` par le vôtre.
- Sauvegardes : Neon gratuit ne garde que 6 heures d'historique de restauration. Pensez à exporter la base de temps en temps depuis la console Neon si le comité grandit.

## Développement local et tests

```bash
npm install
npm start          # http://localhost:3000 (base fichier local data.json)
npm test           # 43 vérifications automatisées, aucun email envoyé
```
