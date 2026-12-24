# Comité de Beaulieu — application du comité (CHB)

Application web collaborative du **Comité des Habitants Monteux le lac** (CHB, Comité des habitants de Beaulieu), organisation à but non lucratif, Monteux 84170.
« Œuvrer ensemble pour le bien-être de tous ».
Contact du comité : comitehabitantsbeaulieu@outlook.fr — Page Facebook : « Comité des Habitants Monteux le lac ».

Connexion **sans mot de passe**, par lien magique envoyé par email. Invitation uniquement : un administrateur crée l'adhérent et lui envoie son invitation.

## Ce que contient l'application

- **v2.4.7** : **dénomination configurable** dans le panneau « Modifier l’identité visuelle » (Premiers de cordée seulement) : le mot utilisé partout dans l’application, **« association » par défaut** (même pour le comité, à modifier pour la démonstration), remplaçable par club, comité, amicale… **Article et contractions automatiques** selon le mot : de l’association / du club / du comité / de l’amicale, le/la/l’, au/à la/à l’, des, aux, jamais « l’comité » ; genre automatique quand il est sûr, choix manuel le/la en secours, aperçu en direct (Infos…, Rejoindre…, Écrire…, Smiley…). Textes génériques branchés dessus : Infos, QR, newsletter, questions, sondages, aide, connexion/adhésion, messages serveur et PDF statistiques ; le nom propre Comité des habitants de Beaulieu reste l’identité propre. Migration additive, aucune donnée réinitialisée.
- **v2.4.6** : correctif mobile Android du panneau identité : sélecteurs de couleur en **grandes pastilles visibles** (60 px, pastille de la couleur actuelle à côté du libellé), bouton **« Modifier l’identité visuelle »** net en dégradé, barre d’onglets opaque sans superposition en transparence, panneau toujours fermé par défaut ; grille d’émojis contenue dans ses tuiles sur mobile, séquences composées réduites sans débordement ni chevauchement.
- **v2.4.5** : panneau **« Modifier l’identité visuelle »** avec **aperçu en direct des deux couleurs** (pastilles, en-tête, carte, onglet et bouton) ; les deux couleurs choisies deviennent réellement les **fonds de toute l’application** (fond de page, en-tête, onglets, bordures, boutons et accents, visiteur compris, mode sombre compris), variantes foncées calculées pour un **contraste d’au moins 4,5** avec le texte blanc, refermer sans enregistrer rétablit les couleurs actuelles. Sélecteur de smileys élargi à **2 098 émojis** façon WhatsApp, catégories **Visages & émotions, Personnes & gestes, Animaux & nature, Nourriture & boissons, Activités, Voyages & lieux, Objets, Symboles, Drapeaux** (drapeaux des pays cherchables en français), recherche par mot-clé français, variantes de teinte de peau non dupliquées pour garder la page légère.
- **v2.4.4** : dans **Infos**, les Premiers de cordée (et root) ne voient par défaut qu’un bouton **« Modifier l’identité visuelle »** ; le panneau logo/couleurs/smiley/newsletter publique ne s’ouvre qu’au clic et se referme, pour éviter les fausses manipulations. Compagnon, Adhérent et Visiteur ne voient ni bouton ni panneau.
- **v2.4.3** : carte « Logo et couleurs du comité » dans le premier onglet **Infos**, visible des seuls **Premiers de cordée** (et root), gardée côté serveur : deux couleurs, smiley des admins grand choix, newsletter publique, logo remplaçable ; supprimer le logo affiche par défaut le **logo Nouici bleu et blanc**, jamais de vide, logo du CHB remettables.
- **v2.4.2** : sélecteur de vues simulées réservé au root (Premier de cordée, Compagnon de cordée, Adhérent, Visiteur), restreint côté serveur, retour root évident ; les autres comptes ne le voient pas.
- **v2.4.1** : grades **★ Premier de cordée** (or), **★ Compagnon de cordée** (argent), **Admin** (smiley de l’association choisi dans la grande liste cherchable/groupée de 1 244 smileys, affiché après le nom), **Adhérent** sans badge et **Visiteur** public. Le grade est le seul titre choisi dans la fiche, Compagnon de cordée compris, et il est enregistré ; les anciens titres ne sont plus affichés. Filtre par grade, statistiques et PDF par grade.

- **v2.5.0** : **notifications de publication et de modération** — **tout le monde** (adhérent, Admin, Premier et Compagnons de cordée, **auteur exclu**) est informé de **chaque nouvelle info, newsletter ou événement**, selon ses préférences **push / mail / les deux / ni l'un ni l'autre** (Aide → « Mes notifications »), ouverture au bon onglet au toucher du push, e-mail via Brevo. **Brouillon ou publication programmée : aucune notification avant que le contenu devienne visible** ; le déclenchement se fait à l'heure de publication (vérification chaque minute et à chaque `/api/health`), avec marqueur `notifiedAt` anti-doublon, et les anciens contenus sont migrés comme déjà notifiés (aucun renvoi rétroactif). Les **sondages ne sont pas notifiés**. Côté modération : Premier, Compagnons de cordée et Admins sont prévenus (push/mail selon préférences générales **et** cases d'alerte de leur fiche) à chaque **question/signalement** (déjà en place, vérifié) et à chaque **nouvelle photo d'événement en attente de validation** — les envois en lot d'un même auteur sur un même événement sont regroupés en **une seule alerte après 20 secondes**, pas un mail par photo. La photo d'un adhérent ou d'un admin reste **non publiée avant modération**, le **premier administrateur qui valide la valide** (jamais écrasé ensuite), et `validatedBy` / `validatedAt` sont stockés : dans la galerie et en plein écran, **les seuls administrateurs** voient « ✓ validée par … le … ». La photo d'un Premier ou Compagnon de cordée, publiée directement, le trace comme validateur. **Défaut de création d'un membre : push oui, mail non** (cases modifiables à la création en demandant à la personne, dans sa fiche, et par elle-même dans l'Aide) ; **les membres existants ne sont pas modifiés rétroactivement**.
- **v2.4.0** : **préférences de notification par membre** — à la création d'un adhérent (et dans sa fiche, modification comprise, membres de famille inclus), le Premier ou un Compagnon de cordée règle les cases **« Recevoir les notifications par push »** et **« Recevoir les notifications par mail »** (cochées par défaut, migration douce des anciens membres en oui/oui). Surtout, **chacun règle les siennes lui-même** dans l'onglet **Aide**, encart **« 🔔 Mes notifications »** : push, mail, les deux ou ni l'un ni l'autre, enregistrement immédiat, on ne spamme pas qui n'en veut pas. Appliquées aux envois : les **notifications push manuelles ciblées**, les **rappels programmés** et le rappel automatique la veille respectent « recevoir par push » (le résultat d'envoi indique les personnes exclues par leurs préférences) ; les **e-mails de notification** (alertes Questions/signalements des administrateurs) respectent « recevoir par mail », **en plus** des cases d'alerte signalement existantes — les deux cases du canal doivent être cochées, décocher dans l'Aide arrête donc aussi les alertes signalements sur ce canal. Les **e-mails indispensables** (lien de connexion, invitation) partent toujours, c'est précisé dans l'interface. La liste des adhérents affiche les préférences de chacun.
- **v2.3.1** : **envoi de plusieurs photos d'événement d'un coup** — dans le Calendrier (liste et vue en grand), le sélecteur de fichiers permet de **sélectionner plusieurs photos**, de valider, et elles partent toutes en un seul envoi (3, 4, 5 ou plus, **20 maximum par envoi**, message clair si dépassement, rien n'est envoyé dans ce cas). Progression affichée pendant l'envoi (« Envoi photo 2/5… »), compression automatique de chaque photo comme avant, résumé à la fin, et **erreurs par photo** : si une photo échoue (format illisible, trop lourde…), les autres sont quand même envoyées et la photo en échec est nommée pour pouvoir la resélectionner. Validation par les administrateurs inchangée (photos des adhérents et admins en attente, Premier/Compagnon de cordée publié directement), galerie et encart compteur inchangés, newsletter toujours un seul PDF.
- **v2.3.0** : onglet **Newsletter** uniquement — on ne peut plus y publier de photo d'événement, seulement la newsletter en PDF ; les photos d'événements se mettent et se voient **dans les événements** du Calendrier. Sur chaque événement (liste et vue en grand), un encart **« 📸 Voir les photos de l'événement (nombre) »** remplace l'affichage de toutes les photos en dessous : au clic, **galerie en miniatures**, clic sur une miniature pour l'agrandir en plein écran et **faire défiler** (boutons précédente/suivante, flèches du clavier, balayage, compteur). Validation des photos par les administrateurs inchangée, photos en attente visibles par leur auteur et les administrateurs, envoi de photo par les adhérents toujours depuis l'événement. Aucun média existant n'est supprimé : les photos déjà rattachées à un événement restent affichées dans l'événement.
- **v2.2.1** : correction de l'envoi d'une question / d'un signalement avec photo (erreur « Cannot set properties of null (setting 'disabled') ») : le bouton « Envoyer au comité » est capturé via `currentTarget` au lieu d'une variable partagée réassignée ensuite au bouton Sondages, absent en vue adhérent. Même protection sur le bouton « Publier » newsletter/photos et sur le bouton notifications après attente.
- **v2.2.0** : événements du Calendrier **entièrement modifiables** par le Premier et les Compagnons de cordée (titre, **dégradé de fond choisi sur des pastilles de couleur** — plus d'icône de thème qui n'apparaissait pas —, icône choisie séparément dans la bibliothèque et affichée à côté du titre, dates de début/fin, lieu, description courte et **description longue détaillée** — règles, doublette, prix par personne, inscriptions… — 8 000 caractères maximum, migration douce des anciens événements) ; la liste affiche la **description courte**, et **au clic l'événement s'ouvre en grand** avec titre, dates, lieu, description courte puis description longue complète, boutons 👍/❓/👎 et photos (envoi et validation comme avant). Formulaires d'ajout et de modification avec les deux champs de description et le sélecteur visuel de dégradés (pastilles dégradées nommées par leur couleur, dans les deux formulaires). Les clés de couleur stockées sont inchangées : les anciens événements gardent exactement leur dégradé, et leur icône historique devient une icône explicite dès qu'on les modifie, pour que changer le dégradé ne la change pas. (v2.1.1 : retrait de l'explication des rôles dans l'Aide.)
- **v2.1.0** : onglet **Sondages** (anciennement Disponibilités) ; **publication programmée ou brouillon** pour infos, calendrier, newsletter/photos et sondages (invisible avant l'heure choisie, publication automatique, boutons « Publier maintenant » / « Programmer ») ; **animations avec date de début et date de fin optionnelle** (« du … au … »), boutons **👍 Intéressé / ❓ Peut-être / 👎 Pas intéressé** avec compteurs et listes pour les admins, **rappel push automatique la veille** aux intéressés, peut-être et sans réponse (pas aux « pas intéressé ») ; **photos par événement** envoyées par les adhérents et **validées par les admins** avant publication ; **annonce urgente épinglée** jaune/rouge à gros bords avec expiration automatique ; **plan schématique du quartier** dans les Infos (Maison du Lac, parking Spirou et ombrières, lac, résidences) avec liens d'itinéraire ; **mode sombre et gros caractères** (boutons 🌙 et A+ en haut, gardés sur l'appareil) ; bouton **👀 Vue adhérent** pour le Premier et les Compagnons de cordée ; icône **camembert qui coule** dans les statistiques. En réserve, non implémentés : bénévoles par événement, adhésion en ligne.

- **Navigation à pictos (v2.0.0)** : sous l'en-tête au logo CHB (sans « CHB » en texte) et la carte nom/statut de la personne connectée, onglets en petits pictogrammes repris de la maquette des rôles (📰 Infos, 🗓️ Calendrier, 💡 Propositions, 🖼️ Newsletter, 💬 Questions, 🙋 Sondages, 👥 Adhérents, 📊 Statistiques, ❓ Aide), barre collante en haut, onglet actif surligné en violet.
- **Infos** : fil d'informations publié par le Premier et les Compagnons de cordée.
- **Calendrier** : animations du quartier (tenu par le Premier et les Compagnons de cordée, tout est modifiable : titre, dégradé de fond (pastilles de couleur), icône, dates, lieu, descriptions courte et longue ; clic = vue détaillée en grand). Préchargé, modifiable : tournoi de pétanque et vide-grenier en début d'année, fête du quartier l'été, Noël des Restos du Cœur (bourse aux jouets) fin novembre/début décembre. Une animation par trimestre.
- **Propositions** : les adhérents proposent des événements, commentent et soutiennent.
- **Newsletter (v2.0.0, onglet newsletter seul depuis v2.3.0)** : le Premier et les Compagnons de cordée publient uniquement la newsletter en PDF (8 Mo maximum). Affichage en petites vignettes, toucher pour lire en plein écran, bouton ouvrir/télécharger, suppression par le Premier et les Compagnons de cordée. Les photos d'événements ne se publient plus ici : elles se mettent dans les événements du Calendrier (encart « Voir les photos de l'événement (nombre) », galerie en miniatures agrandissables et défilables, validation admin, réduction automatique sur le téléphone 1920 px maximum, vignette 480 px).
- **Questions / signalements (v2.0.0)** : les adhérents écrivent au comité, posent une question ou font remonter un problème du quartier (éclairage, dépôt sauvage, voirie, propreté, sécurité…) avec une **photo jointe facultative**, aussi dans les réponses. La photo n'est visible que par son auteur et les administrateurs, en vignette puis plein écran. **Chaque message ou photo prévient les administrateurs uniquement, par push et/ou mail Brevo, selon les cases « recevoir mail / recevoir push » de la fiche de chaque administrateur** (activées par défaut, auteur exclu). Tout le monde peut répondre au message, mais les autres adhérents ne voient pas la photo.
- **Sondages** : sondages oui/non par événement (type Framadate), **créés par le Premier et les Compagnons de cordée seulement** ; adhérents et admins répondent, avec la liste des personnes disponibles.
- **Rôles (v2.0.0)** — droits précis, vérifiés côté serveur :
  - **Adhérent** : voit **Infos, Calendrier, Propositions, Newsletter, Questions / signalements, Sondages, Aide** ; peut faire des propositions, poser des questions/signaler avec photo, **répondre** aux sondages (créés par le Premier et les Compagnons de cordée, jamais par les adhérents), commenter/soutenir, supprimer ses propres contenus. Ne voit ni **Adhérents** ni **Statistiques**.
  - **Admin** : voit **Infos, Calendrier, Propositions, Newsletter, Questions / signalements, Sondages, Adhérents, Statistiques, Aide**. Il ne poste ni infos ni calendrier (ni newsletter) ; sur Propositions, Questions et Sondages il agit **comme un adhérent**. Il **reçoit les remontées** — push et/ou mail Brevo à chaque message/photo selon les cases de sa fiche — voit les photos de signalement de tous, et consulte Adhérents (coordonnées comprises) et Statistiques **sans rien modifier** : ni fiches/rôles/commissions/cases d'alerte, ni invitations, ni push/rappels, ni modération ou suppression des contenus d'autrui.
  - **★ Premier de cordée / ★ Compagnon de cordée** : **tous les droits** — fiches et grades, familles, invitations, push et rappels, publications (infos, calendrier, newsletter, sondages), modération et suppressions, état de l'email.
  - Migration : au premier démarrage de la v2.0.0, les administrateurs existants deviennent **Compagnons de cordée** (droits inchangés), Xavier et Marielle **Premier de cordée**. Le grade se choisit dans la fiche : Premier de cordée, Compagnon de cordée, Admin ou Adhérent.
- **Adhérents** (Premier et Compagnons de cordée ; Admins selon leurs droits cochés) : créer un adhérent (nom, prénom, résidence, téléphone, email, adhésion personne 15 € / famille 20 €), bouton « Envoyer l'invitation » (renvoyable si la personne a perdu le lien), **modifier la fiche** (prénom, nom, résidence, téléphone, type d'adhésion, grade, actif/inactif), changer le grade (★ Premier de cordée / ★ Compagnon de cordée / Admin / Adhérent) dans la fiche, désactiver/réactiver, supprimer.
- **Commissions (v2.0.0)** : plusieurs commissions par personne (environnement, festivités…), dans la fiche comme la résidence : liste auto-construite des commissions déjà citées reproposées en cases à cocher, ajout de nouvelles commissions séparées par des virgules, variantes de casse/accents fusionnées. Filtre par commission dans la liste des adhérents, statistiques par commission, et notifications push ciblables par commission.
- **Résidences** : liste déroulante auto-construite des résidences déjà citées (ex. Les Jardins d'Atala, Patio du Lac) plus « Ajouter une nouvelle résidence… » ; la nouvelle est reproposée ensuite. Les variantes de casse/accents/espaces sont fusionnées (« atala » rejoint « Atala ») pour des statistiques propres.
- **Adhésion famille** : le référent paie 20 € pour tout le foyer. Depuis sa fiche, « Ajouter un membre à la famille » (email, résidence pré-remplie) : même invitation, même application, **aucun paiement supplémentaire**, la cotisation reste visiblement portée par le référent. Détachement possible (devient personne seule 15 €), transfert du rôle de référent, et suppression du référent = suppression de toute la famille, uniquement après confirmation listant les membres concernés.
- **Notifications push ciblées (v1.3.0)** : bouton « 🔔 Activer les notifications » pour chaque membre (iPhone : installer d'abord l'application sur l'écran d'accueil). Les administrateurs envoient une notification immédiate ou programment des rappels, **à tout le monde, à une résidence, aux administrateurs ou aux adhérents**, en choisissant l'onglet qui s'ouvrira au toucher de la notification. Les notifications envoyées se suppriment de la liste (une par une ou toutes). À l'ouverture, l'application vérifie que le serveur connaît toujours l'appareil et se réabonne silencieusement si besoin. Clés VAPID générées automatiquement au premier démarrage et stockées en base, rien à configurer.
- **Fiches enrichies (v1.3.0)** : sexe, date de naissance, propriétaire/locataire, tous facultatifs. Un membre rattaché à une famille peut être **sans email ni téléphone** (enfant notamment) : il figure dans les listes et les statistiques, sans compte de connexion ; un email peut lui être ajouté plus tard depuis sa fiche.
- **Dégradés de fond d'événements (v1.3.0, choix visuel v2.2.0)** : bandeau coloré sur chaque carte du calendrier. Dans les formulaires d'ajout et de modification, le dégradé se choisit sur des **pastilles dégradées cliquables nommées par leur couleur** (doré et vert, violet/rose/orange, bleus, verts, orange et jaune…), sans icône. Les anciennes clés de couleur stockées sont conservées telles quelles : les anciens événements gardent leur couleur.
- **Bibliothèque d'icônes du calendrier (v1.4.0)** : plus de 1 200 icônes au choix pour chaque événement, comme les émojis de WhatsApp. Ce sont des émojis, donc du texte dessiné par le téléphone : aucune image à télécharger, le poids ajouté est d'environ 30 Ko compressés. Sélecteur avec **champ de recherche par mot-clé en français** (taper « pétanque » ne montre que les icônes qui s'y prêtent, « fête » que la fête, accents ignorés) et **menu déroulant par catégorie** (fête, sport et jeux, musique, nature, nourriture, enfants, maison, réunion, transport, visages, symboles…). L'icône est indépendante du dégradé de fond : elle s'affiche à côté du titre de l'événement, et le bouton « Icône par défaut 📌 » revient au défaut. Les anciens événements sans icône propre gardent leur icône historique à l'affichage ; dès qu'on les modifie, elle est enregistrée comme icône explicite pour ne pas changer quand on change le dégradé.
- **Statistiques illustrées (v1.3.0, administrateurs)** : personnes actives, foyers, cotisations attendues **par foyer** (20 € par famille quel que soit le nombre de membres, 15 € par personne seule), et graphiques au choix parmi **3 présentations** : pictogrammes dimensionnés selon le pourcentage (homme bleu, femme rose, maisons, chiffre dedans), camemberts, ou barres. Femmes/hommes, propriétaires/locataires, résidences, foyers, et **pyramide des âges** dès que des dates de naissance sont renseignées.
- **Aide** : comment ajouter l'icône à l'écran d'accueil (Android, iPhone, PC, Mac).
- **PWA** : installable comme une vraie application, nom « Comité de Beaulieu », icône = logo du comité, plein écran. À la première connexion, une bulle explique comment l'ajouter à l'écran d'accueil selon l'appareil.

Adhésion : **15 € par personne, 20 € par famille** (couvre l'assurance, les statuts et les frais de base).

## Sécurité

- Aucun mot de passe, donc rien à voler ni à réutiliser ailleurs.
- Les jetons des liens (invitation valable 7 jours, connexion valable 15 minutes, usage unique) et des sessions (6 mois) sont stockés uniquement sous forme d'empreinte hachée SHA-256.
- Grades ★ Premier de cordée / ★ Compagnon de cordée / Admin / Adhérent vérifiés côté serveur. Le Premier et les Compagnons de cordée peuvent désactiver (coupe les sessions) ou supprimer un compte.
- Données minimales : nom, prénom, résidence, téléphone, email, type d'adhésion ; sexe, date de naissance et propriétaire/locataire sont facultatifs et ne servent qu'aux statistiques des administrateurs.
- HTTPS automatique sur Render.

## Choix d'hébergement et base de données (vérifié en décembre 2026)

L'application tourne sur **Render gratuit** (comme le jeu Imposteur), mais **pas** avec la base gratuite de Render :

- **Render Postgres gratuit expire 30 jours après sa création**, puis est supprimé après 14 jours de grâce. Inutilisable pour des comptes permanents.
- **Le disque de Render gratuit est éphémère** : un fichier SQLite/JSON local est perdu à chaque redéploiement ou redémarrage, et l'instance gratuite ne peut pas attacher de disque persistant.
- Supabase gratuit met le projet en pause après 1 semaine d'inactivité (réactivation manuelle). Turso gratuit archive les bases inactives.
- **Choix retenu : Neon Postgres gratuit** — offre permanente sans carte bancaire, sans date d'expiration, 1 Go de stockage par projet (très largement assez pour un comité), le calcul se met en veille après 5 minutes et se réveille automatiquement à la première requête (quelques centaines de millisecondes). Limites : 100 CU-heures de calcul et 5 Go de transfert par mois, sans conséquence à cette échelle ; restauration limitée à 6 heures d'historique.

Sans `DATABASE_URL`, l'application utilise un fichier JSON local : uniquement pour tester sur son ordinateur, **jamais en production sur Render** (données perdues).

## Envoi automatique des emails (liens magiques) — Brevo

Render gratuit bloque les ports SMTP : l'envoi passe par l'API HTTPS de Brevo (français/européen, gratuit 300 emails/jour, sans carte). **La clé API ne va jamais dans le code, GitHub ou un chat : uniquement dans les variables d'environnement Render.**

### Étapes exactes (Xavier, une seule fois, ~10 minutes)
1. Créez un compte gratuit sur **brevo.com** (avec l'adresse du comité ou la vôtre).
2. Dans Brevo : **Paramètres → Expéditeurs et IP → Expéditeurs → Ajouter un expéditeur** : validez l'adresse qui enverra les emails (cliquez le lien reçu dans cette boîte). Idéalement `comitehabitantsbeaulieu@outlook.fr` si vous avez accès à cette boîte, sinon une adresse que vous contrôlez. Cette adresse sera `EMAIL_FROM`.
3. Dans Brevo : **Paramètres → Clés API → Générer une nouvelle clé API** (nom par exemple « CHB Render »). Copiez la clé : elle ne s'affiche qu'une fois.
4. Sur **Render → service CHB → Environment → Add Environment Variable**, ajoutez :
   - `BREVO_API_KEY` = la clé copiée à l'étape 3 ;
   - `EMAIL_FROM` = l'adresse validée à l'étape 2 ;
   - optionnel : `EMAIL_FROM_NAME` = nom affiché (défaut : « Comité des Habitants de Beaulieu (CHB) »).
5. **Save Changes** : Render redéploie tout seul. Vérifiez dans l'application, onglet **Adhérents → ✉️ Email automatique** : « ✅ Configuré via Brevo ». Testez en vous envoyant une invitation.
6. Alternative si Brevo ne convient pas : **Resend** (`RESEND_API_KEY` + `EMAIL_FROM`, domaine vérifié en pratique).

**Mode de secours, toujours actif** : si l'email n'est pas configuré ou échoue (l'erreur Brevo est affichée), le bouton « Envoyer l'invitation » affiche le lien à l'administrateur, qui peut le copier et l'envoyer lui-même par SMS, WhatsApp ou email. Pour un lien de connexion demandé par un adhérent sans email configuré, le lien est écrit dans les journaux (Logs) du service Render, visibles uniquement par vous.

## Réveil anti-endormissement (rappels ponctuels)

Render gratuit endort le service après ~15 minutes sans visite : un rappel programmé partirait alors en retard, au prochain réveil. Depuis la v1.2.0, si `APP_URL` est renseignée, le serveur s'appelle lui-même toutes les 10 minutes sur `/api/health` (qui envoie aussi les rappels dus). `KEEP_ALIVE=0` désactive ce réveil.

Limites honnêtes du gratuit : ce réveil consomme les heures d'instance gratuites (~750 h/mois **partagées** entre les services gratuits du compte ; un service éveillé en permanence en consomme ~730, donc à éviter si d'autres services gratuits tournent sur le même compte), et Render peut redémarrer le service à tout moment. Alternatives gratuites : un service de ping externe (cron-job.org, UptimeRobot) appelant `https://chb-vmgu.onrender.com/api/health` toutes les 10 minutes. La seule garantie de ponctualité reste l'instance Render payante toujours éveillée (**7 $/mois**), à décider par le comité si l'application est adoptée.

## Déploiement pas à pas (Xavier)

### 1. Créer la base Neon (5 minutes, une seule fois)
1. Allez sur neon.tech, créez un compte gratuit (avec GitHub ou Google, pas de carte demandée).
2. Créez un projet, par exemple « comite-beaulieu », région Europe si proposée.
3. Copiez la **connection string** affichée (elle commence par `postgresql://…`). C'est un secret : ne la mettez jamais dans GitHub, seulement dans Render à l'étape 3.

### 2. Mettre les fichiers sur GitHub
1. Créez un nouveau dépôt, par exemple `comite-beaulieu` (public ou privé, au choix ; privé est très bien).
2. Déposez les fichiers plats à la racine du dépôt : `server.js`, `index.html`, `manifest.json`, `sw.js`, `icon-192.png`, `icon-512.png`, `package.json`, `README.md` (et éventuellement le dossier `test`). Pour la mise à jour **V2.0.0** depuis la v1.4.0 : remplacez `server.js`, `index.html`, `sw.js`, `package.json` et `README.md` ; `manifest.json` et les icônes ne changent pas. Les données Neon et les comptes sont conservés, la migration est automatique (nouveaux champs vides par défaut).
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
| `BREVO_API_KEY` + `EMAIL_FROM` | Non | Envoi automatique d'email via Brevo (recommandé, voir étapes ci-dessus). |
| `EMAIL_FROM_NAME` | Non | Nom d'expéditeur affiché (défaut : Comité des Habitants de Beaulieu (CHB)). |
| `RESEND_API_KEY` + `EMAIL_FROM` | Non | Envoi d'email via Resend (alternative). |
| `KEEP_ALIVE` | Non | `0` désactive le réveil anti-endormissement (actif par défaut si `APP_URL` est renseignée). |
| `CONTACT_EMAIL` | Non | Adresse de contact affichée (défaut : comitehabitantsbeaulieu@outlook.fr). |
| `FACEBOOK_URL` | Non | URL exacte de la page Facebook (défaut : lien de recherche). |
| `PORT` | Non | Fourni par Render. |

Aucun secret n'est dans le code : tout passe par ces variables.

## Limites connues de cette première version

- Render gratuit s'endort après 15 minutes sans visite : le réveil intégré (voir ci-dessus) limite le problème pour les rappels, sans garantie absolue ; sans réveil, le premier accès peut prendre environ une minute.
- Les notifications push exigent l'accord de chaque membre et, sur iPhone, l'installation sur l'écran d'accueil ; un rappel programmé peut encore partir en retard si le service gratuit est endormi ou redémarré.
- Pas d'email automatique quand une info/proposition est publiée : les administrateurs envoient une notification push s'ils le souhaitent.
- Photos et newsletter limitées volontairement (voir ci-dessous), pas de paiement d'adhésion en ligne (le suivi des cotisations est statistique, pas comptable).
- Les données sont stockées dans un document JSON unique en Postgres : parfait pour quelques dizaines/centaines d'adhérents, à faire évoluer si le comité devient très gros.
- **Stockage fichiers (v2.0.0)** : ni disque Render (éphémère), ni JSON d'état. Table Neon séparée `app_media` (BYTEA), créée automatiquement. Limites : PDF 8 Mo, image 5 Mo après compression, vignette 300 Ko, **200 Mo au total, 500 fichiers, 30 photos de signalement par membre**. Exemple fourni : newsletter de 468 519 octets, soit environ 0,45 Mo ; 200 Mo représentent donc plus de 400 newsletters de cette taille, ou environ 400 photos compressées de 0,5 Mo. La limite protège surtout le transfert Neon gratuit (5 Go/mois) : chaque plein écran consomme du transfert, les vignettes évitent de charger les originaux dans les listes. Formats acceptés : PDF, JPEG, PNG, WebP, GIF, vérifiés par signature du fichier ; HEIC iPhone à convertir en JPEG si le navigateur ne sait pas le lire.
- L'icône PWA est extraite de la capture d'écran Facebook du 13/12/2026 (recadrage propre, 512×512) : si vous avez le logo original en haute qualité, remplacez `icon-192.png` et `icon-512.png` par le vôtre.
- Sauvegardes : Neon gratuit ne garde que 6 heures d'historique de restauration. Pensez à exporter la base de temps en temps depuis la console Neon si le comité grandit.

## Développement local et tests

```bash
npm install
npm start          # http://localhost:3000 (base fichier local data.json + data-media.json)
npm test           # 174 vérifications automatisées, aucun email envoyé (Brevo simulé)
```
