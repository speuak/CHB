'use strict';
/* Tests locaux : serveur réel, base fichier temporaire, aucun email envoyé. */
const fs = require('fs'); const os = require('os'); const path = require('path');
process.env.DATA_FILE = path.join(os.tmpdir(), 'chb-test-' + Date.now() + '.json');
process.env.ADMIN_EMAIL = 'admin@test.fr'; process.env.ADMIN_NAME = 'Admin Test';
delete process.env.DATABASE_URL; delete process.env.BREVO_API_KEY; delete process.env.RESEND_API_KEY; delete process.env.EMAIL_FROM;
const { app, initDb, getState, membresCibles, migrerRoles, migrerCordee, formesDenomination, cleanDenomination, SMILEY_ADMIN_DEFAUT } = require('../server.js');
let ok = 0, ko = 0;
function check(name, cond) { if (cond) { ok++; console.log('  ✓ ' + name); } else { ko++; console.log('  ✗ ÉCHEC : ' + name); } }
(async () => {
  await initDb();
  const srv = app.listen(0); const base = 'http://127.0.0.1:' + srv.address().port;
  async function call(method, url, body, cookie, entetes) {
    const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...(cookie ? { cookie } : {}), ...(entetes || {}) }, body: body ? JSON.stringify(body) : undefined });
    let j = {}; try { j = await r.json(); } catch {}
    return { status: r.status, j, setCookie: r.headers.get('set-cookie') || '' };
  }
  const tokenOf = (link) => new URL(link).searchParams.get('token');

  let r = await call('GET', '/api/health'); check('santé du serveur', r.status === 200 && r.j.ok);
  r = await call('GET', '/api/config'); check('config comité (CHB, email, Facebook)', r.j.sigle === 'CHB' && r.j.contactEmail === 'comitehabitantsbeaulieu@outlook.fr' && /facebook/.test(r.j.facebookUrl));
  r = await call('GET', '/api/content'); check('contenu refusé sans connexion (401)', r.status === 401);
  check('premier super admin créé via ADMIN_EMAIL', getState().members.length === 1 && getState().members[0].grade === 'premier');
  check('exemples préchargés (pétanque, vide-grenier, Restos)', getState().events.length === 4 && getState().news.length === 1);

  // Connexion admin : lien dans les logs si email non configuré -> on passe par l'invitation interne simulée
  // (request-link ne révèle jamais le lien ; on récupère le jeton haché impossible, donc on teste redeem via invite admin après bootstrap)
  // Bootstrap de test : créer un jeton directement comme le ferait deliverLink
  const crypto = require('crypto');
  const raw = crypto.randomBytes(32).toString('base64url');
  getState().tokens.push({ id: 't1', memberId: getState().members[0].id, kind: 'login', tokenHash: crypto.createHash('sha256').update(raw).digest('hex'), expiresAt: Date.now() + 900000, usedAt: null });
  r = await call('POST', '/api/auth/redeem', { token: raw });
  check('connexion par lien magique super admin', r.status === 200 && r.j.member.grade === 'premier' && r.j.member.role===undefined);
  const adminCookie = r.setCookie.split(';')[0];
  check('cookie de session HttpOnly longue durée', /HttpOnly/.test(r.setCookie) && /Max-Age=15552000/.test(r.setCookie));
  r = await call('POST', '/api/auth/redeem', { token: raw }); check('lien à usage unique (2e usage refusé)', r.status === 400);
  check('aucun mot de passe stocké', !JSON.stringify(getState()).match(/password|motDePasse/i));
  check('jetons stockés hachés uniquement', getState().tokens.every(t => /^[0-9a-f]{64}$/.test(t.tokenHash)));

  // Admin crée un adhérent famille + invitation
  r = await call('POST', '/api/admin/members', { firstName: 'Marie', lastName: 'Dupont', residence: 'Beaulieu centre', phone: '0600000000', email: 'marie@test.fr', membership: 'famille' }, adminCookie);
  check('création adhérent par admin', r.status === 200 && r.j.member.membership === 'famille');
  const marieId = r.j.member.id;
  r = await call('POST', '/api/admin/members', { firstName: 'X', lastName: 'Y', email: 'marie@test.fr', phone: '0600000000' }, adminCookie);
  check('email et téléphone en double : avertissement non bloquant',
    r.status === 200 && r.j.avertissements.length === 2);
  await call('DELETE', '/api/admin/members/' + r.j.member.id, null, adminCookie);
  r = await call('POST', '/api/admin/members/' + marieId + '/invite', {}, adminCookie);
  check('invitation générée, lien rendu à l’admin (secours sans email)', r.status === 200 && !!r.j.link && r.j.emailSent === false);
  const inviteToken = tokenOf(r.j.link);
  r = await call('POST', '/api/auth/redeem', { token: inviteToken });
  check('adhérente connectée via invitation', r.status === 200 && r.j.member.grade === 'adherent' && r.j.member.role===undefined);
  const marieCookie = r.setCookie.split(';')[0];

  // Rôles
  r = await call('GET', '/api/admin/members', null, marieCookie); check('adhérente bloquée sur liste admin (403)', r.status === 403);
  r = await call('GET', '/api/admin/stats', null, marieCookie); check('adhérente bloquée sur statistiques (403)', r.status === 403);
  r = await call('POST', '/api/events', { title: 'Interdit' }, marieCookie); check('adhérente ne publie pas au calendrier (403)', r.status === 403);
  r = await call('POST', '/api/news', { title: 'Interdit' }, marieCookie); check('adhérente ne publie pas d’info (403)', r.status === 403);
  r = await call('POST', '/api/events', { title: 'Tournoi de pétanque', date: '2027-03-20', place: 'Beaulieu' }, adminCookie);
  check('admin publie au calendrier', r.status === 200);

  // Proposition + soutien + commentaire
  r = await call('POST', '/api/proposals', { title: 'Bourse aux plantes', body: 'Au printemps' }, marieCookie);
  check('proposition créée', r.status === 200); const propId = r.j.proposal.id;
  r = await call('POST', '/api/proposals/' + propId + '/support', {}, adminCookie); check('soutien enregistré', r.j.supports === 1 && r.j.supported === true);
  r = await call('POST', '/api/proposals/' + propId + '/comments', { body: 'Bonne idée !' }, adminCookie); check('commentaire ajouté', r.status === 200);

  // Question + réponse
  r = await call('POST', '/api/questions', { title: 'Où déposer les jouets ?' }, marieCookie); check('question créée', r.status === 200);
  const qId = r.j.question.id;
  r = await call('POST', '/api/questions/' + qId + '/comments', { body: 'À la salle du comité.' }, adminCookie); check('réponse à la question', r.status === 200);

  // Sondage oui/non
  r = await call('POST', '/api/polls', { title: 'Disponible pour la buvette du vide-grenier ?' }, adminCookie);
  check('sondage créé', r.status === 200); const pollId = r.j.poll.id;
  r = await call('POST', '/api/polls/' + pollId + '/vote', { choice: 'oui' }, marieCookie); check('vote oui compté', r.j.oui === 1);
  r = await call('POST', '/api/polls/' + pollId + '/vote', { choice: 'non' }, marieCookie); check('changement de vote (oui->non)', r.j.oui === 0 && r.j.non === 1);
  r = await call('POST', '/api/polls/' + pollId + '/vote', { choice: 'peut-être' }, marieCookie); check('vote invalide refusé', r.status === 400);

  // Statistiques : admin personne 15 + Marie famille 20 = 35
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('statistiques (2 actifs, 1 famille, 1 personne, 35 €)', r.j.actifs === 2 && r.j.familles === 1 && r.j.personnes === 1 && r.j.cotisationsAttendues === 35);
  check('répartition par résidence', r.j.parResidence['Beaulieu centre'] === 1);

  // Renvoi d'invitation + désactivation + suppression
  r = await call('POST', '/api/admin/members/' + marieId + '/invite', {}, adminCookie);
  check('renvoi d’invitation possible', r.status === 200 && !!r.j.link);
  r = await call('PUT', '/api/admin/members/' + marieId, { grade: 'admin' }, adminCookie); check('promotion Admin', r.j.member.grade === 'admin');
  r = await call('PUT', '/api/admin/members/' + marieId, { role: 'adherent', active: false }, adminCookie); check('rétrogradation + désactivation', r.j.member.grade === 'adherent' && r.j.member.role===undefined && r.j.member.active === false);
  r = await call('GET', '/api/content', null, marieCookie); check('session coupée après désactivation (401)', r.status === 401);
  r = await call('DELETE', '/api/admin/members/' + getState().members[0].id, null, adminCookie); check('admin ne peut pas se supprimer', r.status === 400);
  r = await call('DELETE', '/api/admin/members/' + marieId, null, adminCookie); check('suppression adhérent', r.status === 200);

  // request-link : réponse neutre
  r = await call('POST', '/api/auth/request-link', { email: 'inconnu@test.fr' });
  check('demande de lien email inconnu : réponse neutre', r.status === 200 && /Si cette adresse/.test(r.j.message));

  // Fichiers PWA servis
  for (const f of ['/', '/manifest.json', '/sw.js', '/icon-192.png', '/icon-512.png']) {
    const rr = await fetch(base + f); check('fichier servi ' + f, rr.status === 200);
  }
  const man = await (await fetch(base + '/manifest.json')).json();
  check('manifest PWA (nom court, standalone, icônes)', man.short_name === 'Comité de Beaulieu' && man.display === 'standalone' && man.icons.length >= 2);


  // ---- v1.2.0 : santé, push, rappels ----
  r = await call('GET', '/api/health');
  check('santé v2.4.9 (email non configuré, réveil inactif sans APP_URL)', r.j.version === '2.4.9' && r.j.emailConfigured === false && r.j.keepAlive === false);
  r = await call('GET', '/api/push/public-key', null, adminCookie);
  check('clé publique VAPID fournie aux connectés', r.status === 200 && !!r.j.publicKey);
  r = await call('GET', '/api/push/public-key');
  check('clé VAPID refusée sans connexion (401)', r.status === 401);
  const fauxSub = { endpoint: 'https://push.exemple.test/abc', keys: { p256dh: 'cle-publique-test', auth: 'auth-test' } };
  r = await call('POST', '/api/push/subscribe', { subscription: fauxSub }, adminCookie);
  check('abonnement push enregistré', r.status === 200 && r.j.appareils === 1);
  r = await call('POST', '/api/push/subscribe', { subscription: { endpoint: 'x' } }, adminCookie);
  check('abonnement push invalide refusé', r.status === 400);
  r = await call('POST', '/api/push/unsubscribe', { endpoint: fauxSub.endpoint }, adminCookie);
  check('désabonnement push', r.status === 200 && getState().pushSubscriptions.length === 0);
  r = await call('POST', '/api/admin/push', { title: 'Test', body: 'Bonjour' }, adminCookie);
  check('envoi push admin sans appareil abonné (0 envoi, pas d’erreur)', r.status === 200 && r.j.envoyees === 0);
  r = await call('POST', '/api/admin/reminders', { title: 'Pétanque dans une semaine', body: 'Inscrivez-vous', sendAt: Date.now() + 7 * 864e5 }, adminCookie);
  check('rappel programmé créé', r.status === 200 && !!r.j.reminder.id);
  const rappelId = r.j.reminder.id;
  r = await call('POST', '/api/admin/reminders', { title: 'Passé', sendAt: Date.now() - 864e5 }, adminCookie);
  check('rappel dans le passé refusé', r.status === 400);
  r = await call('GET', '/api/admin/reminders', null, adminCookie);
  check('liste des rappels + appareils abonnés', r.j.reminders.length === 1 && r.j.appareilsAbonnes === 0);
  r = await call('DELETE', '/api/admin/reminders/' + rappelId, null, adminCookie);
  check('rappel annulé', r.status === 200 && getState().reminders.length === 0);

  // ---- v1.2.0 : résidences auto-construites + famille ----
  r = await call('POST', '/api/admin/members', { firstName: 'Paul', lastName: 'Martin', residence: 'Les Jardins d’Atala', email: 'paul@test.fr', membership: 'famille' }, adminCookie);
  check('référent famille créé (résidence Atala)', r.status === 200 && r.j.member.membership === 'famille' && r.j.member.familyHeadId === null);
  const paulId = r.j.member.id;
  r = await call('POST', '/api/admin/members', { firstName: 'Lucie', lastName: 'Bernard', residence: '  les jardins d’atala ', email: 'lucie@test.fr', membership: 'personne' }, adminCookie);
  check('résidence variante casse/espaces fusionnée', r.j.member.residence === 'Les Jardins d’Atala');
  const lucieId = r.j.member.id;
  r = await call('GET', '/api/admin/residences', null, adminCookie);
  check('liste des résidences sans doublon', r.j.residences.filter(x => /atala/i.test(x)).length === 1);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  const cotisAvant = r.j.cotisationsAttendues;
  check('cotisations avant famille (admin 15 + Paul 20 + Lucie 15 = 50)', cotisAvant === 50 && r.j.familles === 1 && r.j.personnes === 2 && r.j.foyers === 3);

  r = await call('POST', '/api/admin/members/' + paulId + '/family-members', { firstName: 'Sophie', lastName: 'Martin', email: 'sophie@test.fr' }, adminCookie);
  check('membre ajouté à la famille + invitation générée', r.status === 200 && r.j.member.membership === 'famille-membre' && r.j.member.familyHeadId === paulId && !!r.j.link);
  check('résidence du rattaché pré-remplie avec celle du référent', r.j.member.residence === 'Les Jardins d’Atala');
  const sophieId = r.j.member.id; const sophieInvite = tokenOf(r.j.link);
  r = await call('POST', '/api/admin/members/' + paulId + '/family-members', { firstName: 'Hugo', lastName: 'Martin', email: 'hugo@test.fr', residence: 'Patio du Lac' }, adminCookie);
  check('deuxième membre rattaché, nouvelle résidence acceptée', r.status === 200);
  const hugoId = r.j.member.id;
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('cotisations inchangées après 2 rattachés (toujours 50 €, pas 90 €)', r.j.cotisationsAttendues === 50 && r.j.membresRattaches === 2 && r.j.actifs === 5 && r.j.foyers === 3);
  check('stats résidence : personnes et foyers Atala', r.j.parResidence['Les Jardins d’Atala'] === 3 && r.j.parResidenceFoyers['Les Jardins d’Atala'] === 2);
  r = await call('GET', '/api/admin/residences', null, adminCookie);
  check('nouvelle résidence reproposée ensuite (Patio du Lac)', r.j.residences.includes('Patio du Lac'));

  r = await call('POST', '/api/auth/redeem', { token: sophieInvite });
  check('membre rattaché connecté, même interface (rôle adhérent)', r.status === 200 && r.j.member.grade === 'adherent' && r.j.member.role===undefined && r.j.member.familyHeadName === 'Paul Martin');
  const sophieCookie = r.setCookie.split(';')[0];
  r = await call('GET', '/api/content', null, sophieCookie);
  check('membre rattaché accède au contenu comme tout adhérent', r.status === 200);
  r = await call('POST', '/api/admin/push', { title: 'Interdit' }, sophieCookie);
  check('rattaché non-admin bloqué sur push admin (403)', r.status === 403);
  r = await call('GET', '/api/admin/residences', null, sophieCookie);
  check('rattaché non-admin bloqué sur résidences admin (403)', r.status === 403);
  r = await call('POST', '/api/admin/members/' + paulId + '/family-members', { firstName: 'Double', lastName: 'Martin', email: 'sophie@test.fr' }, adminCookie);
  check('email partagé en ajout famille : avertissement non bloquant',
    r.status === 200 && r.j.avertissements.length >= 1);
  await call('DELETE', '/api/admin/members/' + r.j.member.id, null, adminCookie);
  r = await call('POST', '/api/admin/members/' + lucieId + '/family-members', { firstName: 'X', lastName: 'Y', email: 'xy@test.fr' }, adminCookie);
  check('ajout famille sur personne seule refusé (400)', r.status === 400);
  r = await call('POST', '/api/admin/members/' + sophieId + '/family-members', { firstName: 'X', lastName: 'Y', email: 'xy@test.fr' }, adminCookie);
  check('ajout famille depuis un rattaché refusé (400)', r.status === 400);
  r = await call('PUT', '/api/admin/members/' + sophieId, { membership: 'personne' }, adminCookie);
  check('changement de type d’un rattaché refusé sans détachement (400)', r.status === 400);
  r = await call('PUT', '/api/admin/members/' + paulId, { membership: 'personne' }, adminCookie);
  check('référent avec rattachés ne repasse pas en personne (400)', r.status === 400);

  // Édition de fiche + résidence nouvelle via édition
  r = await call('PUT', '/api/admin/members/' + lucieId, { residence: 'patio du lac', phone: '0611223344' }, adminCookie);
  check('édition fiche : résidence variante fusionnée + téléphone', r.j.member.residence === 'Patio du Lac' && r.j.member.phone === '0611223344');

  // Détachement puis transfert de référent
  r = await call('POST', '/api/admin/members/' + hugoId + '/detach', {}, adminCookie);
  check('détachement : devient personne seule', r.status === 200 && r.j.member.membership === 'personne' && r.j.member.familyHeadId === null);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('cotisations après détachement (+15 € = 65 €)', r.j.cotisationsAttendues === 65 && r.j.membresRattaches === 1);
  r = await call('POST', '/api/admin/members/' + paulId + '/transfer-head', { newHeadId: sophieId }, adminCookie);
  check('transfert du rôle de référent à Sophie', r.status === 200 && r.j.member.membership === 'famille' && r.j.member.familyHeadId === null);
  check('ancien référent devenu rattaché', getState().members.find(m => m.id === paulId).familyHeadId === sophieId);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('cotisations inchangées après transfert (65 €)', r.j.cotisationsAttendues === 65 && r.j.familles === 1);

  // Suppression du référent : refus sans confirmation, cascade avec
  r = await call('DELETE', '/api/admin/members/' + sophieId, null, adminCookie);
  check('suppression référent sans confirmation refusée (409, liste fournie)', r.status === 409 && r.j.familyMembers.length === 1 && r.j.familyMembers[0].name === 'Paul Martin');
  check('personne supprimée lors du refus', getState().members.some(m => m.id === sophieId) && getState().members.some(m => m.id === paulId));
  r = await call('DELETE', '/api/admin/members/' + sophieId + '?confirmFamily=1', null, adminCookie);
  check('suppression référent confirmée : famille entière supprimée', r.status === 200 && r.j.supprimes === 2 && !getState().members.some(m => m.id === sophieId || m.id === paulId));
  r = await call('GET', '/api/content', null, sophieCookie);
  check('sessions de la famille coupées après cascade (401)', r.status === 401);

  // ---- v1.2.0 : email Brevo simulé (aucun envoi réel) ----
  const vraiFetch = global.fetch; let brevoAppel = null;
  process.env.BREVO_API_KEY = 'cle-test-fictive'; process.env.EMAIL_FROM = 'comite@exemple-test.fr';
  global.fetch = async (url, opts) => {
    if (String(url).includes('api.brevo.com')) { brevoAppel = { url: String(url), opts }; return { ok: true, status: 201, json: async () => ({ messageId: 'test' }) }; }
    return vraiFetch(url, opts);
  };
  r = await call('GET', '/api/admin/email-status', null, adminCookie);
  check('statut email Brevo configuré, clé jamais exposée', r.j.configured === true && r.j.provider === 'brevo' && r.j.from === 'comite@exemple-test.fr' && !JSON.stringify(r.j).includes('cle-test-fictive'));
  r = await call('POST', '/api/admin/members/' + lucieId + '/invite', {}, adminCookie);
  check('invitation envoyée via Brevo (simulé)', r.status === 200 && r.j.emailSent === true && !!brevoAppel);
  const corpsBrevo = JSON.parse(brevoAppel.opts.body);
  check('appel Brevo correct (expéditeur, reply-to, destinataire, lien)', corpsBrevo.sender.email === 'comite@exemple-test.fr' && corpsBrevo.replyTo.email === 'comitehabitantsbeaulieu@outlook.fr' && corpsBrevo.to[0].email === 'lucie@test.fr' && /token=/.test(corpsBrevo.textContent));
  global.fetch = async (url, opts) => {
    if (String(url).includes('api.brevo.com')) return { ok: false, status: 400, json: async () => ({ message: 'Sender not valid' }) };
    return vraiFetch(url, opts);
  };
  r = await call('POST', '/api/admin/members/' + lucieId + '/invite', {}, adminCookie);
  check('échec Brevo signalé, lien copiable toujours rendu', r.status === 200 && r.j.emailSent === false && /Brevo HTTP 400/.test(r.j.emailReason) && !!r.j.link);
  global.fetch = vraiFetch; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;
  r = await call('GET', '/api/admin/email-status', null, adminCookie);
  check('statut email non configuré après retrait des variables', r.j.configured === false);


  // ---- v1.3.0 : fiches enrichies, membre sans email, thèmes, ciblage ----
  r = await call('GET', '/api/health');
  check('santé v2.4.9', r.j.version === '2.4.9');
  r = await call('POST', '/api/admin/members', { firstName: 'Nadia', lastName: 'Petit', residence: 'Les Jardins d’Atala', email: 'nadia@test.fr', membership: 'famille', sexe: 'F', birthDate: '1990-01-15', tenure: 'proprietaire' }, adminCookie);
  check('fiche enrichie créée (sexe, naissance, propriétaire)', r.status === 200 && r.j.member.sexe === 'F' && r.j.member.birthDate === '1990-01-15' && r.j.member.tenure === 'proprietaire');
  const nadiaId = r.j.member.id;
  r = await call('POST', '/api/admin/members/' + nadiaId + '/family-members', { firstName: 'Léo', lastName: 'Petit', sexe: 'H', birthDate: '2019-05-22' }, adminCookie);
  check('enfant rattaché sans email ni téléphone accepté, sans lien', r.status === 200 && r.j.member.sansEmail === true && r.j.link === null && r.j.member.familyHeadId === nadiaId);
  const leoId = r.j.member.id;
  r = await call('POST', '/api/admin/members/' + leoId + '/invite', {}, adminCookie);
  check('invitation refusée pour membre sans email (400)', r.status === 400);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('stats v1.3.0 sexe/propriétaire/sans email', r.j.parSexe.F >= 1 && r.j.parSexe.H >= 1 && r.j.parTenure.proprietaire >= 1 && r.j.sansEmail === 1);
  check('pyramide des âges (enfant 0-17 H, Nadia 30-44 F)', r.j.pyramide[0].H === 1 && r.j.pyramide[2].F === 1 && r.j.agesRenseignes >= 2);
  check('cotisations inchangées avec enfant sans email (65 €)', r.j.cotisationsAttendues === 65);
  // ---- v2.3.0 : enfant rattaché à un adhérent personne seule (15 €) ----
  const adminMoi = getState().members.find(m => m.role === 'superadmin');
  const tenureAvant = r.j.parTenure.proprietaire + r.j.parTenure.locataire + r.j.parTenure.nonRenseigne;
  r = await call('POST', '/api/admin/members/' + adminMoi.id + '/enfants',
    { firstName: 'Nathan', lastName: 'Test', sexe: 'H', birthDate: '2019-09-14' }, adminCookie);
  check('enfant rattaché à un adhérent personne seule accepté', r.status === 200 && r.j.enfant.parentId === adminMoi.id);
  const nathanId = r.j.enfant.id;
  r = await call('POST', '/api/admin/members/' + adminMoi.id + '/enfants',
    { firstName: 'Grand', lastName: 'Adulte', birthDate: '2000-01-01' }, adminCookie);
  check('enfant de 18 ans et plus refusé (400)', r.status === 400);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('stats enfants : catégorie Enfants quel que soit le sexe, pyramide 0-17',
    r.j.enfants === 1 && r.j.parSexe.enfants === 1 && r.j.pyramide[0].enfants === 1 && r.j.pyramide[0].enfantsH === 1 && r.j.pyramide[0].enfantsF === 0);
  check('stats enfants : ni cotisation, ni foyer, ni propriétaire/locataire en plus',
    r.j.cotisationsAttendues === 65 &&
    (r.j.parTenure.proprietaire + r.j.parTenure.locataire + r.j.parTenure.nonRenseigne) === tenureAvant);
  r = await call('GET', '/api/admin/members', null, adminCookie);
  check('enfant visible sur la fiche de son parent',
    r.j.members.find(m => m.id === adminMoi.id).enfants.some(e => e.id === nathanId && e.firstName === 'Nathan'));
  r = await call('PUT', '/api/admin/enfants/' + nathanId, { firstName: 'Nathan', lastName: 'Test', sexe: 'H', birthDate: '2019-09-15' }, adminCookie);
  check('enfant modifiable', r.status === 200 && r.j.enfant.birthDate === '2019-09-15');
  r = await call('DELETE', '/api/admin/enfants/' + nathanId, null, adminCookie);
  check('enfant supprimable', r.status === 200);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('stats enfants retombées à zéro après suppression', r.j.enfants === 0 && r.j.parSexe.enfants === 0);
  // ---- v2.3.0 : exports PDF statistiques et adhérents ----
  async function pdf(url, cookie) {
    const rr = await fetch(base + url, { headers: cookie ? { cookie } : {} });
    return { status: rr.status, type: rr.headers.get('content-type') || '',
      texte: Buffer.from(await rr.arrayBuffer()).toString('latin1') };
  }
  let rp = await pdf('/api/admin/stats.pdf', adminCookie);
  check('PDF statistiques généré', rp.status === 200 && rp.type.includes('application/pdf') &&
    rp.texte.startsWith('%PDF') && rp.texte.includes('Statistiques de l'));
  rp = await pdf('/api/admin/members.pdf?tri=residence', adminCookie);
  check('PDF adhérents classés par résidence', rp.status === 200 && rp.texte.startsWith('%PDF') &&
    rp.texte.includes('Liste des adh') && rp.texte.includes('Atala'));
    check('PDF adhérents : ordre alphabétique du nom dans chaque classement',
    rp.texte.indexOf('Nadia Petit') >= 0 && rp.texte.indexOf('Nadia Petit') < rp.texte.indexOf('Léo Petit'));
  rp = await pdf('/api/admin/members.pdf?tri=commission&commission=Environnement', adminCookie);
  check('PDF adhérents filtrés par commission', rp.status === 200 && rp.texte.startsWith('%PDF'));
  rp = await pdf('/api/admin/members.pdf?tri=commission', adminCookie);
  check('PDF adhérents classés par commission : personne dans chaque commission',
    rp.status === 200 && rp.texte.startsWith('%PDF') && rp.texte.includes('Class'));
  rp = await pdf('/api/admin/members.pdf?tri=residence&residence=' +
    encodeURIComponent('Les Jardins d’Atala') + '&commission=Environnement', adminCookie);
  check('PDF adhérents : ni type d’adhésion ni montant dans la liste',
    !rp.texte.includes('Personne 15 EUR') && !rp.texte.includes('Famille 20 EUR'));
  check('PDF adhérents : classement choisi en gros et gras en tête',
    rp.status === 200 && rp.texte.includes('Class') && rp.texte.includes('Atala') &&
    rp.texte.includes('Commission : Environnement'));
  rp = await pdf('/api/admin/stats.pdf');
  check('PDF statistiques refusé sans connexion (401)', rp.status === 401);
  for (const stylePdf of ['pictogrammes', 'camemberts', 'barres']) {
    rp = await pdf('/api/admin/stats-visuel.pdf?style=' + stylePdf, adminCookie);
    check('PDF statistiques visuel ' + stylePdf, rp.status === 200 && rp.texte.startsWith('%PDF'));
  }
  // ---- v2.3.0 : cotisations par année ----
  r = await call('GET', '/api/admin/cotisations?annee=2027', null, adminCookie);
  check('cotisations 2027 : liste complète, rien payé au départ',
    r.status === 200 && r.j.annee === '2027' && r.j.aJour === 0 && r.j.aRegler === r.j.lignes.length && r.j.totalAttendu > 0);
  const payeur = r.j.lignes.find(l => l.montant === 20) || r.j.lignes.find(l => l.montant > 0);
  r = await call('POST', '/api/admin/cotisations',
    { annee: 2027, memberId: payeur.id, paye: true, date: '2027-01-10' }, adminCookie);
  check('cotisation marquée payée avec date', r.status === 200 &&
    r.j.lignes.find(l => l.id === payeur.id).paye === true &&
    r.j.lignes.find(l => l.id === payeur.id).datePaiement === '2027-01-10');
  r = await call('GET', '/api/admin/cotisations?annee=2028', null, adminCookie);
  check('cotisations 2028 indépendantes de 2027', r.j.aJour === 0);
  r = await call('POST', '/api/admin/cotisations', { annee: 2026, memberId: payeur.id, paye: true }, adminCookie);
  check('année avant 2027 refusée (400)', r.status === 400);
  rp = await pdf('/api/admin/cotisations.pdf?annee=2027&statut=ajour', adminCookie);
  check('PDF cotisations à jour', rp.status === 200 && rp.texte.startsWith('%PDF') && rp.texte.includes('Cotisations 2027'));
  rp = await pdf('/api/admin/cotisations.pdf?annee=2027&statut=aregler', adminCookie);
  check('PDF cotisations à régler', rp.status === 200 && rp.texte.startsWith('%PDF'));
  r = await call('POST', '/api/admin/cotisations', { annee: 2027, memberId: payeur.id, paye: false }, adminCookie);
  check('cotisation remise à régler', r.status === 200 && r.j.lignes.find(l => l.id === payeur.id).paye === false);
  r = await call('POST', '/api/admin/cotisations/relance', { annee: 2027 }, adminCookie);
  check('relance cotisation aux à régler (mail non configuré en test)',
    r.status === 200 && r.j.destinataires >= 1 && r.j.mailsEnvoyes === 0);
  const jetonDesinscription = getState().tokens.find(t => t.kind === 'desinscription');
  check('jeton de désinscription créé par la relance', !!jetonDesinscription);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('anniversaires du mois présents dans les stats', Array.isArray(r.j.anniversaires));
  const csvImport = 'Prénom;Nom;Email;Téléphone;Résidence;Commissions;Type\n' +
    'Zoé;Importée;zoe.import@test.fr;0612345678;Atala;Environnement, Festivités;famille\n' +
    'Yan;Importé;;0698765432;Beaulieu centre;;personne\n;;;\n';
  r = await call('POST', '/api/admin/members/import',
    { filename: 'adherents.csv', dataBase64: Buffer.from(csvImport, 'utf8').toString('base64') }, adminCookie);
  check('import CSV adhérents (2 créés, ligne vide ignorée)',
    r.status === 200 && r.j.crees === 2 && r.j.ignores === 1);
  r = await call('GET', '/api/admin/members', null, adminCookie);
  r = await call('POST', '/api/adhesion',
    { firstName: 'Nouvelle', lastName: 'Voisine', email: 'nouvelle.voisine@test.fr', phone: '0611111111', residence: 'Atala' }, null);
  check('demande d’adhésion publique reçue', r.status === 200 && r.j.ok === true);
  r = await call('GET', '/api/admin/members', null, adminCookie);
  const demande = r.j.members.find(m => m.email === 'nouvelle.voisine@test.fr');
  check('demande en attente, fiche inactive', !!demande && demande.demandeAdhesion === true && demande.active === false);
  r = await call('POST', '/api/admin/members/' + demande.id + '/valider-adhesion', {}, adminCookie);
  check('validation adhésion active la fiche', r.status === 200 && r.j.member.active === true && r.j.member.demandeAdhesion === false);
  const qr = await fetch(base + '/api/qr-adhesion.png');
  const qrBuf = Buffer.from(await qr.arrayBuffer());
  check('QR code adhésion direct en PNG', qr.status === 200 && qrBuf.slice(1, 4).toString() === 'PNG');
  r = await call('GET', '/api/admin/members', null, adminCookie);
  const chefTest = r.j.members.find(m => m.firstName === 'Zoé');
  r = await call('POST', '/api/admin/members/' + chefTest.id + '/family-members',
    { firstName: 'Conjoint', lastName: 'Importée', email: 'conjoint.import@test.fr' }, adminCookie);
  const conjointTest = r.j.member;
  r = await call('PUT', '/api/admin/members/' + chefTest.id, { active: false }, adminCookie);
  r = await call('GET', '/api/admin/members', null, adminCookie);
  check('désactiver le référent désactive toute la famille',
    r.j.members.find(m => m.id === chefTest.id).active === false &&
    r.j.members.find(m => m.id === conjointTest.id).active === false);
  await call('PUT', '/api/admin/members/' + chefTest.id, { active: true }, adminCookie);
  await call('PUT', '/api/admin/members/' + conjointTest.id, { active: true }, adminCookie);
  r = await call('GET', '/api/admin/members', null, adminCookie);
  check('adhérents importés visibles avec commissions et type',
    r.j.members.some(m => m.firstName === 'Zoé' && m.membership === 'famille' && m.commissions.length === 2));
  r = await call('PUT', '/api/admin/members/' + leoId, { email: 'leo@test.fr', sexe: 'X', birthDate: '2999-01-01', tenure: 'squatteur' }, adminCookie);
  check('ajout email ultérieur + valeurs invalides nettoyées', r.status === 200 && r.j.member.email === 'leo@test.fr' && r.j.member.sexe === '' && r.j.member.birthDate === '' && r.j.member.tenure === '');
  r = await call('POST', '/api/admin/members/' + leoId + '/invite', {}, adminCookie);
  check('invitation possible après ajout email', r.status === 200 && !!r.j.link);

  r = await call('POST', '/api/events', { title: 'Pétanque de printemps', theme: 'petanque', date: '2027-04-10' }, adminCookie);
  check('événement avec thème pétanque', r.status === 200 && r.j.event.theme === 'petanque');
  const evId = r.j.event.id;
  r = await call('PUT', '/api/events/' + evId, { theme: 'nimporte-quoi' }, adminCookie);
  check('thème inconnu ramené à autre', r.j.event.theme === 'autre');
  r = await call('PUT', '/api/events/' + evId, { theme: 'vide-grenier' }, adminCookie);
  check('changement de thème événement', r.j.event.theme === 'vide-grenier');
  r = await call('PUT', '/api/events/' + evId, { date: '2027-04-17' }, adminCookie);
  check('animation déplacée : tout le monde prévenu', r.status === 200 && r.j.notification && r.j.notification.destinataires >= 1);
  r = await call('POST', '/api/events/' + evId + '/annuler', { annule: true }, adminCookie);
  check('animation annulée : tout le monde prévenu, badge annulée', r.status === 200 && r.j.event.annule === true && r.j.notification.destinataires >= 1);
  r = await call('POST', '/api/events/' + evId + '/annuler', { annule: false }, adminCookie);
  check('animation rétablie : tout le monde prévenu', r.status === 200 && r.j.event.annule === false && !!r.j.notification);

  // ---- v1.4.0 : icône d'événement (bibliothèque d'émojis) ----
  r = await call('POST', '/api/events', { title: 'Fête des voisins', theme: 'fete', icone: '🥳', date: '2027-05-29' }, adminCookie);
  check('événement avec icône choisie', r.status === 200 && r.j.event.icone === '🥳');
  const evIconeId = r.j.event.id;
  r = await call('PUT', '/api/events/' + evIconeId, { icone: '🎯' }, adminCookie);
  check('changement d’icône événement', r.j.event.icone === '🎯' && r.j.event.theme === 'fete');
  r = await call('PUT', '/api/events/' + evIconeId, { icone: '<script>alert(1)</script>' }, adminCookie);
  check('icône non-émoji rejetée (retour thème)', r.j.event.icone === '');
  r = await call('PUT', '/api/events/' + evIconeId, { icone: '🧑‍🤝‍🧑' }, adminCookie);
  check('icône composée (ZWJ) acceptée', r.j.event.icone === '🧑‍🤝‍🧑');
  r = await call('PUT', '/api/events/' + evIconeId, { icone: '' }, adminCookie);
  check('retour à l’icône du thème', r.j.event.icone === '');
  check('anciens événements migrés (icone définie)', getState().events.every(e => e.icone !== undefined));

  check('ciblage admins (admin + super admin)', membresCibles({ type: 'admins' }).every(m => ['admin','superadmin'].includes(m.role)) && membresCibles({ type: 'admins' }).length >= 1);
  check('ciblage adhérents hors admins', membresCibles({ type: 'adherents' }).every(m => m.role !== 'admin'));
  check('ciblage résidence (casse/accents)', membresCibles({ type: 'residence', residence: 'les jardins d’atala' }).length === 2);
  check('ciblage tous = actifs', membresCibles({ type: 'tous' }).length === getState().members.filter(m => m.active).length);
  r = await call('POST', '/api/admin/push', { title: 'Ciblé', body: 'Test', url: '/?onglet=calendrier', target: { type: 'residence', residence: 'Les Jardins d’Atala' } }, adminCookie);
  check('push ciblé résidence : destinataires comptés, 0 appareil', r.status === 200 && r.j.destinataires === 2 && r.j.envoyees === 0 && r.j.cible.type === 'residence');
  r = await call('POST', '/api/admin/reminders', { title: 'Rappel ciblé', body: 'Admins', url: '/?onglet=admin', target: { type: 'admins' }, sendAt: Date.now() + 864e5 }, adminCookie);
  check('rappel ciblé admins créé avec onglet', r.status === 200 && r.j.reminder.target.type === 'admins' && r.j.reminder.url === '/?onglet=admin');
  const rappelCibleId = r.j.reminder.id;
  r = await call('POST', '/api/admin/reminders', { title: 'Sans résidence', target: { type: 'residence', residence: '' }, sendAt: Date.now() + 864e5 }, adminCookie);
  check('rappel résidence sans résidence refusé', r.status === 400);
  // Simuler un envoi passé puis suppression en masse des envoyées
  getState().reminders.push({ id: 'ancien-envoye', title: 'Ancien', body: '', url: '/', target: { type: 'tous', residence: '' }, sendAt: Date.now() - 1000, sentAt: Date.now(), createdAt: Date.now() });
  r = await call('DELETE', '/api/admin/reminders/sent', null, adminCookie);
  check('suppression des notifications envoyées, en attente conservée', r.status === 200 && r.j.supprimes === 1 && getState().reminders.some(x => x.id === rappelCibleId));
  r = await call('DELETE', '/api/admin/reminders/' + rappelCibleId, null, adminCookie);
  check('rappel ciblé annulé', r.status === 200);

  const subCheck = { endpoint: 'https://push.exemple.test/check', keys: { p256dh: 'cle-test', auth: 'auth-test' } };
  await call('POST', '/api/push/subscribe', { subscription: subCheck }, adminCookie);
  r = await call('POST', '/api/push/check', { endpoint: subCheck.endpoint }, adminCookie);
  check('vérification abonnement push connu', r.status === 200 && r.j.connu === true);
  r = await call('POST', '/api/push/check', { endpoint: 'https://push.exemple.test/inconnu' }, adminCookie);
  check('vérification abonnement push inconnu (réabonnement nécessaire)', r.status === 200 && r.j.connu === false);
  await call('POST', '/api/push/unsubscribe', { endpoint: subCheck.endpoint }, adminCookie);

  // ---- v2.0.0 : newsletter, galerie, photo de signalement ----
  const png1 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
  const pdfMini = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n').toString('base64');
  r = await call('POST', '/api/admin/media', { kind:'newsletter', title:'Newsletter test', filename:'newsletter.pdf', dataBase64:pdfMini }, adminCookie);
  check('admin publie newsletter PDF', r.status === 200 && r.j.media.kind === 'newsletter' && r.j.media.mime === 'application/pdf');
  const newsletterId = r.j.media.id;
  r = await call('POST', '/api/admin/media', { kind:'image', title:'Photo fête', filename:'fete.png', dataBase64:png1, thumbBase64:png1 }, adminCookie);
  check('admin publie photo galerie avec vignette', r.status === 200 && r.j.media.hasThumb === true);
  const photoGalerieId = r.j.media.id;
  r = await call('POST', '/api/admin/media', { kind:'newsletter', title:'Faux PDF', dataBase64:png1 }, adminCookie);
  check('newsletter non-PDF rejetée', r.status === 400);
  r = await call('POST', '/api/admin/media', { kind:'image', title:'Fausse image', dataBase64:Buffer.from('pas une image du tout').toString('base64') }, adminCookie);
  check('image invalide rejetée (magic bytes)', r.status === 400);
  // Deux adhérents pour tester la confidentialité des signalements
  async function membreConnecte(prenom, email) {
    let x = await call('POST', '/api/admin/members', { firstName:prenom, lastName:'Signal', email, membership:'personne' }, adminCookie);
    x = await call('POST', '/api/admin/members/' + x.j.member.id + '/invite', {}, adminCookie);
    x = await call('POST', '/api/auth/redeem', { token: tokenOf(x.j.link) });
    return x.setCookie.split(';')[0];
  }
  const auteurCookie = await membreConnecte('Auteur', 'auteur@test.fr');
  const autreCookie = await membreConnecte('Autre', 'autre@test.fr');
  r = await call('POST', '/api/admin/media', { kind:'image', title:'Interdit', dataBase64:png1 }, auteurCookie);
  check('adhérent ne publie pas dans la galerie (403)', r.status === 403);
  r = await call('GET', '/api/content', null, autreCookie);
  check('galerie publique visible des adhérents (newsletter + photo)', r.j.media.length === 2 && r.j.media.every(m=>m.visibility==='public'));
  let brut = await fetch(base + '/api/media/' + newsletterId + '/file', { headers:{ cookie:autreCookie } });
  check('PDF servi en application/pdf aux connectés', brut.status === 200 && /application\/pdf/.test(brut.headers.get('content-type')));
  brut = await fetch(base + '/api/media/' + photoGalerieId + '/thumb', { headers:{ cookie:autreCookie } });
  check('vignette photo servie', brut.status === 200 && (await brut.arrayBuffer()).byteLength > 0);
  brut = await fetch(base + '/api/media/' + newsletterId + '/file');
  check('fichier refusé sans connexion (401)', brut.status === 401);

  r = await call('POST', '/api/questions', { title:'Lampadaire en panne', body:'Rue du Lac, depuis hier.', imageBase64:png1, thumbBase64:png1, imageFilename:'lampadaire.png' }, auteurCookie);
  check('signalement avec photo créé par adhérent', r.status === 200 && r.j.media && r.j.media.kind === 'signalement' && r.j.media.visibility === 'committee');
  const signalementId = r.j.question.id, photoSignalementId = r.j.media.id;
  r = await call('GET', '/api/content', null, adminCookie);
  let qVue = r.j.questions.find(q=>q.id===signalementId);
  check('admin voit la photo du signalement', qVue && qVue.media.length === 1 && qVue.media[0].id === photoSignalementId);
  check('signalement absent de la galerie publique', !r.j.media.some(m=>m.id===photoSignalementId));
  r = await call('GET', '/api/content', null, auteurCookie);
  qVue = r.j.questions.find(q=>q.id===signalementId);
  check('auteur voit sa photo de signalement', qVue && qVue.media.length === 1);
  r = await call('GET', '/api/content', null, autreCookie);
  qVue = r.j.questions.find(q=>q.id===signalementId);
  check('autre adhérent ne voit pas la photo de signalement', qVue && qVue.media.length === 0);
  brut = await fetch(base + '/api/media/' + photoSignalementId + '/file', { headers:{ cookie:autreCookie } });
  check('fichier signalement refusé aux autres adhérents (404)', brut.status === 404);
  brut = await fetch(base + '/api/media/' + photoSignalementId + '/thumb', { headers:{ cookie:adminCookie } });
  check('admin accède à la vignette du signalement', brut.status === 200);
  r = await call('POST', '/api/questions/' + signalementId + '/comments', { body:'', imageBase64:png1, thumbBase64:png1 }, auteurCookie);
  check('photo jointe à une réponse acceptée', r.status === 200 && r.j.media && r.j.media.commentId);
  const photoReponseId = r.j.media.id;
  r = await call('GET', '/api/content', null, adminCookie);
  qVue = r.j.questions.find(q=>q.id===signalementId);
  check('admin voit la photo jointe à la réponse', qVue.comments.some(c=>c.media && c.media.length===1));
  r = await call('DELETE', '/api/media/' + photoSignalementId, null, autreCookie);
  check('autre adhérent ne supprime pas la photo (404)', r.status === 404);
  r = await call('DELETE', '/api/questions/' + signalementId, null, adminCookie);
  check('suppression du signalement par admin', r.status === 200);
  brut = await fetch(base + '/api/media/' + photoReponseId + '/file', { headers:{ cookie:adminCookie } });
  check('photos du signalement supprimées en cascade', brut.status === 404);
  r = await call('DELETE', '/api/admin/media/' + photoGalerieId, null, adminCookie);
  check('admin supprime une photo de galerie', r.status === 200);
  r = await call('GET', '/api/media', null, adminCookie);
  check('liste galerie après suppression (newsletter seule)', r.j.media.length === 1 && r.j.media[0].id === newsletterId);

  // ---- v2.0.0 : commissions multiples + alertes admins push/mail ----
  r = await call('POST', '/api/admin/members', { firstName:'Com', lastName:'Mission', email:'com@test.fr', commissions:['Environnement','Festivités','environnement','  festivites '] }, adminCookie);
  check('commissions multiples créées, variantes fusionnées/dédupliquées', r.status===200 && r.j.member.commissions.length===2 && r.j.member.commissions.includes('Environnement'));
  const comId = r.j.member.id;
  r = await call('POST', '/api/admin/members', { firstName:'Com2', lastName:'Mission', email:'com2@test.fr', commissions:'environnement, Communication' }, adminCookie);
  check('commission déjà citée reproposée sous sa forme canonique', r.j.member.commissions.includes('Environnement') && r.j.member.commissions.includes('Communication'));
  r = await call('GET', '/api/admin/members', null, adminCookie);
  check('liste auto-construite des commissions', ['Environnement','Festivités','Communication'].every(c=>r.j.commissions.includes(c)));
  check('ciblage push par commission', membresCibles({type:'commission',commission:'environnement'}).length>=2);
  r = await call('GET', '/api/admin/stats', null, adminCookie);
  check('stats par commission (multiples comptées)', r.j.parCommission['Environnement']>=2 && r.j.parCommission['Festivités']>=1 && r.j.sansCommission>=1);
  r = await call('PUT', '/api/admin/members/' + comId, { commissions:['Communication'] }, adminCookie);
  check('modification des commissions dans la fiche', r.j.member.commissions.length===1 && r.j.member.commissions[0]==='Communication');

  r = await call('POST', '/api/admin/members', { firstName:'Admin', lastName:'Alertes', email:'admin-alertes@test.fr', role:'admin', alertSignalementMail:true, alertSignalementPush:true }, adminCookie);
  check('admin alertes mail+push activées', r.j.member.alertSignalementMail===true && r.j.member.alertSignalementPush===true);
  const adminAlertesId = r.j.member.id;
  r = await call('POST', '/api/admin/members', { firstName:'Admin', lastName:'Silence', email:'admin-silence@test.fr', role:'admin', alertSignalementMail:false, alertSignalementPush:false }, adminCookie);
  check('admin alertes mail+push désactivées', r.j.member.alertSignalementMail===false && r.j.member.alertSignalementPush===false);
  const vraiFetch2 = global.fetch; const mailsBrevo = [];
  process.env.BREVO_API_KEY='cle-test-fictive'; process.env.EMAIL_FROM='comite@exemple-test.fr';
  global.fetch = async (url, opts) => {
    if (String(url).includes('api.brevo.com')) { mailsBrevo.push(JSON.parse(opts.body)); return { ok:true, status:201, json:async()=>({messageId:'test'}) }; }
    return vraiFetch2(url, opts);
  };
  r = await call('POST', '/api/questions', { title:'Dépôt sauvage', body:'Près du lac.' }, auteurCookie);
  check('message signalement : push admins selon préférences', r.status===200 && r.j.alertes.pushDestinataires===2);
  check('message signalement : mail Brevo admins selon préférences', r.j.alertes.mailDestinataires===2 && r.j.alertes.mailsEnvoyes===2 && mailsBrevo.length===2 &&
    mailsBrevo.some(m=>m.to[0].email==='admin-alertes@test.fr') && !mailsBrevo.some(m=>m.to[0].email==='admin-silence@test.fr') &&
    mailsBrevo.every(m=>/Questions \/ signalements/.test(m.subject) && /onglet=questions/.test(m.textContent)));
  r = await call('PUT', '/api/admin/members/' + adminAlertesId, { alertSignalementMail:false, alertSignalementPush:false }, adminCookie);
  check('cases alertes modifiables dans la fiche admin', r.j.member.alertSignalementMail===false && r.j.member.alertSignalementPush===false);
  mailsBrevo.length = 0;
  r = await call('POST', '/api/questions', { title:'Autre problème', body:'Test préférences.' }, auteurCookie);
  check('préférences respectées après modification (admin initial seul)', r.j.alertes.mailDestinataires===1 && r.j.alertes.pushDestinataires===1 && mailsBrevo.length===1);
  global.fetch = vraiFetch2; delete process.env.BREVO_API_KEY; delete process.env.EMAIL_FROM;

  // ---- v2.0.0 : rôles adhérent / admin lecture seule / super admin ----
  const fauxEtat = { members:[{role:'admin'},{role:'adherent'},{role:'bizarre'}] };
  check('migration rôles : anciens admins -> super admins, une seule fois',
    migrerRoles(fauxEtat)===true && fauxEtat.members[0].role==='superadmin' && fauxEtat.members[2].role==='adherent' &&
    (fauxEtat.members.push({role:'admin'}), migrerRoles(fauxEtat)===false && fauxEtat.members[3].role==='admin'));
  r = await call('GET', '/api/me', null, adminCookie);
  check('admin actuel = Premier de cordée, sans ancien titre exposé', r.j.member.grade==='premier' && r.j.member.role===undefined);
  r = await call('POST', '/api/admin/members', { firstName:'Lecture', lastName:'Seule', email:'lecture@test.fr', role:'admin' }, adminCookie);
  const lectureId = r.j.member.id;
  check('nouvel Admin créé', r.j.member.grade==='admin' && r.j.member.role===undefined);
  r = await call('POST', '/api/admin/members/' + lectureId + '/invite', {}, adminCookie);
  r = await call('POST', '/api/auth/redeem', { token: tokenOf(r.j.link) });
  const lectureCookie = r.setCookie.split(';')[0];
  r = await call('POST', '/api/questions', { title:'Trottoir cassé', body:'Devant le lac.', imageBase64:png1, thumbBase64:png1 }, auteurCookie);
  const qLectureId = r.j.question.id, photoLectureId = r.j.media.id;
  check('signalement prévient aussi les admins limités', r.j.alertes.pushDestinataires>=2);
  r = await call('GET', '/api/content', null, lectureCookie);
  check('admin limité voit la photo de signalement', r.j.questions.find(q=>q.id===qLectureId).media.length===1);
  r = await call('GET', '/api/admin/members', null, lectureCookie);
  check('admin limité consulte la liste des adhérents (lecture seule)', r.status===200 && r.j.members.length>0);
  r = await call('GET', '/api/admin/stats', null, lectureCookie);
  check('admin limité consulte les statistiques', r.status===200 && r.j.premiersDeCordee>=1 && r.j.admins>=1 && r.j.superAdministrateurs===undefined);
  r = await call('POST', '/api/news', { title:'Interdit' }, lectureCookie);
  check('admin publie une info', r.status===200);
  r = await call('POST', '/api/events', { title:'Interdit' }, lectureCookie);
  check('admin publie au calendrier', r.status===200);
  r = await call('POST', '/api/admin/media', { kind:'image', title:'Interdit', dataBase64:png1 }, lectureCookie);
  check('admin publie dans la galerie', r.status===200);
  r = await call('POST', '/api/admin/members', { firstName:'X', email:'x@test.fr' }, lectureCookie);
  check('admin limité ne crée pas d’adhérent (403)', r.status===403);
  r = await call('PUT', '/api/admin/members/' + lectureId, { role:'superadmin' }, lectureCookie);
  check('admin limité ne modifie pas les fiches/rôles (403)', r.status===403);
  r = await call('POST', '/api/admin/push', { title:'Interdit' }, lectureCookie);
  check('admin envoie une notification', r.status===200);
  r = await call('DELETE', '/api/questions/' + qLectureId, null, lectureCookie);
  check('admin limité ne supprime pas le signalement d’autrui (403)', r.status===403);
  r = await call('DELETE', '/api/media/' + photoLectureId, null, lectureCookie);
  check('admin limité ne supprime pas la photo d’autrui (404)', r.status===404);
  r = await call('DELETE', '/api/questions/' + qLectureId, null, adminCookie);
  check('super admin modère/supprime le signalement', r.status===200);

  r = await call('POST', '/api/proposals', { title:'Idée admin', body:'Comme un adhérent.' }, lectureCookie);
  check('admin fait une proposition comme un adhérent', r.status===200);
  r = await call('POST', '/api/questions', { title:'Question admin', body:'Comme un adhérent.' }, lectureCookie);
  check('admin pose une question comme un adhérent', r.status===200);
  r = await call('POST', '/api/polls', { title:'Dispo admin ?', description:'' }, lectureCookie);
  check('admin crée un sondage', r.status===200);
  r = await call('POST', '/api/polls', { title:'Dispo adhérent ?', description:'' }, auteurCookie);
  check('adhérent ne crée pas de sondage (403)', r.status===403);
  r = await call('POST', '/api/polls', { title:'Dispo super admin ?', description:'' }, adminCookie);
  const pollSuperId = r.j.poll && r.j.poll.id;
  r = await call('POST', '/api/polls/' + pollSuperId + '/vote', { choice:'oui' }, lectureCookie);
  check('super admin crée le sondage, admin répond comme un adhérent', !!pollSuperId && r.status===200 && r.j.oui===1);

  {
    const htmlNav = await (await fetch(base + '/')).text();
    check('navigation pictos sous en-tête et carte nom/statut',
      htmlNav.indexOf('Logo CHB') < htmlNav.indexOf('id="barre-moi"') &&
      htmlNav.indexOf('id="barre-moi"') < htmlNav.indexOf('id="nav"') &&
      ['📰','🗓️','💡','🖼️','💬','🙋','👥','📊','❓'].every(i=>htmlNav.includes(i)));
  }


  // ---- v2.1.0 ----
  const demain = new Date(Date.now()+864e5).toISOString().slice(0,10);
  const dans2j = new Date(Date.now()+2*864e5).toISOString().slice(0,10);
  r = await call('POST', '/api/events', { title:'Fête sur deux jours', date:demain, dateEnd:dans2j }, adminCookie);
  check('v2.1 événement date début + fin', r.status===200 && r.j.event.dateEnd===dans2j);
  const ev210 = r.j.event.id;
  r = await call('POST', '/api/events', { title:'Dates inversées', date:dans2j, dateEnd:demain }, adminCookie);
  check('v2.1 date de fin avant début refusée', r.status===400);
  r = await call('POST', '/api/events/'+ev210+'/interest', { choice:'interested' }, auteurCookie);
  check('v2.1 intéressé compté avec nom', r.status===200 && r.j.interests.length===1 && !!r.j.interests[0].name);
  r = await call('POST', '/api/events/'+ev210+'/interest', { choice:'maybe' }, auteurCookie);
  check('v2.1 changement intéressé -> peut-être', r.j.interests.length===1 && r.j.interests[0].choice==='maybe');
  r = await call('POST', '/api/events/'+ev210+'/interest', { choice:'maybe' }, auteurCookie);
  check('v2.1 recliquer annule la réponse', r.j.interests.length===0);
  // Publication programmée + brouillon invisibles adhérent, visibles super admin
  r = await call('POST', '/api/news', { title:'Info programmée', body:'Plus tard', publishAt:Date.now()+36e5 }, adminCookie);
  const newsProgId = r.j.news.id;
  r = await call('POST', '/api/polls', { title:'Sondage brouillon', draft:true }, adminCookie);
  const pollDraftId = r.j.poll.id;
  r = await call('GET', '/api/content', null, auteurCookie);
  check('v2.1 programmé/brouillon invisibles adhérent', !r.j.news.some(n=>n.id===newsProgId) && !r.j.polls.some(x=>x.id===pollDraftId));
  r = await call('GET', '/api/content', null, adminCookie);
  check('v2.1 programmé/brouillon visibles super admin', r.j.news.some(n=>n.id===newsProgId) && r.j.polls.some(x=>x.id===pollDraftId));
  r = await call('PUT', '/api/news/'+newsProgId, { publishAt:null, draft:false }, adminCookie);
  r = await call('GET', '/api/content', null, auteurCookie);
  check('v2.1 publier maintenant rend visible', r.j.news.some(n=>n.id===newsProgId));
  r = await call('PUT', '/api/polls/'+pollDraftId, { publishAt:Date.now()-1000, draft:false }, adminCookie);
  r = await call('GET', '/api/content', null, auteurCookie);
  check('v2.1 heure de publication passée = visible automatiquement', r.j.polls.some(x=>x.id===pollDraftId));
  // Photo d'événement adhérent -> validation admin
  r = await call('POST', '/api/events/'+ev210+'/photos', { title:'Photo Marie', imageBase64:png1, thumbBase64:png1 }, auteurCookie);
  check('v2.1 photo adhérent en attente de validation', r.status===200 && r.j.enAttente===true);
  const photoEvId = r.j.media.id;
  r = await call('GET', '/api/content', null, auteurCookie);
  let evVu = r.j.events.find(e=>e.id===ev210);
  check('v2.1 auteur voit sa photo en attente', evVu.photos.some(m=>m.id===photoEvId && m.status==='pending'));
  r = await call('POST', '/api/media/'+photoEvId+'/validate', {}, lectureCookie);
  check('v2.1 admin valide la photo d’événement', r.status===200 && r.j.media.status==='published');
  // Annonce urgente + expiration
  r = await call('POST', '/api/admin/urgent', { title:'Coupure d’eau', body:'Jeudi matin', level:'rouge', expiresAt:Date.now()+36e5 }, adminCookie);
  check('v2.1 annonce urgente créée', r.status===200 && r.j.urgent.level==='rouge');
  r = await call('GET', '/api/content', null, auteurCookie);
  check('v2.1 annonce urgente visible adhérent', !!r.j.urgent && r.j.urgent.title==='Coupure d’eau');
  getState().urgent.expiresAt = Date.now()-1000;
  r = await call('GET', '/api/content', null, auteurCookie);
  check('v2.1 annonce urgente expirée automatiquement', r.j.urgent===null);
  r = await call('POST', '/api/admin/urgent', { title:'Interdit', expiresAt:Date.now()+36e5 }, auteurCookie);
  check('v2.1 adhérent ne crée pas d’annonce urgente (403)', r.status===403);
  {
    const html210 = await (await fetch(base + '/')).text();
    check('v2.1 interface : Sondages, vue adhérent, sombre, carte, camembert',
      html210.includes('>Sondages</button>') && !html210.includes('>Disponibilités</button>') &&
      html210.includes('select-vue-simulee') && html210.includes('data-theme="sombre"') &&
      html210.includes('Plan du quartier de Beaulieu') && html210.includes('Horizon Provence') && html210.includes('Wave Island') && html210.includes('Maison du Lac') &&
      html210.includes('camembert-icone') && html210.includes('Intéressé') && html210.includes('v2.4.9') && html210.includes('Ajouter un enfant') && html210.includes('Femmes, hommes et enfants') &&
      html210.includes('Exporter les statistiques en PDF') && html210.includes('Exporter en PDF (') && html210.includes('Exporter cette liste en PDF') &&
      html210.includes('Classer par') && !html210.includes('En résumé') &&
      html210.includes('Relancer les') && html210.includes('Anniversaires du mois') && html210.includes('Cotisations à jour') && html210.includes('Cotisations à régler') && html210.includes('annee-cotisation'));
  }

  // ---- v2.4.2 : architecture cordée ----
  {
    const { migrerCordee } = require('../server.js');
    const avant = { members:[
      {id:'x',firstName:'Xavier',lastName:'Guilloz',email:'admin@test.fr',role:'superadmin',active:true},
      {id:'m',firstName:'Marielle',lastName:'Lafont',email:'mj.lafont@wanadoo.fr',role:'superadmin',active:true},
      {id:'g',firstName:'Gérald',lastName:'Jourand',email:'g@test.fr',role:'superadmin',active:true},
      {id:'a',firstName:'Karim',lastName:'B',email:'k@test.fr',role:'admin',active:true},
      {id:'s',firstName:'Sophie',lastName:'M',email:'s@test.fr',role:'adherent',active:true}],
      events:[{id:'e1'}], news:[{id:'n1'}], cotisations:{'2027':{x:{paye:true,montant:15}}} };
    const nbAvant=avant.members.length, cotisAvant=JSON.stringify(avant.cotisations);
    migrerCordee(avant);
    check('v2.4 migration : Xavier et Marielle Premier de cordée',
      avant.members[0].grade==='premier' && avant.members[1].grade==='premier');
    check('v2.4 migration : autre superadmin Compagnon, admin Admin, adhérent Adhérent',
      avant.members[2].grade==='compagnon' && avant.members[3].grade==='admin' && avant.members[4].grade==='adherent');
    check('v2.4 migration additive : membres et cotisations inchangés',
      avant.members.length===nbAvant && JSON.stringify(avant.cotisations)===cotisAvant &&
      avant.events[0].visibilite==='ouvert' && avant.etageSuperieur.actif===false);
  }
  r = await call('GET','/api/public');
  check('v2.4 vue visiteur publique sans compte', r.status===200 && Array.isArray(r.j.events) && Array.isArray(r.j.news));
  check('v2.4 visiteur : aucune donnée adhérent ni étage supérieur',
    !JSON.stringify(r.j).match(/etageSuperieur|demandeAdhesion|interests/));
  r = await call('POST','/api/events',{title:'Réunion privée cordée',date:'2027-04-01'},adminCookie);
  check('v2.4 événement nouveau privé par défaut', r.status===200 && r.j.event.visibilite==='prive');
  const evPrive=r.j.event.id;
  r = await call('GET','/api/public');
  check('v2.4 visiteur ne voit pas l’événement privé', !r.j.events.some(e=>e.id===evPrive));
  r = await call('PUT','/api/events/'+evPrive,{visibilite:'ouvert'},adminCookie);
  r = await call('GET','/api/public');
  check('v2.4 événement ouvert à tous visible du visiteur', r.j.events.some(e=>e.id===evPrive));
  r = await call('PUT','/api/admin/identite',{couleur1:'#112233',couleur2:'#445566',smileyAdmin:'⚽',newsletterPublique:false},adminCookie);
  check('v2.4 identité logo/couleurs/smiley par Premier de cordée',
    r.status===200 && r.j.association.couleur1==='#112233' && r.j.association.smileyAdmin==='⚽' && r.j.association.newsletterPublique===false);
  r = await call('POST','/api/admin/newsletter-publique',{publique:true},adminCookie);
  check('v2.4 newsletter repassée publique', r.status===200 && r.j.association.newsletterPublique===true);
  r = await call('POST','/api/adhesion',{firstName:'Nouveau',lastName:'Visiteur',email:'nouveau@test.fr',message:'Bonjour le comité'});
  check('v2.4 demande adhésion visiteur avec petit mot', r.status===200);
  const demande2=getState().members.find(m=>m.email==='nouveau@test.fr');
  check('v2.4 petit mot conservé sur la demande', !!demande2 && demande2.messageAdhesion==='Bonjour le comité');
  r = await call('GET','/api/content',null,adminCookie);
  check('v2.4 badge demandes pour responsable admissions', r.j.demandesAdhesion>=1 && r.j.me.grade==='premier');
  r = await call('PUT','/api/admin/members/'+demande2.id+'/grade',{grade:'admin',postes:['admissions','secretaire'],droitsAdmin:{publier:true,admissions:true}},adminCookie);
  check('v2.4 grade/postes/droits attribués par Premier',
    r.status===200 && r.j.member.grade==='admin' && r.j.member.postes.includes('admissions') && r.j.member.droitsAdmin.publier===true);
  r = await call('PUT','/api/admin/members/'+getState().members[0].id+'/grade',{grade:'adherent'},adminCookie);
  check('v2.4 root non rétrogradable', r.status===400);
  r = await call('GET','/api/admin/utilisation',null,adminCookie);
  check('v2.4 utilisation visible du compte principal', r.status===200);
  {
    const html24 = await (await fetch(base + '/')).text();
    check('v2.4 interface cordée, visiteur, QR pour tous',
      html24.includes('Premier de cordée') && html24.includes('Compagnon de cordée') &&
      html24.includes('Déjà inscrit ? Saisissez votre adresse mail') &&
      html24.includes('Demander à adhérer '+"'+dAu()+'") && html24.includes('carteQr') &&
      html24.includes('Responsable des admissions') && !html24.includes('btn-presentation'));
  }


  // ---- v2.4.2 : grade unique, Compagnon enregistré, anciens titres retirés ----
  r = await call('POST','/api/admin/members',{firstName:'Gerald',lastName:'Test',email:'gerald.cordee@test.fr',grade:'compagnon'},adminCookie);
  check('v2.4.2 création directe en Compagnon de cordée', r.status===200 && r.j.member.grade==='compagnon' && r.j.member.role===undefined);
  const geraldId=r.j.member.id;
  r = await call('PUT','/api/admin/members/'+geraldId,{firstName:'Gerald',grade:'adherent'},adminCookie);
  check('v2.4.2 fiche : passage Adhérent enregistré', r.status===200 && r.j.member.grade==='adherent');
  r = await call('PUT','/api/admin/members/'+geraldId,{grade:'compagnon',postes:['secretaire']},adminCookie);
  check('v2.4.2 fiche : Compagnon de cordée enregistré (grade + poste)',
    r.status===200 && r.j.member.grade==='compagnon' && r.j.member.postes.includes('secretaire') &&
    getState().members.find(m=>m.id===geraldId).grade==='compagnon');
  r = await call('GET','/api/admin/members',null,adminCookie);
  check('v2.4.2 liste : badge grade Compagnon, aucun ancien titre exposé',
    r.j.members.some(m=>m.id===geraldId && m.grade==='compagnon') &&
    !JSON.stringify(r.j).match(/super ?adh|superadmin|super admin/i));
  r = await call('GET','/api/admin/stats',null,adminCookie);
  check('v2.4.2 statistiques par grade cordée',
    r.status===200 && r.j.compagnonsDeCordee>=1 && r.j.premiersDeCordee>=1 && r.j.superAdministrateurs===undefined);
  r = await call('PUT','/api/admin/identite',{smileyAdmin:'🦉'},adminCookie);
  check('v2.4.2 smiley admin libre dans la grande liste', r.status===200 && r.j.association.smileyAdmin==='🦉');
  r = await call('PUT','/api/admin/identite',{smileyAdmin:'pas un smiley'},adminCookie);
  check('v2.4.2 smiley admin texte refusé', r.status===400);
  r = await call('PUT','/api/admin/identite',{smileyAdmin:'🧩'},adminCookie);
  {
    const html241 = await (await fetch(base + '/')).text();
    check('v2.4.2 interface : grade unique, Compagnon proposé, filtre grade, grand choix smileys',
      html241.includes("optionsGrade(m.grade)") && html241.includes('★ Compagnon de cordée') &&
      html241.includes('filtre-grade') && html241.includes('id-smiley-picker') &&
      html241.includes('monterPicker(zoneSmiley') && html241.includes('v2.4.9'));
    check('v2.4.2 interface : aucun ancien titre visible',
      !/Super admin|super administrateur|super adhérent|m-role|-role\\'/.test(html241));
    check('v2.4.7 interface : smiley suit la dénomination, générique',
      html241.includes("Smiley actuel '+dDu()+'") && html241.includes("badge smiley '+dDu()+'") &&
      !/Smiley actuel du (club|comité)|badge smiley du (club|comité)/i.test(html241));
  }

  // ---- v2.4.2 : vues simulées root seul, restreintes côté serveur ----
  {
    const sim=(vue)=>({'x-vue-simulee':vue});
    r = await call('GET','/api/content',null,adminCookie);
    check('v2.4.2 root réel : sélecteur autorisé, pas de simulation', r.j.peutSimulerVues===true && r.j.vueSimulee===null && r.j.me.estPrincipal===true);
    for (const vue of ['premier','compagnon','adherent','visiteur']) {
      r = await call('GET','/api/content',null,adminCookie,sim(vue));
      check('v2.4.2 root simule la vue '+vue, r.status===200 && r.j.vueSimulee===vue && r.j.me.grade===vue && r.j.me.estPrincipal===false && r.j.peutSimulerVues===true);
      r = await call('GET','/api/admin/utilisation',null,adminCookie,sim(vue));
      check('v2.4.2 utilisation invisible en vue '+vue+' (403)', r.status===403);
    }
    r = await call('GET','/api/admin/members',null,adminCookie,sim('adherent'));
    check('v2.4.2 vue Adhérent : liste adhérents refusée (403)', r.status===403);
    r = await call('POST','/api/events',{title:'Interdit simulé'},adminCookie,sim('adherent'));
    check('v2.4.2 vue Adhérent : publication refusée (403)', r.status===403);
    r = await call('GET','/api/admin/members',null,adminCookie,sim('compagnon'));
    check('v2.4.2 vue Compagnon : liste adhérents autorisée', r.status===200);
    r = await call('PUT','/api/admin/identite',{smileyAdmin:'🧩'},adminCookie,sim('compagnon'));
    check('v2.4.2 vue Compagnon : identité réservée Premier (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{smileyAdmin:'🧩'},adminCookie,sim('premier'));
    check('v2.4.2 vue Premier : identité autorisée', r.status===200);
    r = await call('GET','/api/content',null,adminCookie,sim('visiteur'));
    check('v2.4.2 vue Visiteur : aucun privé, aucune proposition/question/sondage',
      r.j.proposals.length===0 && r.j.questions.length===0 && r.j.polls.length===0 &&
      r.j.events.every(e=>e.visibilite==='ouvert') && r.j.news.every(n=>n.visibilite==='ouvert') &&
      r.j.demandesAdhesion===0 && !JSON.stringify(r.j).includes('etageSuperieur'));
    r = await call('POST','/api/proposals',{title:'Interdit visiteur'},adminCookie,sim('visiteur'));
    check('v2.4.2 vue Visiteur : action connectée refusée (403)', r.status===403);
    // Non-root (Gérald, Compagnon) : refus serveur, aucun sélecteur
    r = await call('POST','/api/admin/members/'+geraldId+'/invite',{},adminCookie);
    const geraldInvite=tokenOf(r.j.link);
    r = await call('POST','/api/auth/redeem',{token:geraldInvite});
    const geraldCookie=r.setCookie.split(';')[0];
    check('v2.4.2 Compagnon connecté sans sélecteur de vues', r.status===200 && r.j.member.grade==='compagnon');
    r = await call('GET','/api/content',null,geraldCookie);
    check('v2.4.2 non-root : peutSimulerVues faux', r.j.peutSimulerVues===false && r.j.vueSimulee===null);
    r = await call('GET','/api/content',null,geraldCookie,sim('adherent'));
    check('v2.4.2 non-root : simulation refusée côté serveur (403)', r.status===403);
    r = await call('GET','/api/me',null,geraldCookie,sim('visiteur'));
    check('v2.4.2 non-root : simulation refusée sur /api/me (403)', r.status===403);
    // Compte réel inchangé après simulations
    const rootReel=getState().members[0];
    check('v2.4.2 compte root réel inchangé (Premier, email intact)',
      rootReel.grade==='premier' && rootReel.email==='admin@test.fr');
    r = await call('GET','/api/admin/utilisation',null,adminCookie);
    check('v2.4.2 retour root : utilisation de nouveau visible', r.status===200);
    const html242 = await (await fetch(base + '/')).text();
    check('v2.4.2 interface : sélecteur 4 vues + retour root, anciennes vues retirées',
      html242.includes('select-vue-simulee') && html242.includes('Vue Premier de cordée') &&
      html242.includes('Vue Compagnon de cordée') && html242.includes('Vue Adhérent') &&
      html242.includes('Vue Visiteur') && html242.includes('btn-retour-root') &&
      !html242.includes('btn-vue-adherent') && !html242.includes('vos actions restent'));
  }


  // ---- v2.4.3 : carte identité dans Infos, suppression logo -> Nouici ----
  {
    const sim=(vue)=>({'x-vue-simulee':vue});
    r = await call('GET','/api/public');
    check('v2.4.3 logo CHB conservé par défaut', r.j.association.logoMode==='chb' && r.j.association.logoUrl==='/logo-chb.png');
    r = await call('PUT','/api/admin/identite',{supprimerLogo:true},adminCookie,sim('compagnon'));
    check('v2.4.3 Compagnon : identité refusée côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{supprimerLogo:true},adminCookie,sim('adherent'));
    check('v2.4.3 Adhérent : identité refusée côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{supprimerLogo:true},adminCookie,sim('visiteur'));
    check('v2.4.3 Visiteur : identité refusée côté serveur (403)', r.status===403);
    const png1='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=';
    r = await call('PUT','/api/admin/identite',{logoData:png1},adminCookie,sim('premier'));
    check('v2.4.3 Premier : logo personnalisé enregistré', r.status===200 && r.j.association.logoMode==='perso' && r.j.association.logoUrl==='/api/logo-association');
    r = await call('PUT','/api/admin/identite',{supprimerLogo:true},adminCookie,sim('premier'));
    check('v2.4.3 suppression logo : repli Nouici bleu et blanc, jamais vide',
      r.status===200 && r.j.association.logoMode==='nouici' && r.j.association.logoUrl==='/logo-nouici-bleu-blanc.png' && getState().association.logoData===null);
    r = await call('GET','/api/public');
    check('v2.4.3 visiteur voit le logo Nouici par défaut après suppression', r.j.association.logoUrl==='/logo-nouici-bleu-blanc.png');
    const logoDefaut = await fetch(base + '/logo-nouici-bleu-blanc.png');
    check('v2.4.3 fichier logo Nouici bleu et blanc servi', logoDefaut.status===200 && (logoDefaut.headers.get('content-type')||'').includes('image/png'));
    r = await call('PUT','/api/admin/identite',{logoMode:'chb'},adminCookie);
    check('v2.4.3 Premier/root : logo du CHB remis', r.status===200 && r.j.association.logoMode==='chb' && r.j.association.logoUrl==='/logo-chb.png');
    const html243 = await (await fetch(base + '/')).text();
    const posInfos = html243.indexOf("onglet-infos");
    const posCarte = html243.indexOf('carteIdentite()');
    check('v2.4.3 interface : carte identité dans Infos, Premier seulement, suppression Nouici',
      html243.includes('function carteIdentite()') && html243.includes("DATA.me.grade!=='premier'") &&
      html243.includes('btn-logo-supprimer') && html243.includes('logo Nouici bleu et blanc s’affiche par défaut') &&
      posCarte > posInfos);
  }

  // ---- v2.4.4 : bouton identité visuelle, panneau fermé par défaut ----
  {
    const html244 = await (await fetch(base + '/')).text();
    check('v2.4.4 interface : bouton Modifier l’identité visuelle, panneau fermé par défaut',
      html244.includes('btn-identite-ouvrir') && html244.includes('Modifier l’identité visuelle') &&
      html244.includes('PANNEAU_IDENTITE_OUVERT=false') &&
      html244.includes('panneau-identite') &&
      !html244.includes('<details class="formulaire" open><summary>🎨 Logo et couleurs'));
    check('v2.4.4 interface : ouverture au clic et bouton Refermer',
      html244.includes('PANNEAU_IDENTITE_OUVERT=!PANNEAU_IDENTITE_OUVERT;rendre()') &&
      html244.includes('btn-identite-fermer') && html244.includes('PANNEAU_IDENTITE_OUVERT=false;rendre()'));
    check('v2.4.4 interface : bouton et panneau réservés au Premier de cordée',
      html244.includes("function carteIdentite(){\n  if(!DATA||!DATA.me||DATA.me.grade!=='premier')return '';") &&
      html244.includes('v2.4.9'));
    const sim=(vue)=>({'x-vue-simulee':vue});
    r = await call('PUT','/api/admin/identite',{couleur1:'#000000'},adminCookie,sim('compagnon'));
    check('v2.4.4 Compagnon : identité toujours refusée côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{couleur1:'#000000'},adminCookie,sim('adherent'));
    check('v2.4.4 Adhérent : identité toujours refusée côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{couleur1:'#000000'},adminCookie,sim('visiteur'));
    check('v2.4.4 Visiteur : identité toujours refusée côté serveur (403)', r.status===403);
  }

  // ---- v2.4.5 : aperçu couleurs, fonds identité, émojis façon WhatsApp ----
  {
    const html245 = await (await fetch(base + '/')).text();
    const mEmoji = html245.match(/var ICONES_TXT=`([\s\S]*?)`;/);
    const lignesEmoji = mEmoji ? mEmoji[1].trim().split('\n') : [];
    const catsEmoji = {};
    lignesEmoji.forEach(l=>{const c=l.split('|')[2];catsEmoji[c]=(catsEmoji[c]||0)+1});
    check('v2.4.5 émojis : 2 098 émojis, 9 catégories façon WhatsApp',
      lignesEmoji.length===2098 && Object.keys(catsEmoji).length===9 &&
      html245.includes('Visages & émotions') && html245.includes('Personnes & gestes') &&
      html245.includes('Drapeaux') && html245.includes('2 098 émojis'));
    check('v2.4.5 émojis : gestes et drapeaux cherchables en français',
      lignesEmoji.some(l=>l.startsWith('👍|')) && lignesEmoji.some(l=>l.includes('drapeau : France')) &&
      lignesEmoji.some(l=>l.includes('main')) && lignesEmoji.some(l=>l.startsWith('🇫🇷|')));
    check('v2.4.5 interface : aperçu couleurs en direct dans le panneau identité',
      html245.includes('apercu-identite') && html245.includes('Aperçu en direct') &&
      html245.includes('apercu-pastille1') && html245.includes("champ.oninput") &&
      html245.includes('refermer sans enregistrer rétablit les couleurs actuelles'));
    check('v2.4.5 interface : deux couleurs = fonds de toute l’application',
      html245.includes('background:var(--id-fond)') &&
      html245.includes('linear-gradient(135deg,var(--id1-fonce),var(--id2-fonce)') &&
      html245.includes('nav button.actif{background:var(--id-fond2)') &&
      html245.includes('.btn{background:var(--id1-fonce)') &&
      html245.includes('body[data-theme="sombre"]{background:var(--id-fond-sombre)'));
    check('v2.4.5 interface : contraste calculé au moins 4,5 avec le blanc',
      html245.includes('function foncerPourBlanc') && html245.includes('contraste(c,[255,255,255])<4.5') &&
      html245.includes('function appliquerIdentite'));
    r = await call('PUT','/api/admin/identite',{smileyAdmin:'🇫🇷'},adminCookie);
    check('v2.4.5 smiley drapeau accepté par le serveur', r.status===200 && r.j.association.smileyAdmin==='🇫🇷');
    r = await call('PUT','/api/admin/identite',{smileyAdmin:'🧩',couleur1:'#ffcc00',couleur2:'#00ccff'},adminCookie);
    check('v2.4.5 couleurs claires enregistrées par Premier de cordée',
      r.status===200 && r.j.association.couleur1==='#ffcc00' && r.j.association.couleur2==='#00ccff');
    const sim245=(vue)=>({'x-vue-simulee':vue});
    r = await call('PUT','/api/admin/identite',{couleur1:'#000000'},adminCookie,sim245('compagnon'));
    check('v2.4.5 Compagnon : couleurs toujours refusées côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{couleur1:'#000000'},adminCookie,sim245('visiteur'));
    check('v2.4.5 Visiteur : couleurs toujours refusées côté serveur (403)', r.status===403);
    check('v2.4.7 interface : sélecteurs couleur grandes pastilles visibles sur mobile Android',
      html245.includes('input[type=color]{-webkit-appearance:none;appearance:none;height:60px') &&
      html245.includes('input[type=color]::-webkit-color-swatch') &&
      html245.includes('pastille-couleur1') && html245.includes('touchez la grande pastille pour changer'));
    check('v2.4.7 interface : grille émojis contenue, séquences longues réduites, mobile 5 colonnes',
      html245.includes('grid-template-columns:repeat(5,minmax(0,1fr))') &&
      html245.includes('.picker-grille button.longue{font-size:19px}') &&
      html245.includes('.picker-grille button.tres-longue{font-size:15px}') &&
      html245.includes('overflow-x:hidden') && html245.includes('tres-longue'));
    check('v2.4.7 interface : bouton identité net, onglets opaques sans superposition',
      html245.includes('#btn-identite-ouvrir{position:relative;z-index:1;background:linear-gradient') &&
      html245.includes('nav{position:sticky;top:0;z-index:30;background:#fff') &&
      html245.includes('PANNEAU_IDENTITE_OUVERT=false'));
  }


  // ---- v2.4.7 : dénomination configurable, défaut association ----
  {
    const cas = [
      ['association',"l’association","de l’association","à l’association"],
      ['club','le club','du club','au club'],
      ['comité','le comité','du comité','au comité'],
      ['amicale',"l’amicale","de l’amicale","à l’amicale"],
      ['collectif','le collectif','du collectif','au collectif'],
      ['école',"l’école","de l’école","à l’école"],
      ['troupe','la troupe','de la troupe','à la troupe'],
    ];
    for (const [mot,le,de,a] of cas) {
      const f = formesDenomination({mot,article:'auto'});
      check('v2.4.7 formes '+mot+' : '+le+' / '+de+' / '+a,
        f.le===le && f.de===de && f.a===a && f.des==='des '+mot+'s' && f.aux==='aux '+mot+'s' && !f.le.includes("l’comité"));
    }
    check('v2.4.7 article manuel le/la en secours',
      formesDenomination({mot:'xylo',article:'la'}).de==='de la xylo' &&
      formesDenomination({mot:'xylo',article:'le'}).a==='au xylo');
    check('v2.4.7 dénomination invalide refusée par le nettoyage',
      cleanDenomination({mot:'<script>'})===null && cleanDenomination({mot:'a'})===null &&
      cleanDenomination({mot:'club'})!==null);
    r = await call('GET','/api/public');
    check('v2.4.7 défaut générique association (même pour le comité)',
      r.j.association.denomination.mot==='association' &&
      r.j.association.denomination.de==="de l’association" &&
      r.j.association.denomination.le==="l’association");
    r = await call('GET','/api/config');
    check('v2.4.7 config expose la dénomination par défaut association',
      r.j.denomination && r.j.denomination.mot==='association');
    const sim247=(vue)=>({'x-vue-simulee':vue});
    r = await call('PUT','/api/admin/identite',{denomination:{mot:'club',article:'auto'}},adminCookie,sim247('compagnon'));
    check('v2.4.7 Compagnon : dénomination refusée côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{denomination:{mot:'club',article:'auto'}},adminCookie,sim247('adherent'));
    check('v2.4.7 Adhérent : dénomination refusée côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{denomination:{mot:'club',article:'auto'}},adminCookie,sim247('visiteur'));
    check('v2.4.7 Visiteur : dénomination refusée côté serveur (403)', r.status===403);
    r = await call('PUT','/api/admin/identite',{denomination:{mot:'<b>club</b>',article:'auto'}},adminCookie);
    check('v2.4.7 Premier : dénomination invalide refusée (400)', r.status===400);
    r = await call('PUT','/api/admin/identite',{denomination:{mot:'comité',article:'auto'}},adminCookie);
    check('v2.4.7 Premier : dénomination comité enregistrée, formes du/au',
      r.status===200 && r.j.association.denomination.mot==='comité' &&
      r.j.association.denomination.de==='du comité' && r.j.association.denomination.a==='au comité' &&
      getState().association.denomination.mot==='comité');
    r = await call('PUT','/api/admin/identite',{denomination:{mot:'amicale',article:'auto'}},adminCookie,sim247('premier'));
    check('v2.4.7 Premier : dénomination amicale, formes de l’/à l’',
      r.status===200 && r.j.association.denomination.de==="de l’amicale" &&
      r.j.association.denomination.a==="à l’amicale");
    r = await call('PUT','/api/admin/identite',{denomination:{mot:'association',article:'auto'}},adminCookie);
    check('v2.4.7 retour au défaut association', r.status===200 && r.j.association.denomination.mot==='association');
    const html247 = await (await fetch(base + '/')).text();
    check('v2.4.7 interface : champ dénomination, article, aperçu en direct',
      html247.includes('id-denomination') && html247.includes('id-denomination-article') &&
      html247.includes('id-denomination-apercu') && html247.includes('majApercuDenom') &&
      html247.includes('Automatique (recommandé)'));
    check('v2.4.7 interface : textes génériques branchés sur la dénomination',
      html247.includes("Infos '+dDu()+'") && html247.includes("Écrire '+dAu()+'") &&
      html247.includes("Partagez '+dLe()+'") && html247.includes('data-denom="le">l’association') &&
      html247.includes('function formesDenomination') && html247.includes('appliquerDenominationStatique'));
  }

  // ---- v2.4.8 : smiley Admin par défaut 😀 ----
  {
    const etatMig=(association)=>({members:[],events:[],news:[],association});
    let st=etatMig({smileyAdmin:'🧩'}); migrerCordee(st);
    check('v2.4.8 migration : ancien défaut 🧩 remplacé par 😀', st.association.smileyAdmin==='😀' && SMILEY_ADMIN_DEFAUT==='😀');
    st=etatMig({smileyAdmin:'🌊'}); migrerCordee(st);
    check('v2.4.8 migration : ancien défaut 🌊 remplacé par 😀', st.association.smileyAdmin==='😀');
    st=etatMig({}); migrerCordee(st);
    check('v2.4.8 migration : absence de smiley, défaut 😀', st.association.smileyAdmin==='😀');
    st=etatMig({smileyAdmin:'⚽'}); migrerCordee(st);
    check('v2.4.8 migration : smiley déjà choisi ⚽ conservé, pas écrasé', st.association.smileyAdmin==='⚽');
    st=etatMig({smileyAdmin:'🧩',smileyAdminChoisi:true}); migrerCordee(st);
    check('v2.4.8 migration : choix explicite ultérieur de 🧩 respecté', st.association.smileyAdmin==='🧩');
    r = await call('PUT','/api/admin/identite',{smileyAdmin:'😀'},adminCookie);
    check('v2.4.8 Premier : smiley 😀 enregistrable dans le grand choix', r.status===200 && r.j.association.smileyAdmin==='😀');
    r = await call('GET','/api/public');
    check('v2.4.8 public : smiley Admin 😀 exposé, affiché après le nom des Admins', r.j.association.smileyAdmin==='😀');
    const html248 = await (await fetch(base + '/')).text();
    check('v2.4.8 interface : défaut 😀 et bouton Smiley par défaut 😀',
      html248.includes("'😀 Smiley par défaut'") && html248.includes("||'😀'}") && html248.includes('v2.4.9'));
  }

  // ---- v2.4.9 : logo lourd, format refusé, erreurs précises ----
  {
    // Logo de 300 Ko : corps JSON ~400 Ko, au-dessus de l'ancienne limite
    // globale de 200 Ko qui provoquait « Erreur, réessayez » en ligne.
    const grosPng='data:image/png;base64,'+Buffer.alloc(300000,7).toString('base64');
    r = await call('PUT','/api/admin/identite',{logoData:grosPng},adminCookie);
    check('v2.4.9 logo de 300 Ko accepté (plus étranglé par la limite 200 Ko)',
      r.status===200 && r.j.association.logoMode==='perso' && getState().association.logoData===grosPng);
    const avant={...getState().association};
    r = await call('PUT','/api/admin/identite',{couleur1:'#123456',logoData:'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4='},adminCookie);
    check('v2.4.9 format SVG refusé avec message précis, rien enregistré',
      r.status===400 && /Format de logo non accepté/.test(r.j.error) && /PNG, JPEG, WebP ou GIF/.test(r.j.error)
      && getState().association.couleur1===avant.couleur1 && getState().association.logoData===avant.logoData);
    r = await call('PUT','/api/admin/identite',{logoData:'data:application/pdf;base64,JVBERi0='},adminCookie);
    check('v2.4.9 PDF refusé comme logo, message précis',
      r.status===400 && /Format de logo non accepté/.test(r.j.error));
    const tropPng='data:image/png;base64,'+Buffer.alloc(600000,9).toString('base64');
    r = await call('PUT','/api/admin/identite',{logoData:tropPng},adminCookie);
    check('v2.4.9 logo de 600 Ko refusé 413 avec taille et maximum',
      r.status===413 && /trop lourd/.test(r.j.error) && /600 Ko/.test(r.j.error) && /500 Ko/.test(r.j.error)
      && getState().association.logoData===avant.logoData);
    r = await call('PUT','/api/admin/identite',{logoMode:'chb'},adminCookie);
    check('v2.4.9 logo du CHB remis après les refus', r.status===200 && r.j.association.logoMode==='chb');
    const html249 = await (await fetch(base + '/')).text();
    check('v2.4.9 interface : réduction logo navigateur, erreurs précises, plus de générique',
      html249.includes('async function preparerLogo') && html249.includes('réduite automatiquement')
      && html249.includes('msgErreur') && !html249.includes('Erreur, réessayez')
      && html249.includes('v2.4.9'));
  }

  console.log('\nRésultat : ' + ok + ' vérifications réussies, ' + ko + ' échec(s).');
  srv.close(); try { fs.unlinkSync(process.env.DATA_FILE); } catch {} try { fs.unlinkSync(process.env.DATA_FILE.replace(/\.json$/,'')+'-media.json'); } catch {}
  process.exit(ko ? 1 : 0);
})().catch(e => { console.error('Erreur tests :', e); process.exit(1); });
