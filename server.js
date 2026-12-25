'use strict';
/* Comité de Beaulieu — application collaborative v2.4.2
   v2.4.2 : vues simulées root seul (Premier / Compagnon de cordée,
   Adhérent, Visiteur), restreintes côté serveur, retour root évident.
   v2.4.1 : libellés cordée partout, grade unique dans les fiches (Compagnon de cordée proposé et enregistré), anciens titres retirés de l'interface.
   v2.4.0 : architecture cordée (24 décembre 2026) — Premier de cordée
   (étoile or), Compagnon de cordée (étoile argent), Admin (smiley de
   l’association, droits cochés), Adhérent, Visiteur public (Infos, Calendrier
   non privé, Newsletter publique réglable) ; postes admissions /
   secrétaire / trésorier ; logo et deux couleurs d'identité ; QR code
   pour tout le monde vers la vue Visiteur ; événements et infos privés
   par défaut. Migration additive : aucun compte écrasé. Étage supérieur
   éventuel créé en dessous, caché, déblocable côté serveur seulement.
   v2.3.0 :
   v2.3.0 : statistiques allégées (plus de gros carrés en haut, seuls les
   graphiques animés restent), Hommes/Femmes/Enfants sur une ligne,
   pyramide segmentée hommes et garçons à gauche, femmes et filles à
   droite, enfants en vert ; export PDF des statistiques et de la liste
   des adhérents, triable par nom, résidence ou commission, avec filtres
   déroulants résidence et commission (une seule à la fois), le PDF ne
   contenant que la partie affichée ; onglet Cotisations par année
   (2027, 2028, … sans limite), payé ou non avec la date de paiement,
   listes « à jour » et « à régler », chacune exportable en PDF ;
   export PDF visuel des statistiques dans le style choisi à l'écran
   (pictogrammes, camemberts ou barres), en plus du PDF brut concis.
   v2.2.0 : enfants rattachés à un adhérent (bouton « Ajouter un enfant »
   sur chaque fiche, quelle que soit l'adhésion : la famille ne compte que
   les adultes, un adhérent personne 15 € peut rattacher son enfant sans
   cotisation ni compte ; statistiques Hommes / Femmes / Enfants quel que
   soit le sexe de l'enfant, pyramide des âges, propriétaire/locataire
   sans objet pour les enfants).
   v2.1.0 : onglet Sondages ; publication programmée/brouillon (infos,
   calendrier, newsletter/photos, sondages) ; animations date début/fin,
   intéressé/peut-être/pas intéressé + rappel push la veille ; photos
   d'événement envoyées par les adhérents, validées par les admins ;
   annonce urgente épinglée à expiration ; carte schématique du quartier ;
   mode sombre et gros caractères (côté appareil) ; vue adhérent.
   v2.0.0 : newsletter PDF et photos d'événements, vignettes et plein
   écran, publication/suppression par les administrateurs ; photo jointe
   à un message au comité (onglet Questions) pour signaler un problème,
   visible par l'auteur et les administrateurs ; chaque message/photo
   Questions/signalements prévient les administrateurs par push et/ou
   mail Brevo selon les cases de leur fiche ; commissions multiples
   auto-construites comme les résidences ; rôles adhérent / admin
   (réception et lecture seule) / super admin (tout) ; fichiers
   stockés séparément dans Neon (table app_media) ou en local.
   v1.3.0 : notifications ciblées (tous / résidence / admins / adhérents),
   ouverture au bon onglet au toucher, suppression des notifications
   envoyées, réabonnement push automatique, statistiques illustrées
   (camemberts, pictogrammes, pyramide des âges), fiches enrichies
   (sexe, naissance, propriétaire/locataire), membres sans email ni
   téléphone rattachés à un référent, thèmes visuels d'événements.
   v1.2.0 : notifications push + rappels, email automatique Brevo/Resend,
   réveil anti-endormissement, fiches modifiables, résidences en liste
   auto-construite, adhésions famille (référent unique à 20 €).
   Connexion sans mot de passe (lien magique), rôles admin/adhérent.
   Base : Neon Postgres gratuit permanent via DATABASE_URL (recommandé).
   Sans DATABASE_URL : fichier JSON local (développement/tests uniquement,
   les données sont perdues à chaque redéploiement sur Render gratuit). */
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const webpush = require('web-push');
const QRCode = require('qrcode');

const PORT = process.env.PORT || 3000;
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'xavier.guilloz@gmail.com').toLowerCase();
const ADMIN_NAME = process.env.ADMIN_NAME || 'Xavier Guilloz';
const APP_URL = (process.env.APP_URL || '').replace(/\/$/, '');
const CONTACT_EMAIL = process.env.CONTACT_EMAIL || 'comitehabitantsbeaulieu@outlook.fr';
const FACEBOOK_URL = process.env.FACEBOOK_URL || 'https://www.facebook.com/search/top?q=' + encodeURIComponent('Comité des Habitants Monteux le lac');
const DATA_FILE = process.env.DATA_FILE || path.join(__dirname, 'data.json');
const SESSION_DAYS = 180;
const INVITE_DAYS = 7;
const LOGIN_MINUTES = 15;
const VERSION = '2.4.9';

const id = () => crypto.randomUUID();
const now = () => Date.now();
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const clean = (s, max = 500) => String(s == null ? '' : s).trim().slice(0, max);
const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
/* ---------- v1.3.0 : fiches enrichies, thèmes d'événements ---------- */
const cleanSexe = (v) => (v === 'F' || v === 'H' || v === 'A') ? v : '';
const cleanTenure = (v) => (v === 'proprietaire' || v === 'locataire') ? v : '';
const cleanBirthDate = (v) => {
  const d = clean(v, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return '';
  const t = Date.parse(d + 'T00:00:00Z');
  return (isNaN(t) || t > now() || t < Date.parse('1900-01-01')) ? '' : d;
};
const EVENT_THEMES = ['petanque','vide-grenier','fete','noel','reunion','sport','musique','nature','enfants','marche','atelier','repas','cinema','solidarite','autre'];
const cleanTheme = (v) => EVENT_THEMES.includes(clean(v, 40)) ? clean(v, 40) : 'autre';
// v1.4.0 : icône d'événement choisie dans la bibliothèque (émoji en texte).
// '' = icône du thème. Tout ce qui n'est pas un émoji est rejeté.
/* ---------- v2.1.0 : publication programmée / brouillon ----------
   publishAt = horodatage ms de publication (null = immédiat), draft = true
   = brouillon sans date. Invisible pour les non-super-admins avant l'heure,
   visible automatiquement ensuite (filtre à la lecture, aucun redémarrage). */
function cleanPublishAt(v){
  if(v===undefined||v===null||v==='')return null;
  const n=typeof v==='number'?v:Date.parse(v);
  return isNaN(n)?null:Math.round(n);
}
const estPublie=(x)=>!x.draft&&(!x.publishAt||x.publishAt<=now());
const cleanDateJour=(v)=>{const d=clean(v,10);return /^\d{4}-\d{2}-\d{2}$/.test(d)?d:'';};
const cleanIcone = (v) => {
  const t = String(v == null ? '' : v).trim();
  if (!t || t.length > 16) return '';
  return /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f\u{E0020}-\u{E007E}#*0-9]+$/u.test(t) ? t : '';
};

/* ---------- v2.0.0 : newsletter PDF + photos ----------
   Les fichiers ne sont PAS dans le JSON d'état (réécrit à chaque sauvegarde)
   ni sur le disque Render (éphémère) : table Neon séparée app_media avec
   colonne BYTEA, métadonnées en mémoire, contenu lu à la demande.
   En local, fichier JSON séparé à côté de data.json.
   Limites pensées pour Neon gratuit (1 Go, 5 Go de transfert/mois) et
   Render gratuit : PDF 8 Mo, image 5 Mo après compression côté téléphone,
   vignette 300 Ko, total 200 Mo, 500 fichiers. */
const MEDIA_LIMITS = { pdfMax: 8*1024*1024, imageMax: 5*1024*1024, thumbMax: 300*1024, totalMax: 200*1024*1024, countMax: 500, signalementsParMembre: 30 };
const MEDIA_FILE = process.env.MEDIA_FILE || DATA_FILE.replace(/\.json$/i, '') + '-media.json';
let mediaItems = [];          // métadonnées uniquement
let mediaLocal = new Map();   // id -> {data:Buffer, thumb:Buffer|null} (local seulement)
function detectMime(buf) {
  if (!buf || buf.length < 12) return null;
  if (buf.subarray(0,5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (buf[0]===0xff && buf[1]===0xd8 && buf[2]===0xff) return 'image/jpeg';
  if (buf.subarray(0,8).equals(Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))) return 'image/png';
  if (buf.subarray(0,4).toString('latin1')==='RIFF' && buf.subarray(8,12).toString('latin1')==='WEBP') return 'image/webp';
  if (['GIF87a','GIF89a'].includes(buf.subarray(0,6).toString('latin1'))) return 'image/gif';
  return null;
}
function decodeBase64(v, maxBytes) {
  const t = String(v == null ? '' : v).replace(/^data:[^;]+;base64,/, '').trim();
  if (!t || t.length > Math.ceil(maxBytes*4/3)+8 || !/^[A-Za-z0-9+/=]+$/.test(t)) return null;
  const buf = Buffer.from(t, 'base64');
  return (buf.length && buf.length <= maxBytes) ? buf : null;
}
function publicMedia(m) {
  return { id:m.id, kind:m.kind, title:m.title, description:m.description, filename:m.filename,
    mime:m.mime, size:m.size, hasThumb:!!m.hasThumb, createdAt:m.createdAt,
    visibility:m.visibility||'public', questionId:m.questionId||null, commentId:m.commentId||null,
    eventId:m.eventId||null, status:m.status||'published', publishAt:m.publishAt||null, draft:!!m.draft,
    authorId:m.authorId||null, authorName:m.authorId?memberName(m.authorId):undefined };
}
// Galerie/newsletter : tous les connectés. Photo de signalement : auteur + admins seulement.
function canSeeMedia(member, m) {
  if(estSuperAdmin(member))return true;
  if((m.visibility||'public') !== 'public') return estAdminRole(member) || m.authorId === member.id;
  if(!estPublie(m)) return false;
  if((m.status||'published')==='pending') return estAdminRole(member) || m.authorId === member.id;
  return true;
}
function mediaUsage() { return mediaItems.reduce((a,m)=>a+m.size+(m.thumbSize||0),0); }
async function persistMediaLocal() {
  if (pgPool) return;
  const rows = mediaItems.map(m => ({ ...m, data: mediaLocal.get(m.id).data.toString('base64'),
    thumb: mediaLocal.get(m.id).thumb ? mediaLocal.get(m.id).thumb.toString('base64') : null }));
  fs.writeFileSync(MEDIA_FILE, JSON.stringify(rows));
}
async function loadMedia() {
  if (pgPool) {
    await pgPool.query(`CREATE TABLE IF NOT EXISTS app_media (
      id TEXT PRIMARY KEY, kind TEXT NOT NULL, title TEXT NOT NULL, description TEXT NOT NULL DEFAULT '',
      filename TEXT NOT NULL DEFAULT '', mime TEXT NOT NULL, size INT NOT NULL, thumb_size INT NOT NULL DEFAULT 0,
      author_id TEXT, created_at BIGINT NOT NULL, data BYTEA NOT NULL, thumb BYTEA,
      visibility TEXT NOT NULL DEFAULT 'public', question_id TEXT, comment_id TEXT)`);
    await pgPool.query("ALTER TABLE app_media ADD COLUMN IF NOT EXISTS visibility TEXT NOT NULL DEFAULT 'public'");
    await pgPool.query('ALTER TABLE app_media ADD COLUMN IF NOT EXISTS question_id TEXT');
    await pgPool.query('ALTER TABLE app_media ADD COLUMN IF NOT EXISTS comment_id TEXT');
    await pgPool.query('ALTER TABLE app_media ADD COLUMN IF NOT EXISTS event_id TEXT');
    await pgPool.query("ALTER TABLE app_media ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'published'");
    await pgPool.query('ALTER TABLE app_media ADD COLUMN IF NOT EXISTS publish_at BIGINT');
    await pgPool.query('ALTER TABLE app_media ADD COLUMN IF NOT EXISTS draft BOOLEAN NOT NULL DEFAULT FALSE');
    const r = await pgPool.query('SELECT id,kind,title,description,filename,mime,size,thumb_size,author_id,created_at,visibility,question_id,comment_id,event_id,status,publish_at,draft,(thumb IS NOT NULL) AS has_thumb FROM app_media ORDER BY created_at DESC');
    mediaItems = r.rows.map(x => ({ id:x.id, kind:x.kind, title:x.title, description:x.description, filename:x.filename,
      mime:x.mime, size:x.size, thumbSize:x.thumb_size, hasThumb:x.has_thumb, authorId:x.author_id, createdAt:Number(x.created_at), visibility:x.visibility||'public', questionId:x.question_id, commentId:x.comment_id,
      eventId:x.event_id, status:x.status||'published', publishAt:x.publish_at?Number(x.publish_at):null, draft:!!x.draft }));
  } else if (fs.existsSync(MEDIA_FILE)) {
    try {
      const rows = JSON.parse(fs.readFileSync(MEDIA_FILE,'utf8'));
      mediaItems = []; mediaLocal = new Map();
      for (const row of rows) {
        const { data, thumb, ...meta } = row;
        mediaItems.push(meta);
        mediaLocal.set(meta.id, { data:Buffer.from(data,'base64'), thumb:thumb?Buffer.from(thumb,'base64'):null });
      }
    } catch { mediaItems=[]; mediaLocal=new Map(); }
  }
}
async function insertMedia(meta, data, thumb) {
  if (pgPool) await pgPool.query('INSERT INTO app_media(id,kind,title,description,filename,mime,size,thumb_size,author_id,created_at,data,thumb,visibility,question_id,comment_id,event_id,status,publish_at,draft) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)',
    [meta.id,meta.kind,meta.title,meta.description,meta.filename,meta.mime,meta.size,meta.thumbSize,meta.authorId,meta.createdAt,data,thumb,meta.visibility||'public',meta.questionId||null,meta.commentId||null,meta.eventId||null,meta.status||'published',meta.publishAt||null,!!meta.draft]);
  else { mediaLocal.set(meta.id,{data,thumb}); }
  mediaItems.unshift(meta);
  await persistMediaLocal();
}
async function fetchMediaData(id, thumbWanted) {
  if (pgPool) {
    const r = await pgPool.query('SELECT '+(thumbWanted?'thumb':'data')+' AS contenu FROM app_media WHERE id=$1',[id]);
    return r.rows.length ? r.rows[0].contenu : null;
  }
  const e = mediaLocal.get(id); return e ? (thumbWanted ? e.thumb : e.data) : null;
}
async function updateMediaMeta(meta){
  if(pgPool)await pgPool.query('UPDATE app_media SET title=$2,description=$3,status=$4,publish_at=$5,draft=$6 WHERE id=$1',
    [meta.id,meta.title,meta.description,meta.status||'published',meta.publishAt||null,!!meta.draft]);
  await persistMediaLocal();
}
async function deleteMedia(id) {
  if (pgPool) await pgPool.query('DELETE FROM app_media WHERE id=$1',[id]);
  else mediaLocal.delete(id);
  mediaItems = mediaItems.filter(m=>m.id!==id);
  await persistMediaLocal();
}

// Validation + insertion communes (galerie admin et photo de signalement).
// Renvoie {meta} ou {status,error}.
async function createMedia({ kind, title, description, filename, dataBase64, thumbBase64, authorId, visibility, questionId, commentId, eventId, status, publishAt, draft }) {
  if (mediaItems.length >= MEDIA_LIMITS.countMax) return { status:413, error:'Nombre maximum de fichiers atteint (' + MEDIA_LIMITS.countMax + '). Supprimez d’anciens fichiers.' };
  const max = kind === 'newsletter' ? MEDIA_LIMITS.pdfMax : MEDIA_LIMITS.imageMax;
  const data = decodeBase64(dataBase64, max);
  if (!data) return { status:413, error: kind === 'newsletter' ? 'PDF trop lourd ou illisible (maximum 8 Mo). Compressez-le avant envoi.' : 'Image trop lourde ou illisible (maximum 5 Mo après compression).' };
  const mime = detectMime(data);
  if (kind === 'newsletter' && mime !== 'application/pdf') return { status:400, error:'La newsletter doit être un vrai fichier PDF.' };
  if (kind !== 'newsletter' && (!mime || !mime.startsWith('image/'))) return { status:400, error:'Format d’image non accepté : JPEG, PNG, WebP ou GIF.' };
  let thumb = null;
  if (thumbBase64) {
    thumb = decodeBase64(thumbBase64, MEDIA_LIMITS.thumbMax);
    const tm = thumb && detectMime(thumb);
    if (!thumb || !tm || !tm.startsWith('image/')) return { status:400, error:'Vignette invalide ou trop lourde (maximum 300 Ko).' };
  }
  if (mediaUsage() + data.length + (thumb ? thumb.length : 0) > MEDIA_LIMITS.totalMax)
    return { status:413, error:'Stockage plein (200 Mo) pour protéger la base gratuite. Supprimez d’anciennes photos ou newsletters.' };
  const meta = { id:id(), kind, title:clean(title,160), description:clean(description,1000),
    filename:clean(filename,180).replace(/[\\/\r\n"]/g,'_'), mime, size:data.length,
    thumbSize:thumb?thumb.length:0, hasThumb:!!thumb, authorId, createdAt:now(),
    visibility:visibility||'public', questionId:questionId||null, commentId:commentId||null,
    eventId:eventId||null, status:status||'published', publishAt:cleanPublishAt(publishAt), draft:!!draft };
  await insertMedia(meta, data, thumb);
  return { meta };
}

/* ---------- Résidences : liste auto-construite, sans doublons ---------- */
// Clé de comparaison : minuscules, sans accents, espaces normalisés.
const residenceKey = (s) => clean(s, 160).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ');
// Renvoie la forme déjà citée si la résidence existe (« atala » -> « Atala »),
// sinon la nouvelle valeur nettoyée, qui sera reproposée ensuite.
function normalizeResidence(input) {
  const valeur = clean(input, 160).replace(/\s+/g, ' ');
  if (!valeur) return '';
  const cle = residenceKey(valeur);
  const existante = state.members.map(m => m.residence).find(r => r && residenceKey(r) === cle);
  return existante || valeur;
}
function residencesConnues() {
  const vues = new Map();
  state.members.forEach(m => { if (m.residence && !vues.has(residenceKey(m.residence))) vues.set(residenceKey(m.residence), m.residence); });
  return [...vues.values()].sort((a, b) => a.localeCompare(b, 'fr'));
}

/* ---------- Commissions : plusieurs par personne, liste auto-construite ----------
   Même principe que les résidences : les commissions déjà citées sont
   reproposées, une nouvelle peut être ajoutée, les variantes de casse,
   d'accents et d'espaces sont fusionnées (« Environnement » = « environnement »). */
function commissionsConnues() {
  const vues = new Map();
  state.members.forEach(m => (m.commissions || []).forEach(c => {
    if (c && !vues.has(residenceKey(c))) vues.set(residenceKey(c), c);
  }));
  return [...vues.values()].sort((a,b)=>a.localeCompare(b,'fr'));
}
function normalizeCommissions(input) {
  const brut = Array.isArray(input) ? input : String(input == null ? '' : input).split(/[,;]/);
  const connues = new Map(commissionsConnues().map(c=>[residenceKey(c),c]));
  const out = [], vues = new Set();
  for (const item of brut) {
    const valeur = clean(item, 80).replace(/\s+/g,' ');
    if (!valeur) continue;
    const cle = residenceKey(valeur);
    if (vues.has(cle)) continue;
    vues.add(cle);
    out.push(connues.get(cle) || valeur);
    if (out.length >= 10) break;
  }
  return out;
}
const cleanAlertPref = (v, defaut=true) => v === undefined ? defaut : !!v;
/* ---------- Rôles : adhérent / admin / super admin ----------
   - adhérent : consulte, propose, commente, signale (+ photo), répond
     aux sondages (créés par les super admins),
     supprime ses propres contenus.
   - admin : tout adhérent + reçoit les remontées (push/mail selon ses
     cases), voit les photos de signalement de tous, consulte en lecture
     seule la liste des adhérents et les statistiques. Ne modifie rien :
     ni fiches/rôles, ni infos/calendrier/galerie, ni push, ni modération.
   - super admin : tous les droits actuels (fiches, rôles, invitations,
     push/rappels, publications, modération, suppression). */
const ROLES = ['adherent','admin','superadmin'];
const cleanRole = (r) => ROLES.includes(r) ? r : 'adherent';
const estAdminRole = (m) => !!m && (m.role === 'admin' || m.role === 'superadmin');
const estSuperAdmin = (m) => !!m && m.role === 'superadmin';
function migrerRoles(st) {
  // Migration unique v2.0.0 : les admins d'avant les rôles deviennent
  // super admins (droits inchangés). Le drapeau évite de promouvoir
  // ensuite les nouveaux admins limités à chaque redémarrage.
  if (st.rolesV15) return false;
  (st.members||[]).forEach(m=>{ if (m.role === 'admin') m.role = 'superadmin'; if (!ROLES.includes(m.role)) m.role='adherent'; });
  st.rolesV15 = true;
  return true;
}

/* ---------- v2.4.0 : grades cordée, postes, identité ----------
   Le rôle interne (adherent/admin/superadmin) reste la base des droits
   existants ; le grade est une couche additive affichée. Premier et
   Compagnon de cordée = superadmin ; Admin = admin ; Adhérent = adherent.
   Le compte principal (ADMIN_EMAIL) est root invisible : accès à tout,
   ni supprimable ni rétrogradable, onglet Utilisation pour lui seul. */
const GRADES = ['premier','compagnon','admin','adherent'];
const POSTES = ['president','admissions','secretaire','tresorier'];
const DROITS_ADMIN = ['publier','sondages','newsletter','repondre','admissions','voirAdherents'];
const SMILEYS_ADMIN = ['😀','⚽','🩰','🎸','📚','🎨','🏀','🎭','🌿','🎾','🚴','🎤','🍳','🧩','🌻'];
const SMILEY_ADMIN_DEFAUT = '😀'; // v2.4.8 : il en faut un par défaut
const ANCIENS_SMILEYS_ADMIN_DEFAUT = ['🧩','🌊']; // anciens défauts, remplacés une fois par 😀
const cleanGrade = (g) => GRADES.includes(g) ? g : 'adherent';
const roleDepuisGrade = (g) => (g==='premier'||g==='compagnon') ? 'superadmin' : g;
const gradeDepuisRole = (r) => r==='superadmin' ? 'compagnon' : cleanGrade(r);
const libelleGrade = (m) => !m ? 'Visiteur' : m.grade==='premier' ? '★ Premier de cordée' : m.grade==='compagnon' ? '★ Compagnon de cordée' : m.grade==='admin' ? 'Admin' : 'Adhérent';
function appliquerGrade(m, grade, acteur, droitsAdmin, postes){
  grade = cleanGrade(grade);
  if(estRoot(m) && grade!=='premier') return 'Le compte principal ne peut pas être rétrogradé';
  if(m.grade==='premier' && grade!=='premier' && !estRoot(acteur))
    return 'Un Premier de cordée ne peut être rétrogradé que par le compte principal';
  if(acteur && m.id===acteur.id && grade!=='premier' && m.grade==='premier') return 'Vous ne pouvez pas vous rétrograder vous-même';
  m.grade = grade;
  m.role = roleDepuisGrade(grade); // identifiant interne des droits, jamais affiché
  if(grade==='admin') m.droitsAdmin = droitsAdmin!==undefined ? cleanDroits(droitsAdmin) : (m.droitsAdmin||droitsDefautAdmin());
  if(postes!==undefined) m.postes = cleanPostes(postes);
  return null;
}
const cleanPostes = (v) => [...new Set((Array.isArray(v)?v:[]).filter(x=>POSTES.includes(x)))];
const cleanDroits = (v) => { const o={}; DROITS_ADMIN.forEach(d=>o[d]=!!(v&&v[d])); return o; };
const droitsDefautAdmin = () => ({ publier:true, sondages:true, newsletter:true, repondre:true, admissions:false, voirAdherents:true });
const estRoot = (m) => !!m && m.email === ADMIN_EMAIL;
const estPremier = (m) => !!m && (estRoot(m) || m.grade === 'premier');
const estCompagnon = (m) => !!m && m.grade === 'compagnon';
const estCordee = (m) => estPremier(m) || estCompagnon(m);
const aDroit = (m,d) => estCordee(m) || estRoot(m) || (!!m && m.role==='admin' && !!(m.droitsAdmin&&m.droitsAdmin[d]));
const cleanSmiley = (v) => { const t=String(v==null?'':v).trim(); if(!t||t.length>32) return ''; return /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f\u{E0020}-\u{E007E}#*0-9]+$/u.test(t) ? t : ''; };
const cleanCouleur = (v,defaut) => /^#[0-9a-fA-F]{6}$/.test(clean(v,7)) ? clean(v,7).toLowerCase() : defaut;

/* ---------- v2.4.7 : dénomination configurable ----------
   Le Premier de cordée saisit le mot (association, club, comité,
   amicale…) ; l'article et les contractions suivent automatiquement :
   de l'association / du club / du comité / de l'amicale, le/la/l',
   au/à la/à l', des, aux. Jamais « l'comité ». Genre automatique
   quand il est sûr (dictionnaire + terminaisons), choix manuel
   le/la en secours si le mot est ambigu. */
const DENOMINATIONS_CONNUES = {
  'association':'f','amicale':'f','société':'f','union':'f','fédération':'f','ligue':'f',
  'troupe':'f','chorale':'f','école':'f','maison':'f','section':'f','équipe':'f',
  'compagnie':'f','harmonie':'f','fanfare':'f','bibliothèque':'f','confrérie':'f',
  'coopérative':'f','mutuelle':'f','fondation':'f','académie':'f','communauté':'f',
  'club':'m','comité':'m','collectif':'m','groupe':'m','cercle':'m','atelier':'m',
  'centre':'m','ensemble':'m','orchestre':'m','théâtre':'m','conseil':'m','bureau':'m',
  'réseau':'m','mouvement':'m','syndicat':'m','parti':'m','foyer':'m','patronage':'m'
};
function genreDenomination(mot){
  const m = String(mot||'').toLowerCase();
  if(DENOMINATIONS_CONNUES[m]) return DENOMINATIONS_CONNUES[m];
  if(/(tion|sion|ité|té|ée|ette|elle|ance|ence|ude|oire)$/.test(m) && m!=='comité') return 'f';
  if(/(age|ment|eau|oir|isme|ard|et|ot|in|on)$/.test(m)) return 'm';
  if(/(e|a)$/.test(m)) return 'f';
  return 'm';
}
function cleanDenomination(v){
  if(!v || typeof v!=='object') return null;
  const mot = String(v.mot==null?'':v.mot).trim().toLowerCase().replace(/\s+/g,' ');
  if(mot.length<2 || mot.length>30) return null;
  if(!/^[\p{L}][\p{L}'’\- ]*$/u.test(mot)) return null;
  const article = ['le','la'].includes(v.article) ? v.article : 'auto';
  return { mot, article };
}
function formesDenomination(d){
  const propre = cleanDenomination(d) || { mot:'association', article:'auto' };
  const mot = propre.mot;
  const genre = propre.article==='le' ? 'm' : propre.article==='la' ? 'f' : genreDenomination(mot);
  const elision = /^[aàâäeéèêëiîïoôöuùûüyh]/i.test(mot);
  const article = elision ? "l’" : (genre==='f' ? 'la' : 'le');
  const le = elision ? "l’"+mot : article+' '+mot;
  const de = elision ? "de l’"+mot : (genre==='f' ? 'de la '+mot : 'du '+mot);
  const a = elision ? "à l’"+mot : (genre==='f' ? 'à la '+mot : 'au '+mot);
  const pluriel = /[sxz]$/.test(mot) ? mot : mot+'s';
  const cap = (t)=>t.charAt(0).toUpperCase()+t.slice(1);
  return { mot, articleChoix: propre.article, genre, article,
    le, de, a, les:'les '+pluriel, des:'des '+pluriel, aux:'aux '+pluriel,
    un:(elision||genre==='m'?'un ':'une ')+mot,
    Le:cap(le), De:cap(de), A:cap(a) };
}
function denominationActuelle(){
  return formesDenomination((state && state.association && state.association.denomination) || { mot:'association', article:'auto' });
}
const cleanVisibilite = (v) => v === 'ouvert' ? 'ouvert' : 'prive';
const LOGO_DEFAUT_NOUICI = '/logo-nouici-bleu-blanc.png';
function modeLogo(a){
  if(a && a.logoData) return 'perso';
  return a && a.logoMode==='nouici' ? 'nouici' : 'chb';
}
function identiteAssociation(){
  const a = state.association || {};
  const mode = modeLogo(a);
  return { couleur1: cleanCouleur(a.couleur1,'#4a2390'), couleur2: cleanCouleur(a.couleur2,'#7c4dff'),
    smileyAdmin: cleanSmiley(a.smileyAdmin) || SMILEY_ADMIN_DEFAUT,
    newsletterPublique: a.newsletterPublique !== false,
    denomination: formesDenomination(a.denomination || { mot:'association', article:'auto' }),
    logoMode: mode,
    logoUrl: mode==='perso' ? '/api/logo-association' : mode==='nouici' ? LOGO_DEFAUT_NOUICI : '/logo-chb.png' };
}
function responsablesAdmissions(){
  const avecPoste = state.members.filter(m=>m.active && (m.postes||[]).includes('admissions'));
  return avecPoste.length ? avecPoste : state.members.filter(m=>m.active && estPremier(m));
}
const peutAdmissions = (m) => estPremier(m) || (!!m && ((m.postes||[]).includes('admissions') || aDroit(m,'admissions')));
// Migration additive cordée : ne supprime ni ne remplace aucun compte,
// aucune cotisation. Xavier (root) et Marielle Lafont : Premier de cordée.
function migrerCordee(st){
  let change=false;
  if(!st.association){ st.association={ couleur1:'#4a2390', couleur2:'#7c4dff', smileyAdmin:SMILEY_ADMIN_DEFAUT, smileyAdminChoisi:false, newsletterPublique:true, logoData:null, logoMode:'chb', denomination:{ mot:'association', article:'auto' } }; change=true; }
  if(!st.association.denomination){ st.association.denomination={ mot:'association', article:'auto' }; change=true; } // défaut générique « association », même pour le comité : le Premier de cordée le modifie dans l'identité visuelle
  // v2.4.8 : smiley Admin par défaut 😀. On remplace une seule fois
  // l'ancien défaut (🧩 ou 🌊) ou l'absence de smiley ; tout autre
  // smiley déjà en base est un choix explicite, conservé tel quel.
  // Le marqueur protège ensuite un choix explicite de 🧩 ou 🌊.
  if(st.association.smileyAdminChoisi===undefined){
    const actuel=cleanSmiley(st.association.smileyAdmin);
    if(!actuel || ANCIENS_SMILEYS_ADMIN_DEFAUT.includes(actuel)) st.association.smileyAdmin=SMILEY_ADMIN_DEFAUT;
    st.association.smileyAdminChoisi=true; change=true;
  }
  if(!st.association.logoMode){ st.association.logoMode=st.association.logoData?'perso':'chb'; change=true; }
  if(!st.etageSuperieur){ st.etageSuperieur={ actif:false }; change=true; } // caché, serveur seulement, jamais exposé par l'API
  (st.members||[]).forEach(m=>{
    if(!GRADES.includes(m.grade)){
      const marielle = (m.email||'').toLowerCase()==='mj.lafont@wanadoo.fr' ||
        ((m.firstName||'').toLowerCase()==='marielle' && (m.lastName||'').toLowerCase()==='lafont');
      m.grade = (m.email===ADMIN_EMAIL || marielle) ? 'premier'
        : m.role==='superadmin' ? 'compagnon' : m.role==='admin' ? 'admin' : 'adherent';
      change=true;
    }
    if(!Array.isArray(m.postes)){ m.postes=[]; change=true; }
    if(m.grade==='admin' && !m.droitsAdmin){ m.droitsAdmin=droitsDefautAdmin(); change=true; }
  });
  (st.events||[]).forEach(e=>{ if(e.visibilite===undefined){ e.visibilite='ouvert'; change=true; } }); // existants inchangés, nouveaux privés par défaut
  (st.news||[]).forEach(n=>{ if(n.visibilite===undefined){ n.visibilite='ouvert'; change=true; } });
  return change;
}

/* ---------- Familles : un référent paie 20 €, les rattachés ne paient pas ---------- */
const estRattache = (m) => !!m.familyHeadId;
const membresFamille = (headId) => state.members.filter(m => m.familyHeadId === headId);

function seedState() {
  const t = now();
  return {
    version: 1, rolesV15: true,
    members: [], tokens: [], sessions: [],
    events: [
      { id: id(), title: 'Tournoi de pétanque', theme: 'petanque', icone: '🎯', date: '', place: 'Quartier de Beaulieu', description: 'Animation envisagée en début d’année. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Vide-grenier', theme: 'vide-grenier', icone: '🧺', date: '', place: 'Quartier de Beaulieu', description: 'Emplacements loués, buvette. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Fête du quartier', theme: 'fete', icone: '🎉', date: '', place: 'Quartier de Beaulieu', description: 'Fête annuelle, petit marché et atelier nettoyage. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Noël des Restos du Cœur — bourse aux jouets', theme: 'noel', icone: '🎄', date: '', place: 'Quartier de Beaulieu', description: 'Fin novembre / début décembre : vente, troc et don de jouets au profit des Restos du Cœur.', createdAt: t },
    ],
    proposals: [], questions: [], polls: [], pushSubscriptions: [], reminders: [], vapid: null, urgent: null,
    enfants: [], // enfants rattachés à un adhérent : ni compte, ni cotisation, ni propriétaire/locataire
    cotisations: {}, // { '2027': { memberId: { paye, date, montant } } }
    usage: {}, // suivi d'utilisation par compte, visible du seul compte principal
    association: { couleur1:'#4a2390', couleur2:'#7c4dff', smileyAdmin:SMILEY_ADMIN_DEFAUT, smileyAdminChoisi:false, newsletterPublique:true, logoData:null, logoMode:'chb', denomination:{ mot:'association', article:'auto' } },
    etageSuperieur: { actif:false }, // caché, déblocable côté serveur seulement
    news: [{ id: id(), title: 'Bienvenue au comité des habitants de Beaulieu', body: 'Adhésion : 15 € par personne, 20 € par famille. Elle couvre l’assurance, les statuts et les frais de base. Objectif : une animation par trimestre pour faire vivre le quartier.', createdAt: t }],
  };
}

/* ---------- Persistance ---------- */
let state = null;
let pgPool = null;
let saveQueue = Promise.resolve();

async function initDb() {
  if (process.env.DATABASE_URL) {
    const { Pool } = require('pg');
    pgPool = new Pool({ connectionString: process.env.DATABASE_URL, ssl: { rejectUnauthorized: false }, max: 3, connectionTimeoutMillis: 15000 });
    await pgPool.query('CREATE TABLE IF NOT EXISTS app_state (id INT PRIMARY KEY, data JSONB NOT NULL)');
    const r = await pgPool.query('SELECT data FROM app_state WHERE id=1');
    if (r.rows.length) state = r.rows[0].data;
    else { state = seedState(); await persistNow(); }
    console.log('Base : Postgres (DATABASE_URL)');
  } else {
    if (fs.existsSync(DATA_FILE)) { try { state = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8')); } catch { state = seedState(); } }
    else state = seedState();
    console.log('Base : fichier local ' + DATA_FILE + ' (développement uniquement)');
    await persistNow();
  }
  await loadMedia();
  // Migration douce des anciennes bases + clés VAPID (générées une fois, stockées en base)
  state.pushSubscriptions = state.pushSubscriptions || [];
  state.reminders = state.reminders || [];
  state.enfants = state.enfants || [];
  state.cotisations = state.cotisations || {};
  // v1.2.0 : rattachement familial (null = personne seule ou référent famille)
  state.members.forEach(m => { if (m.familyHeadId === undefined) m.familyHeadId = null; });
  // v1.3.0 : champs optionnels des fiches + thème des événements
  state.members.forEach(m => {
    if (m.sexe === undefined) m.sexe = '';
    if (m.birthDate === undefined) m.birthDate = '';
    if (m.tenure === undefined) m.tenure = '';
    if (m.email === undefined) m.email = '';
    if (!Array.isArray(m.commissions)) m.commissions = m.commission ? normalizeCommissions(m.commission) : [];
    if (m.alertSignalementMail === undefined) m.alertSignalementMail = true;
    if (m.alertSignalementPush === undefined) m.alertSignalementPush = true;
  });
  state.events.forEach(e => { if (!e.theme) e.theme = 'autre'; if (e.icone === undefined) e.icone = '';
    if (e.dateEnd === undefined) e.dateEnd = ''; if (!Array.isArray(e.interests)) e.interests = [];
    if (e.publishAt === undefined) e.publishAt = null; if (e.draft === undefined) e.draft = false;
    if (e.reminderSentAt === undefined) e.reminderSentAt = null; });
  (state.news||[]).forEach(n=>{ if(n.publishAt===undefined)n.publishAt=null; if(n.draft===undefined)n.draft=false; });
  (state.polls||[]).forEach(p=>{ if(p.publishAt===undefined)p.publishAt=null; if(p.draft===undefined)p.draft=false; });
  if (state.urgent === undefined) state.urgent = null;
  state.reminders.forEach(r => { if (!r.target) r.target = { type: 'tous', residence: '' }; });
  if (migrerRoles(state)) await persistNow();
  if (migrerCordee(state)) await persistNow();
  if (!state.vapid || !state.vapid.publicKey) { state.vapid = webpush.generateVAPIDKeys(); await persistNow(); }
  webpush.setVapidDetails('mailto:' + CONTACT_EMAIL, state.vapid.publicKey, state.vapid.privateKey);
  // Premier administrateur (créé une seule fois, aucun faux adhérent)
  if (!state.members.some(m => m.email === ADMIN_EMAIL)) {
    const [firstName, ...rest] = ADMIN_NAME.split(' ');
    state.members.push({ id: id(), firstName: firstName || 'Admin', lastName: rest.join(' '), residence: '', phone: '', email: ADMIN_EMAIL, membership: 'personne', familyHeadId: null, sexe: '', birthDate: '', tenure: '', commissions: [], alertSignalementMail: true, alertSignalementPush: true, role: 'superadmin', grade: 'premier', postes: [], active: true, createdAt: now(), lastLoginAt: null });
    await persistNow();
    console.log('Premier administrateur créé : ' + ADMIN_EMAIL);
  }
}
async function persistNow() {
  if (pgPool) await pgPool.query('INSERT INTO app_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data', [JSON.stringify(state)]);
  else fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
}
function save() { saveQueue = saveQueue.then(persistNow).catch(e => console.error('Sauvegarde:', e.message)); return saveQueue; }

/* ---------- Email automatique (API HTTPS, SMTP bloqué sur Render gratuit) ----------
   Configuration sur Render uniquement, jamais dans le code ni GitHub :
   BREVO_API_KEY (clé API Brevo) + EMAIL_FROM (adresse expéditrice validée
   chez Brevo) ; EMAIL_FROM_NAME optionnel. Alternative : RESEND_API_KEY.
   Sans configuration, repli copiable : le lien est rendu à l'administrateur
   (invitations) ou écrit dans les logs Render (connexion). */
function emailConfig() {
  const from = clean(process.env.EMAIL_FROM, 200);
  const provider = process.env.BREVO_API_KEY ? 'brevo' : (process.env.RESEND_API_KEY ? 'resend' : null);
  return { configured: !!(provider && validEmail(from)), provider, from: from || null,
    fromName: clean(process.env.EMAIL_FROM_NAME, 120) || 'Comité des Habitants de Beaulieu (CHB)' };
}
const escapeHtml = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
async function sendEmail(to, subject, text) {
  const cfg = emailConfig();
  if (!cfg.from) return { sent: false, reason: 'EMAIL_FROM non configuré sur Render' };
  if (!validEmail(cfg.from)) return { sent: false, reason: 'EMAIL_FROM invalide : ' + cfg.from };
  if (!cfg.provider) return { sent: false, reason: 'Aucune clé email configurée (BREVO_API_KEY)' };
  const html = '<div style="font-family:system-ui,sans-serif;font-size:16px;line-height:1.5;color:#17323f">' +
    escapeHtml(text).replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" style="color:#0f4c75;font-weight:bold">$1</a>').replace(/\n/g, '<br>') + '</div>';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 10000);
  try {
    let r;
    if (cfg.provider === 'brevo') {
      r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', signal: ctrl.signal,
        headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ sender: { email: cfg.from, name: cfg.fromName }, replyTo: { email: CONTACT_EMAIL },
          to: [{ email: to }], subject, textContent: text, htmlContent: html }),
      });
    } else {
      r = await fetch('https://api.resend.com/emails', {
        method: 'POST', signal: ctrl.signal,
        headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ from: cfg.fromName + ' <' + cfg.from + '>', reply_to: CONTACT_EMAIL, to: [to], subject, text, html }),
      });
    }
    if (r.ok) return { sent: true, reason: '' };
    let detail = '';
    try { const j = await r.json(); detail = clean(j.message || j.code || '', 160); } catch {}
    return { sent: false, reason: (cfg.provider === 'brevo' ? 'Brevo' : 'Resend') + ' HTTP ' + r.status + (detail ? ' : ' + detail : '') };
  } catch (e) { return { sent: false, reason: e.name === 'AbortError' ? 'Délai d’envoi email dépassé (10 s)' : e.message }; }
  finally { clearTimeout(timer); }
}


/* ---------- Notifications push (Web Push, PWA) ---------- */
function cleanTarget(t) {
  const type = t && ['tous', 'residence', 'commission', 'admins', 'superadmins', 'adherents'].includes(t.type) ? t.type : 'tous';
  return { type, residence: type === 'residence' ? normalizeResidence(t.residence) : '',
    commission: type === 'commission' ? (normalizeCommissions(t.commission)[0] || '') : '' };
}
function membresCibles(target) {
  const t = cleanTarget(target);
  return state.members.filter(m => m.active && m.email !== undefined).filter(m => {
    if (t.type === 'admins') return estAdminRole(m);
    if (t.type === 'superadmins') return estSuperAdmin(m);
    if (t.type === 'adherents') return m.role === 'adherent';
    if (t.type === 'residence') return residenceKey(m.residence) === residenceKey(t.residence);
    if (t.type === 'commission') return (m.commissions||[]).some(c=>residenceKey(c)===residenceKey(t.commission));
    return true;
  });
}
async function envoyerPush(title, body, url, target, options) {
  const payload = JSON.stringify({ title: clean(title, 120) || 'Comité de Beaulieu', body: clean(body, 300), url: clean(url, 300) || '/', icon: '/icon-192.png', badge: '/icon-192.png' });
  let envoyees = 0, echouees = 0;
  let cibles = membresCibles(target);
  if (options && Array.isArray(options.memberIds)) { const ids = new Set(options.memberIds); cibles = cibles.filter(m=>ids.has(m.id)); }
  const actifs = new Set(cibles.map(m => m.id));
  const restantes = [];
  for (const sub of state.pushSubscriptions) {
    if (!actifs.has(sub.memberId)) { restantes.push(sub); continue; } // ne jamais désabonner les non-destinataires
    try { await webpush.sendNotification(sub.subscription, payload, { TTL: 86400 }); envoyees++; restantes.push(sub); }
    catch (e) { echouees++; if (e.statusCode !== 404 && e.statusCode !== 410) restantes.push(sub); }
  }
  state.pushSubscriptions = restantes;
  await save();
  return { envoyees, echouees, appareils: restantes.length, destinataires: cibles.length, cible: cleanTarget(target) };
}
let rappelEnCours = false;
async function traiterRappels() {
  if (rappelEnCours || !state) return;
  rappelEnCours = true;
  try {
    const dus = state.reminders.filter(r => !r.sentAt && r.sendAt <= now());
    for (const r of dus) { const res = await envoyerPush(r.title, r.body, r.url || '/', r.target); r.sentAt = now(); r.envoyees = res.envoyees; r.destinataires = res.destinataires; }
    if (dus.length) await save();
    // v2.1.0 : rappel automatique la veille des animations (17 h UTC,
    // soit 18 h/19 h à Monteux selon la saison) aux intéressés, peut-être
    // et sans réponse — pas aux « pas intéressé ».
    let rappelEv=false;
    for(const e of state.events){
      if(e.reminderSentAt||!e.date||!estPublie(e))continue;
      const debut=Date.parse(e.date+'T17:00:00Z')-864e5;
      const fin=Date.parse((e.dateEnd||e.date)+'T23:59:59Z');
      if(isNaN(debut)||now()<debut||now()>fin)continue;
      const pasInteresses=new Set((e.interests||[]).filter(i=>i.choice==='not').map(i=>i.memberId));
      const ids=state.members.filter(m=>m.active&&!pasInteresses.has(m.id)).map(m=>m.id);
      await envoyerPush('📅 Demain : '+e.title,
        (e.place?e.place+' · ':'')+'Pensez à l’animation '+denominationActuelle().de+' ! Touchez pour ouvrir le calendrier.',
        '/?onglet=calendrier',{type:'tous'},{memberIds:ids});
      e.reminderSentAt=now();rappelEv=true;
    }
    if(rappelEv)await save();
  } catch (e) { console.error('Rappels:', e.message); }
  rappelEnCours = false;
}
setInterval(traiterRappels, 60000);

/* ---------- Réveil anti-endormissement (Render gratuit) ----------
   Render gratuit endort le service après ~15 min sans trafic entrant :
   les rappels programmés partiraient alors en retard, au prochain réveil.
   Si APP_URL est renseignée, le serveur s'appelle lui-même toutes les
   10 minutes sur /api/health (qui traite aussi les rappels dus).
   KEEP_ALIVE=0 désactive. Limites honnêtes du gratuit : cela consomme les
   heures d'instance gratuites (~750 h/mois partagées entre services
   gratuits du compte ; un service éveillé en permanence en consomme ~730),
   et Render peut redémarrer le service à tout moment. La seule garantie
   de ponctualité reste l'instance payante toujours éveillée (7 $/mois)
   ou un service de ping externe gratuit (cron-job.org, UptimeRobot)
   appelant /api/health toutes les 10 minutes. */
const KEEP_ALIVE_ACTIF = !!APP_URL && process.env.KEEP_ALIVE !== '0';
if (KEEP_ALIVE_ACTIF) {
  const ping = () => { fetch(APP_URL + '/api/health').catch(() => {}); };
  const t = setInterval(ping, 10 * 60000);
  if (t.unref) t.unref();
  console.log('Réveil anti-endormissement actif : ping ' + APP_URL + '/api/health toutes les 10 min (KEEP_ALIVE=0 pour désactiver)');
}

/* ---------- App ---------- */
const app = express();
app.set('trust proxy', 1);
app.use('/api/admin/media', express.json({ limit: '14mb' })); // PDF 8 Mo / image 5 Mo en base64
app.use('/api/questions', express.json({ limit: '8mb' }));
app.use('/api/events', express.json({ limit: '8mb' })); // photo d'événement adhérent // photo de signalement 5 Mo + vignette en base64
app.use('/api/admin/members/import', express.json({ limit: '8mb' }));
// v2.4.9 : le logo (500 Ko max, ~667 Ko en base64) dépasse la limite
// globale de 200 Ko ci-dessous : sans cette ligne, tout logo de plus
// d'environ 150 Ko échouait en 413 avant même d'atteindre la route.
app.use('/api/admin/identite', express.json({ limit: '2mb' }));
app.use(express.json({ limit: '200kb' }));
app.use((err, req, res, next) => {
  if (err && (err.type === 'entity.too.large' || err.status === 413)) {
    return res.status(413).json({ error: req.path === '/api/admin/identite'
      ? 'Logo trop lourd pour être envoyé : choisissez une image plus légère, elle sera réduite automatiquement avant envoi.'
      : 'Fichier trop lourd pour être envoyé : choisissez un fichier plus léger.' });
  }
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Envoi illisible : vérifiez le fichier choisi, puis réessayez.' });
  }
  return next(err);
});
// Logo Nouici par défaut embarqué en base64 : la poussée GitHub texte ne transporte pas le PNG binaire.
const LOGO_NOUICI_PNG = Buffer.from([
  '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',
  'qDfd05NlLjghZHFxUdf1zZs3QwgFQejt7WWNgb/1T352dm7h7Lnza8VaudqqNVqUXkiBqJppmLaqaotLuWg02mw2G40Gk1w0TXN6',
  'ehoA0NXVxeYber1eRVFs265Wq088e9C0CHdHntzbgGM/boxl2xiBX/jsp1KplMvlghDqui4IAsYYY+zz+UZHRyVJqtfrhmGIomCa',
  '1vr6+vz8vM/nSyaTCwsLfr8/m+2VZbmvr+9zv/6Pc7kc0yNBCEEImT9BKWWBL9u2mQ7P9PS02+3Wdb27u2tlZfWZl48VKk7B1fsa',
  'jOhyhV9tcJmAeZtmBXKYTi6Lq3UO3RHj0K8AIdhsqaVqo1gsUEoxxsVikanGDQ4OZjKZ5eVly7L8fn9vb280GgWAxmPhVrPVaLVK',
  '5frkzIKm6b09KZ/HFQz4KMTxaNjvD4iiKMuyruuyLLPBIfF4XNd1RVEajUaz2Ww2m6FQKJdb8XlchVL9vT4NHxgc+3EDDMOMRfy/',
  '8NlPffanPnPxh0ydjcVS19bWfD4fG2prGIYoin6/n8Vtu7q6RFFMpVLRaJTdBn6/n+O4np6eUqmkaZrL5SqVSktLS7Isd3d3u93u',
  'YrHodru3bNkCIfT7fdPT04aBHv/+s6+8fryl6I7xeJ+DIKip6IUp+ZfuMq3bJqH4+CmPbUPM3YH2AwAAADwzseCRhZdffikej8/M',
  'zPj9frfbbdu2LMuWZbHp6JTSsbGxbLb3xIkTkiynM5lMJi3L8uzM7OTUpGGY0WjU6/Wk05l0Os1xXL1eZ6WMpVKJ5/mVlRVWuVup',
  'VHRdj0QirEnroXt3rRV+qOqmU59yMzj24y2hFFi2de9dW3/tH/3c8NAQAIA1tVqWZVlWqVQCAMzPz3McNz09Xa/XfT7f2tra0NDQ',
  '8ePHKaV79+7t6+srl8t9fX26rh84cGBsbMzn85mmycJTzP+Ix+OVSmV1dXVycrLVarlcrnA4TCktl0rr+fzUXG5idqVSa3Acd81J',
  'nA7vNzgEvn3C+/FNil+27VvtgvCYnl0VX5px8Xes8QAIwUpNOXpmrtZobR4bHR4erlariqJUKpVkMqmqqmma4XBYFEVFUdj8Wk3T',
  'DMOoVms+n3//3XfH4vH5+XmPx1Ov19fX11utVnd3dzqdZq+/urqaz+dZ8Nnv93d3d9fr9VarVavVQqEwhHBspPfQ8QnkpEBuAsd+',
  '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',
  'P/d8J1+PztDyAAAAAElFTkSuQmCC'
].join(''), 'base64');
app.get(LOGO_DEFAUT_NOUICI, (req, res) => { res.type('image/png'); res.send(LOGO_NOUICI_PNG); });
app.use(express.static(__dirname, { index: 'index.html', extensions: ['html'] }));

function baseUrl(req) { return APP_URL || (req.protocol + '://' + req.get('host')); }
function publicMember(m) {
  const rattaches = membresFamille(m.id);
  const referent = m.familyHeadId ? state.members.find(x => x.id === m.familyHeadId) : null;
  return { id: m.id, firstName: m.firstName, lastName: m.lastName, residence: m.residence, phone: m.phone, email: m.email,
    membership: m.membership, familyHeadId: m.familyHeadId || null, sexe: m.sexe || '', birthDate: m.birthDate || '', tenure: m.tenure || '', commissions: m.commissions || [], alertSignalementMail: m.alertSignalementMail !== false, alertSignalementPush: m.alertSignalementPush !== false, sansEmail: !m.email,
    familyHeadName: referent ? (referent.firstName + ' ' + referent.lastName).trim() : null,
    familyMembers: rattaches.map(x => ({ id: x.id, name: (x.firstName + ' ' + x.lastName).trim(), active: x.active })),
    enfants: (state.enfants || []).filter(e => e.parentId === m.id)
      .sort((a, b) => (a.birthDate || '9999').localeCompare(b.birthDate || '9999') || (a.firstName + a.lastName).localeCompare(b.firstName + b.lastName, 'fr'))
      .map(e => ({ id: e.id, firstName: e.firstName, lastName: e.lastName, sexe: e.sexe || '', birthDate: e.birthDate || '' })),
    grade: [...GRADES,'visiteur'].includes(m.grade) ? m.grade : gradeDepuisRole(m.role), postes: m.postes || [], droitsAdmin: m.droitsAdmin || null, estPrincipal: m.email === ADMIN_EMAIL, active: m.active, demandeAdhesion: !!m.demandeAdhesion,
    createdAt: m.createdAt, lastLoginAt: m.lastLoginAt };
}
function memberName(mid) { const m = state.members.find(x => x.id === mid); return m ? (m.firstName + ' ' + m.lastName).trim() : 'Ancien membre'; }

function parseCookies(req) {
  const out = {};
  (req.headers.cookie || '').split(';').forEach(p => { const i = p.indexOf('='); if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim()); });
  return out;
}
function currentMember(req) {
  const tok = parseCookies(req).session;
  if (!tok) return null;
  const s = state.sessions.find(x => x.tokenHash === hash(tok) && x.expiresAt > now());
  if (!s) return null;
  const m = state.members.find(x => x.id === s.memberId);
  return (m && m.active) ? m : null;
}
function requireAuth(req, res, next) {
  const m = currentMember(req);
  if (!m) return res.status(401).json({ error: 'Non connecté' });
  const vue = vueSimuleeDemandee(req);
  req.memberReel = m; req.vueSimulee = null; req.member = m;
  if (vue) {
    if (!VUES_SIMULEES.includes(vue)) return res.status(400).json({ error: 'Vue simulée inconnue' });
    if (!estRoot(m)) return res.status(403).json({ error: 'Vue simulée réservée au compte principal' });
    req.vueSimulee = vue;
    req.member = membreSimule(m, vue);
    if (vue === 'visiteur' && !['/api/content','/api/me'].includes(req.path))
      return res.status(403).json({ error: 'Le visiteur n’a pas accès à cette action' });
  }
  next();
}
function requireAdmin(req, res, next) { if (!estAdminRole(req.member)) return res.status(403).json({ error: 'Réservé aux administrateurs' }); next(); }
function requireSuperAdmin(req, res, next) { if (!estSuperAdmin(req.member)) return res.status(403).json({ error: 'Réservé au Premier et aux Compagnons de cordée' }); next(); }
function requirePremier(req, res, next) { if (!estPremier(req.member)) return res.status(403).json({ error: 'Réservé au Premier de cordée' }); next(); }
function requireAdmissions(req, res, next) { if (!peutAdmissions(req.member)) return res.status(403).json({ error: 'Réservé aux responsables des admissions' }); next(); }
function requireDroit(droit){ return (req,res,next)=>{ if(!aDroit(req.member,droit)) return res.status(403).json({ error:'Droit non accordé pour cette action' }); next(); }; }

/* ---------- Vues simulées, root seul (v2.4.2) ----------
   Xavier root peut voir l'application comme Premier de cordée,
   Compagnon de cordée, Adhérent ou Visiteur. Gardé côté serveur :
   l'en-tête x-vue-simulee (ou ?vueSimulee= pour les fichiers/PDF)
   n'est accepté que pour le compte root ; tout autre compte reçoit
   403 et ne reçoit jamais le sélecteur. La simulation remplace le
   membre effectif par un clone restreint : onglets, données et
   actions suivent le rôle simulé, sans modifier le compte réel
   ni ses droits. Retour root = retirer l'en-tête. */
const VUES_SIMULEES = ['premier','compagnon','adherent','visiteur'];
function membreSimule(reel, vue){
  return { ...reel, email: 'vue-simulee@local', grade: vue,
    role: vue==='premier'||vue==='compagnon' ? 'superadmin' : vue,
    postes: [], droitsAdmin: null, commissions: [], familyHeadId: null,
    demandeAdhesion: false };
}
function vueSimuleeDemandee(req){
  const v = req.headers['x-vue-simulee'] || (req.query && req.query.vueSimulee) || '';
  return v ? String(v) : null;
}

async function makeLink(req, member, kind) {
  const token = newToken();
  const ttl = kind === 'invite' ? INVITE_DAYS * 864e5 : LOGIN_MINUTES * 60e3;
  state.tokens = state.tokens.filter(t => !(t.memberId === member.id && t.kind === kind));
  state.tokens.push({ id: id(), memberId: member.id, kind, tokenHash: hash(token), expiresAt: now() + ttl, usedAt: null });
  await save();
  return baseUrl(req) + '/?token=' + token;
}
async function deliverLink(req, member, kind) {
  const link = await makeLink(req, member, kind);
  const subject = kind === 'invite' ? 'Invitation — Comité des habitants de Beaulieu' : 'Votre lien de connexion — Comité de Beaulieu';
  const text = 'Bonjour ' + member.firstName + ',\n\n' +
    (kind === 'invite' ? 'Vous êtes invité(e) à rejoindre l’application du comité des habitants de Beaulieu (Monteux).\n' : 'Voici votre lien de connexion à l’application du comité de Beaulieu.\n') +
    'Cliquez sur ce lien pour vous connecter, sans mot de passe :\n' + link + '\n\n' +
    (kind === 'invite' ? 'Ce lien est valable ' + INVITE_DAYS + ' jours et ne sert qu’une fois.' : 'Ce lien est valable ' + LOGIN_MINUTES + ' minutes et ne sert qu’une fois.') +
    '\nSi vous n’êtes pas à l’origine de cette demande, ignorez ce message.\n\nLe comité des habitants de Beaulieu';
  const mail = await sendEmail(member.email, subject, text);
  return { link, emailSent: mail.sent, emailReason: mail.reason };
}

/* QR code d'adhésion direct : il encode l'adresse de l'application
   elle-même, sans plateforme intermédiaire ni redirection. */
app.get('/api/qr-adhesion.png', async (req, res) => {
  try {
    const png = await QRCode.toBuffer(baseUrl(req) + '/?visiteur=1',
      { type: 'png', width: 900, margin: 2, errorCorrectionLevel: 'M' });
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', 'attachment; filename="qr-adhesion-chb.png"');
    res.send(png);
  } catch { res.status(500).json({ error: 'QR code indisponible' }); }
});
app.get('/affiche-qr', (req, res) => {
  const a = identiteAssociation();
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.send(`<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8"><title>Comité des Habitants Monteux le lac</title>
<style>body{font-family:Georgia,serif;text-align:center;padding:40px 28px;color:#223}img.logo{max-height:150px;max-width:340px}h1{font-size:34px;margin:16px 0 6px}.slogan{font-style:italic;color:#567;font-size:18px}img.qr{width:340px;height:340px;margin:26px auto 10px;display:block}.scan{font-size:25px;font-weight:bold}ul{text-align:left;display:inline-block;font-size:18px;line-height:1.7}.pied{margin-top:30px;color:#567;font-size:15px;line-height:1.6}@page{size:A4;margin:0}@media print{button{display:none}body{padding:24px 28px}img.logo{max-height:110px}img.qr{width:300px;height:300px;margin:18px auto 8px}h1{font-size:30px}ul{line-height:1.55}.pied{margin-top:20px}}</style></head><body>
<img class="logo" src="${a.logoUrl}" alt="Logo de l'association">
<h1>Comité des Habitants Monteux le lac</h1><div class="slogan">« Œuvrer ensemble pour le bien-être de tous »</div>
<img class="qr" src="/api/qr-adhesion.png" alt="QR code">
<div class="scan">Scannez pour nous rejoindre</div>
<ul><li>Découvrir l'association et ses animations</li><li>Voir le calendrier ouvert à tous</li><li>Demander à adhérer, sans compte</li><li>Recevoir les nouvelles du quartier</li></ul>
<div class="pied">Monteux, quartier de Beaulieu<br>Adhésion : 15 € par personne, 20 € par famille<br>comitehabitantsbeaulieu@outlook.fr</div>
<p><button onclick="window.print()" style="font-size:17px;padding:10px 22px">🖨️ Imprimer cette affiche</button></p>
</body></html>`);
});
app.post('/api/adhesion', async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  const firstName = clean(req.body.firstName, 80), lastName = clean(req.body.lastName, 80);
  if (!firstName && !lastName) return res.status(400).json({ error: 'Nom ou prénom obligatoire' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
  if (state.members.some(m => m.email === email && m.active))
    return res.json({ ok: true, message: 'Votre demande est bien reçue. '+denominationActuelle().Le+' vous répondra très vite.' });
  if (state.members.some(m => m.email === email && m.demandeAdhesion))
    return res.json({ ok: true, message: 'Votre demande est déjà entre les mains '+denominationActuelle().de+', on vous répondra très vite.' });
  const m = { id: id(), firstName, lastName, residence: normalizeResidence(req.body.residence),
    phone: clean(req.body.phone, 40), email, membership: 'personne', familyHeadId: null,
    sexe: '', birthDate: '', tenure: '', commissions: [],
    alertSignalementMail: true, alertSignalementPush: true,
    role: 'adherent', grade: 'adherent', postes: [], messageAdhesion: clean(req.body.message, 1000), active: false, demandeAdhesion: true, createdAt: now(), lastLoginAt: null };
  state.members.push(m); await save();
  const nom = (firstName + ' ' + lastName).trim();
  const destinataires = responsablesAdmissions();
  await envoyerPush('Nouvelle demande d’adhésion',
    nom + ' souhaite rejoindre '+denominationActuelle().le+'. À valider dans l’onglet Adhérents.',
    '/?onglet=admin', { type: 'tous' }, { memberIds: destinataires.map(x=>x.id) });
  for (const admin of destinataires.filter(x => x.email)) {
    await sendEmail(admin.email, 'Nouvelle demande d’adhésion — Comité de Beaulieu',
      'Bonjour ' + (admin.firstName || '') + ',\n\n' + nom +
      ' souhaite rejoindre le comité des habitants de Beaulieu.' +
      (m.residence ? '\nRésidence : ' + m.residence : '') +
      (m.phone ? '\nTéléphone : ' + m.phone : '') +
      '\nEmail : ' + email + (m.messageAdhesion ? '\nPetit mot : ' + m.messageAdhesion : '') +
      '\n\nÀ valider ou refuser dans l’onglet Adhérents de l’application.\n\nLe comité des habitants de Beaulieu');
  }
  res.json({ ok: true, message: 'Merci ! Votre demande est bien reçue. '+denominationActuelle().Le+' vous répondra très vite.' });
});
/* ---------- Auth ---------- */
app.post('/api/auth/request-link', async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  // Un couple peut partager la même adresse : un lien par compte actif
  // portant cette adresse, chacun se connecte avec le sien.
  if (email === ADMIN_EMAIL) {
    let root = state.members.find(m => m.email === ADMIN_EMAIL);
    if (!root) {
      const [firstName, ...rest] = ADMIN_NAME.split(' ');
      root = { id: id(), firstName: firstName || 'Admin', lastName: rest.join(' '), residence: '', phone: '',
        email: ADMIN_EMAIL, membership: 'personne', familyHeadId: null, sexe: '', birthDate: '', tenure: '',
        commissions: [], alertSignalementMail: true, alertSignalementPush: true,
        role: 'superadmin', active: true, createdAt: now(), lastLoginAt: null };
      state.members.push(root);
    }
    root.active = true; root.role = 'superadmin'; root.grade = 'premier'; root.demandeAdhesion = false;
    await save();
  }
  const membres = state.members.filter(m => m.email === email && m.active);
  // Réponse identique que le compte existe ou non (pas d'énumération)
  for (const member of membres) {
    const r = await deliverLink(req, member, 'login');
    if (!r.emailSent) console.log('[LIEN DE CONNEXION pour ' + email + ' — email non envoyé (' + r.emailReason + ')] ' + r.link);
  }
  res.json({ ok: true, message: 'Si cette adresse est connue '+denominationActuelle().de+', un lien de connexion vient d’être envoyé. Pensez à vérifier les courriers indésirables.' });
});

app.post('/api/auth/redeem', async (req, res) => {
  const token = clean(req.body.token, 200);
  const t = state.tokens.find(x => x.tokenHash === hash(token) && !x.usedAt && x.expiresAt > now());
  if (!t) return res.status(400).json({ error: 'Lien invalide ou expiré. Demandez un nouveau lien de connexion.' });
  const member = state.members.find(m => m.id === t.memberId);
  if (!member || !member.active) return res.status(403).json({ error: 'Compte inactif. Contactez un administrateur '+denominationActuelle().de+'.' });
  t.usedAt = now();
  const sessionToken = newToken();
  state.sessions.push({ id: id(), memberId: member.id, tokenHash: hash(sessionToken), expiresAt: now() + SESSION_DAYS * 864e5, createdAt: now() });
  member.lastLoginAt = now();
  member.loginCount = (member.loginCount || 0) + 1;
  const u0 = usageCompte(member.id);
  u0.lastSeenAt = now();
  await save();
  const secure = req.protocol === 'https' ? '; Secure' : '';
  res.setHeader('Set-Cookie', 'session=' + encodeURIComponent(sessionToken) + '; Path=/; HttpOnly; SameSite=Lax; Max-Age=' + SESSION_DAYS * 86400 + secure);
  res.json({ ok: true, member: publicMember(member) });
});

app.post('/api/auth/logout', requireAuth, async (req, res) => {
  const tok = parseCookies(req).session;
  state.sessions = state.sessions.filter(s => s.tokenHash !== hash(tok || ''));
  await save();
  res.setHeader('Set-Cookie', 'session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
  res.json({ ok: true });
});

app.get('/api/me', (req, res) => {
  const m = currentMember(req);
  const vue = vueSimuleeDemandee(req);
  if (vue) {
    if (!m) return res.status(401).json({ error: 'Non connecté' });
    if (!VUES_SIMULEES.includes(vue)) return res.status(400).json({ error: 'Vue simulée inconnue' });
    if (!estRoot(m)) return res.status(403).json({ error: 'Vue simulée réservée au compte principal' });
    return res.json({ member: publicMember(membreSimule(m, vue)), vueSimulee: vue, peutSimulerVues: true });
  }
  res.json({ member: m ? publicMember(m) : null, vueSimulee: null, peutSimulerVues: estRoot(m) });
});
app.get('/api/config', (req, res) => res.json({ denomination: denominationActuelle(), name: 'Comité des Habitants Monteux le lac', shortName: 'Comité de Beaulieu', sigle: 'CHB', motto: 'Œuvrer ensemble pour le bien-être de tous', contactEmail: CONTACT_EMAIL, facebookUrl: FACEBOOK_URL }));
app.get('/api/health', (req, res) => { traiterRappels(); res.json({ ok: true, version: VERSION, database: pgPool ? 'postgres' : 'fichier-local', notifications: state ? state.pushSubscriptions.length : 0, emailConfigured: emailConfig().configured, keepAlive: KEEP_ALIVE_ACTIF, media: mediaItems.length, mediaBytes: mediaUsage() }); });

/* ---------- Vue Visiteur publique (sans compte) ----------
   Infos ouvertes, calendrier non privé, newsletter si publique.
   Aucune donnée d'adhérent, aucun intérêt nominatif, aucun étage supérieur. */
app.get('/api/logo-association', (req,res)=>{
  const a=state.association||{};
  if(!a.logoData) return res.redirect(modeLogo(a)==='nouici' ? LOGO_DEFAUT_NOUICI : '/logo-chb.png');
  const m=/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(a.logoData);
  if(!m) return res.redirect(LOGO_DEFAUT_NOUICI);
  res.setHeader('Content-Type',m[1]); res.setHeader('Cache-Control','public, max-age=3600');
  res.send(Buffer.from(m[2],'base64'));
});
function comptesInterets(e){
  const c=(arr)=>{const o={interested:0,maybe:0,not:0,total:0};(arr||[]).forEach(i=>{if(o[i.choice]!==undefined){o[i.choice]++;o.total++}});return o};
  const adherents=c(e.interests), visiteurs=c(e.visitorInterests);
  return {adherents,visiteurs,total:{interested:adherents.interested+visiteurs.interested,maybe:adherents.maybe+visiteurs.maybe,not:adherents.not+visiteurs.not,total:adherents.total+visiteurs.total}};
}
app.get('/api/public', (req,res)=>{
  const idt=identiteAssociation();
  res.json({ association:idt,
    news:[...state.news].filter(n=>estPublie(n)&&n.visibilite==='ouvert').sort((a,b)=>b.createdAt-a.createdAt)
      .map(n=>({id:n.id,title:n.title,body:n.body,createdAt:n.createdAt})),
    events:[...state.events].filter(e=>estPublie(e)&&e.visibilite==='ouvert').sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'))
      .map(e=>({id:e.id,title:e.title,theme:e.theme,icone:e.icone,date:e.date,dateEnd:e.dateEnd,place:e.place,description:e.description,annule:!!e.annule,visibilite:e.visibilite,interets:comptesInterets(e)})),
    newsletters: idt.newsletterPublique ? mediaItems.filter(m=>m.kind==='newsletter'&&(m.visibility||'public')==='public'&&estPublie(m)&&(m.status||'published')==='published').map(publicMedia) : [],
  });
});
app.get('/api/public/media/:id/file', async (req,res)=>{
  const m=mediaItems.find(x=>x.id===req.params.id);
  if(!m||m.kind!=='newsletter'||!identiteAssociation().newsletterPublique||(m.visibility||'public')!=='public'||!estPublie(m)) return res.status(404).json({error:'Introuvable'});
  const data=await fetchMediaData(m.id,false);
  if(!data) return res.status(404).json({error:'Fichier introuvable'});
  res.setHeader('Content-Type',m.mime); res.setHeader('Content-Disposition','inline; filename="'+m.filename.replace(/"/g,'')+'"');
  res.send(data);
});

app.post('/api/public/events/:id/interest', async (req,res)=>{
  const e=state.events.find(x=>x.id===req.params.id);
  if(!e||!estPublie(e)||e.visibilite!=='ouvert') return res.status(404).json({error:'Introuvable'});
  const choice=['interested','maybe','not'].includes(req.body.choice)?req.body.choice:null;
  const vid=String(req.body.visitorId||'');
  if(!choice||vid.length<16||vid.length>128) return res.status(400).json({error:'Vote invalide'});
  const fin=e.dateEnd||e.date;
  if(fin&&new Date(fin+'T23:59:59').getTime()<new Date().setHours(0,0,0,0)) return res.status(400).json({error:'Événement passé : les réponses sont figées'});
  const hash=require('crypto').createHash('sha256').update(vid).digest('hex');
  e.visitorInterests=e.visitorInterests||[];
  const avant=e.visitorInterests.find(i=>i.visitorHash===hash);
  e.visitorInterests=e.visitorInterests.filter(i=>i.visitorHash!==hash);
  if(!avant||avant.choice!==choice) e.visitorInterests.push({visitorHash:hash,choice,at:now()});
  await save();
  res.json({ok:true,interets:comptesInterets(e),monChoix:(!avant||avant.choice!==choice)?choice:null});
});

/* ---------- Contenu partagé ---------- */
app.get('/api/content', requireAuth, (req, res) => {
  if (req.vueSimulee === 'visiteur') {
    const idt = identiteAssociation();
    return res.json({ me: publicMember(req.member), association: idt, vueSimulee: 'visiteur', peutSimulerVues: true,
      demandesAdhesion: 0, urgent: null,
      events: [...state.events].filter(e=>estPublie(e)&&e.visibilite==='ouvert')
        .map(e=>({id:e.id,title:e.title,theme:e.theme,icone:e.icone,date:e.date,dateEnd:e.dateEnd,place:e.place,description:e.description,annule:!!e.annule,visibilite:e.visibilite,interests:[],interets:comptesInterets(e),photos:[]})),
      news: [...state.news].filter(n=>estPublie(n)&&n.visibilite==='ouvert')
        .map(n=>({id:n.id,title:n.title,body:n.body,createdAt:n.createdAt,visibilite:n.visibilite})),
      media: idt.newsletterPublique ? mediaItems.filter(m=>m.kind==='newsletter'&&(m.visibility||'public')==='public'&&estPublie(m)&&(m.status||'published')==='published').map(publicMedia) : [],
      mediaLimits: MEDIA_LIMITS, mediaBytes: 0, proposals: [], questions: [], polls: [] });
  }
  const decorate = (arr) => arr.map(x => ({ ...x, authorName: x.authorId ? memberName(x.authorId) : undefined,
    comments: (x.comments || []).map(c => ({ ...c, authorName: memberName(c.authorId) })) }));
  const superAdmin = estSuperAdmin(req.member);
  const visible = (x) => superAdmin || estPublie(x);
  res.json({
    me: publicMember(req.member), association: identiteAssociation(), vueSimulee: req.vueSimulee || null, peutSimulerVues: estRoot(req.memberReel),
    demandesAdhesion: peutAdmissions(req.member) ? state.members.filter(m=>m.demandeAdhesion).length : 0,
    urgent: (state.urgent && state.urgent.expiresAt > now()) ? state.urgent : null,
    events: [...state.events].filter(visible).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
      .map(e => ({ ...e, visitorInterests: undefined, interets: comptesInterets(e), interests: (e.interests||[]).map(i => ({ ...i, name: memberName(i.memberId) })),
        photos: mediaItems.filter(m=>m.eventId===e.id && canSeeMedia(req.member,m)).map(publicMedia) })),
    news: [...state.news].filter(visible).sort((a, b) => b.createdAt - a.createdAt),
    media: mediaItems.filter(m=>(m.visibility||'public')==='public' && !m.eventId && canSeeMedia(req.member,m)).map(publicMedia), mediaLimits: MEDIA_LIMITS, mediaBytes: mediaUsage(),
    proposals: decorate([...state.proposals].sort((a, b) => b.createdAt - a.createdAt)),
    questions: [...state.questions].sort((a, b) => b.createdAt - a.createdAt).map(q => ({ ...q, authorName: memberName(q.authorId),
      media: mediaItems.filter(m=>m.questionId===q.id && !m.commentId && canSeeMedia(req.member,m)).map(publicMedia),
      comments: (q.comments||[]).map(c=>({ ...c, authorName: memberName(c.authorId),
        media: mediaItems.filter(m=>m.commentId===c.id && canSeeMedia(req.member,m)).map(publicMedia) })) })),
    polls: state.polls.filter(visible).map(p => ({ ...p, authorName: memberName(p.authorId),
      votes: p.votes.map(v => ({ ...v, name: memberName(v.memberId) })) })).sort((a, b) => b.createdAt - a.createdAt),
  });
});

// Animation annulée ou déplacée : prévenir tout le monde, intéressés ou
// non, par notification et par mail. Jamais pour un brouillon, une
// publication programmée pas encore visible, ou une date déjà passée.
function dateFrancaise(d) {
  return d ? new Date(d + 'T00:00:00').toLocaleDateString('fr-FR',
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }) : 'date à confirmer';
}
async function prevenirToutLeMondeAnimation(sujet, texte) {
  const actifs = state.members.filter(m => m.active);
  let mails = 0;
  for (const m of actifs) {
    if (!m.email) continue;
    const mail = await sendEmail(m.email, sujet,
      'Bonjour ' + (m.firstName || '') + ',\n\n' + texte +
      '\n\nLe comité des habitants de Beaulieu');
    if (mail.sent) mails++;
  }
  const push = await envoyerPush(sujet, texte, '/?onglet=calendrier', { type: 'tous' });
  return { mails, pushEnvoyees: push.envoyees, destinataires: actifs.length };
}
function animationAVenir(e) {
  const jour = new Date().toISOString().slice(0, 10);
  return estPublie(e) && (!e.date || (e.dateEnd || e.date) >= jour);
}
// Calendrier + infos : administrateurs uniquement
app.post('/api/events', requireAuth, requireAdmin, requireDroit('publier'), async (req, res) => {
  const e = { id: id(), title: clean(req.body.title, 160), theme: cleanTheme(req.body.theme), icone: cleanIcone(req.body.icone), date: cleanDateJour(req.body.date), dateEnd: cleanDateJour(req.body.dateEnd), place: clean(req.body.place, 160), description: clean(req.body.description, 2000), commission: clean(req.body.commission,120), interests: [], visibilite: cleanVisibilite(req.body.visibilite), publishAt: cleanPublishAt(req.body.publishAt), draft: !!req.body.draft, reminderSentAt: null, createdAt: now() };
  if (e.dateEnd && e.date && e.dateEnd < e.date) return res.status(400).json({ error: 'La date de fin est avant la date de début' });
  if (!e.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.events.push(e); await save(); res.json({ ok: true, event: e });
});
app.put('/api/events/:id', requireAuth, requireAdmin, async (req, res) => {
  const e = state.events.find(x => x.id === req.params.id); if (!e) return res.status(404).json({ error: 'Introuvable' });
  const avant = { date: e.date, dateEnd: e.dateEnd, place: e.place, title: e.title };
  ['title', 'place', 'description'].forEach(k => { if (req.body[k] !== undefined) e[k] = clean(req.body[k], k === 'description' ? 2000 : 200); });
  if (req.body.date !== undefined) e.date = cleanDateJour(req.body.date);
  if (req.body.dateEnd !== undefined) e.dateEnd = cleanDateJour(req.body.dateEnd);
  if (e.dateEnd && e.date && e.dateEnd < e.date) return res.status(400).json({ error: 'La date de fin est avant la date de début' });
  if (req.body.visibilite !== undefined) e.visibilite = cleanVisibilite(req.body.visibilite);
  if (req.body.publishAt !== undefined) e.publishAt = cleanPublishAt(req.body.publishAt);
  if (req.body.draft !== undefined) e.draft = !!req.body.draft;
  if (req.body.theme !== undefined) e.theme = cleanTheme(req.body.theme);
  if (req.body.commission !== undefined) e.commission = clean(req.body.commission,120);
  if (req.body.icone !== undefined) e.icone = cleanIcone(req.body.icone);
  await save();
  let notification = null;
  const deplacee = avant.date !== e.date || avant.dateEnd !== e.dateEnd || avant.place !== e.place;
  if (deplacee && animationAVenir(e) && !e.annule) {
    notification = await prevenirToutLeMondeAnimation(
      'Animation déplacée : ' + e.title,
      'L’animation « ' + e.title + ' » a été déplacée.\n' +
      'Avant : ' + dateFrancaise(avant.date) + (avant.place ? ', ' + avant.place : '') + '.\n' +
      'Maintenant : ' + dateFrancaise(e.date) + (e.place ? ', ' + e.place : '') + '.\n' +
      'Nous prévenons tout le monde, intéressés ou non, pour que personne ne se déplace pour rien.');
  }
  res.json({ ok: true, event: e, notification });
});
app.post('/api/events/:id/annuler', requireAuth, requireAdmin, async (req, res) => {
  const e = state.events.find(x => x.id === req.params.id); if (!e) return res.status(404).json({ error: 'Introuvable' });
  const annule = req.body.annule !== false;
  e.annule = annule;
  await save();
  let notification = null;
  if (animationAVenir(e)) {
    notification = await prevenirToutLeMondeAnimation(
      (annule ? 'Animation annulée : ' : 'Animation rétablie : ') + e.title,
      annule
        ? 'L’animation « ' + e.title + ' », prévue le ' + dateFrancaise(e.date) +
          (e.place ? ' à ' + e.place : '') + ', est annulée.\n' +
          'Nous prévenons tout le monde, intéressés ou non, pour que personne ne se déplace pour rien. ' +
          'Merci de votre compréhension, et à très bientôt pour une prochaine animation !'
        : 'Bonne nouvelle : l’animation « ' + e.title + ' », prévue le ' + dateFrancaise(e.date) +
          (e.place ? ' à ' + e.place : '') + ', est rétablie. À très bientôt !');
  }
  res.json({ ok: true, event: e, notification });
});
app.delete('/api/events/:id', requireAuth, requireAdmin, async (req, res) => {
  const e = state.events.find(x => x.id === req.params.id);
  state.events = state.events.filter(x => x.id !== req.params.id); await save();
  let notification = null;
  if (e && animationAVenir(e) && !e.annule) {
    notification = await prevenirToutLeMondeAnimation(
      'Animation annulée : ' + e.title,
      'L’animation « ' + e.title + ' », prévue le ' + dateFrancaise(e.date) +
      (e.place ? ' à ' + e.place : '') + ', est annulée.\n' +
      'Nous prévenons tout le monde, intéressés ou non, pour que personne ne se déplace pour rien. ' +
      'Merci de votre compréhension, et à très bientôt pour une prochaine animation !');
  }
  res.json({ ok: true, notification });
});
// Intéressé / peut-être / pas intéressé (recliquer le même choix l'annule)
app.post('/api/events/:id/interest', requireAuth, async (req, res) => {
  const e = state.events.find(x => x.id === req.params.id);
  if (!e || !estPublie(e)) return res.status(404).json({ error: 'Introuvable' });
  const choice = ['interested','maybe','not'].includes(req.body.choice) ? req.body.choice : null;
  if (!choice) return res.status(400).json({ error: 'Choix invalide' });
  const finEv = e.dateEnd || e.date;
  if (finEv && new Date(finEv + 'T23:59:59').getTime() < new Date().setHours(0,0,0,0))
    return res.status(400).json({ error: 'Événement passé : les réponses sont figées' });
  e.interests = e.interests || [];
  const avant = e.interests.find(i => i.memberId === req.member.id);
  e.interests = e.interests.filter(i => i.memberId !== req.member.id);
  if (!avant || avant.choice !== choice) e.interests.push({ memberId: req.member.id, choice, at: now() });
  await save();
  res.json({ ok: true, interests: e.interests.map(i => ({ ...i, name: memberName(i.memberId) })) });
});
// Photo d'événement envoyée par un adhérent : en attente de validation admin
app.post('/api/events/:id/photos', requireAuth, async (req, res) => {
  const e = state.events.find(x => x.id === req.params.id);
  if (!e || !estPublie(e)) return res.status(404).json({ error: 'Introuvable' });
  const deja = mediaItems.filter(m=>m.eventId && m.authorId===req.member.id).length;
  if (deja >= 60) return res.status(413).json({ error: 'Vous avez déjà envoyé beaucoup de photos. Demandez à un administrateur de supprimer les anciennes.' });
  const r = await createMedia({ kind:'image', title: clean(req.body.title,160) || ('Photo — ' + e.title),
    description: clean(req.body.description,1000), filename: req.body.imageFilename || 'photo-evenement.jpg',
    dataBase64: req.body.imageBase64, thumbBase64: req.body.thumbBase64, authorId: req.member.id,
    visibility:'public', eventId: e.id, status: estSuperAdmin(req.member) ? 'published' : 'pending' });
  if (r.error) return res.status(r.status).json({ error: r.error });
  res.json({ ok: true, media: publicMedia(r.meta), enAttente: r.meta.status === 'pending' });
});
// Annonce urgente épinglée (super admin), expiration automatique
app.post('/api/admin/urgent', requireAuth, requireAdmin, async (req, res) => {
  const title = clean(req.body.title, 160), body = clean(req.body.body, 1000);
  const expiresAt = cleanPublishAt(req.body.expiresAt);
  if (!title) return res.status(400).json({ error: 'Titre obligatoire' });
  if (!expiresAt || expiresAt <= now()) return res.status(400).json({ error: 'Choisissez une date d’expiration future' });
  state.urgent = { id: id(), title, body, level: req.body.level === 'rouge' ? 'rouge' : 'jaune', expiresAt, createdAt: now() };
  await save(); res.json({ ok: true, urgent: state.urgent });
});
app.delete('/api/admin/urgent', requireAuth, requireAdmin, async (req, res) => {
  state.urgent = null; await save(); res.json({ ok: true });
});
app.post('/api/news', requireAuth, requireAdmin, requireDroit('publier'), async (req, res) => {
  const n = { id: id(), title: clean(req.body.title, 160), body: clean(req.body.body, 3000), visibilite: cleanVisibilite(req.body.visibilite), publishAt: cleanPublishAt(req.body.publishAt), draft: !!req.body.draft, createdAt: now() };
  if (!n.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.news.push(n); await save(); res.json({ ok: true, news: n });
});
app.put('/api/news/:id', requireAuth, requireAdmin, async (req, res) => {
  const n = state.news.find(x => x.id === req.params.id); if (!n) return res.status(404).json({ error: 'Introuvable' });
  if (req.body.title !== undefined) n.title = clean(req.body.title, 160);
  if (req.body.body !== undefined) n.body = clean(req.body.body, 3000);
  if (req.body.visibilite !== undefined) n.visibilite = cleanVisibilite(req.body.visibilite);
  if (req.body.publishAt !== undefined) n.publishAt = cleanPublishAt(req.body.publishAt);
  if (req.body.draft !== undefined) n.draft = !!req.body.draft;
  await save(); res.json({ ok: true, news: n });
});
app.delete('/api/news/:id', requireAuth, requireAdmin, async (req, res) => {
  state.news = state.news.filter(x => x.id !== req.params.id); await save(); res.json({ ok: true });
});

/* ---------- Newsletter & photos (v2.0.0) ---------- */
app.get('/api/media', requireAuth, (req, res) => {
  res.json({ media: mediaItems.filter(m=>(m.visibility||'public')==='public' && canSeeMedia(req.member,m)).map(publicMedia), limits: MEDIA_LIMITS, bytes: mediaUsage() });
});
app.post('/api/admin/media', requireAuth, requireAdmin, requireDroit('newsletter'), async (req, res) => {
  const kind = req.body.kind === 'newsletter' ? 'newsletter' : (req.body.kind === 'image' ? 'image' : '');
  if (!kind) return res.status(400).json({ error: 'Type invalide : newsletter ou image' });
  if (!clean(req.body.title,160)) return res.status(400).json({ error: 'Titre obligatoire' });
  const r = await createMedia({ kind, title:req.body.title, description:req.body.description, filename:req.body.filename,
    dataBase64:req.body.dataBase64, thumbBase64:req.body.thumbBase64, authorId:req.member.id, visibility:'public',
    publishAt:req.body.publishAt, draft:!!req.body.draft });
  if (r.error) return res.status(r.status).json({ error:r.error });
  res.json({ ok:true, media:publicMedia(r.meta), bytes:mediaUsage() });
});
async function sendMedia(req, res, thumbWanted) {
  const meta = mediaItems.find(m => m.id === req.params.id);
  if (!meta || !canSeeMedia(req.member, meta) || (thumbWanted && !meta.hasThumb)) return res.status(404).json({ error:'Fichier introuvable' });
  const data = await fetchMediaData(meta.id, thumbWanted);
  if (!data) return res.status(404).json({ error:'Fichier introuvable' });
  const ext = meta.mime === 'application/pdf' ? '.pdf' : '.' + meta.mime.split('/')[1].replace('jpeg','jpg');
  const nom = (meta.filename || (meta.title + ext)).replace(/[^\w.\- ]+/g,'_');
  res.setHeader('Content-Type', thumbWanted ? 'image/jpeg' : meta.mime);
  res.setHeader('Content-Length', data.length);
  res.setHeader('Content-Disposition', 'inline; filename="' + nom + '"');
  res.setHeader('Cache-Control', 'private, max-age=86400');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(data);
}
app.get('/api/media/:id/file', requireAuth, (req,res)=>sendMedia(req,res,false));
app.get('/api/media/:id/thumb', requireAuth, (req,res)=>sendMedia(req,res,true));
app.delete('/api/media/:id', requireAuth, async (req, res) => {
  const meta = mediaItems.find(m=>m.id===req.params.id);
  if (!meta || !(estSuperAdmin(req.member) || meta.authorId===req.member.id || (meta.eventId && estAdminRole(req.member)))) return res.status(404).json({ error:'Fichier introuvable' });
  await deleteMedia(meta.id);
  res.json({ ok:true, bytes:mediaUsage() });
});
app.put('/api/admin/media/:id', requireAuth, requireAdmin, async (req, res) => {
  const meta = mediaItems.find(m=>m.id===req.params.id);
  if (!meta) return res.status(404).json({ error:'Fichier introuvable' });
  if (req.body.title !== undefined) meta.title = clean(req.body.title,160) || meta.title;
  if (req.body.description !== undefined) meta.description = clean(req.body.description,1000);
  if (req.body.publishAt !== undefined) meta.publishAt = cleanPublishAt(req.body.publishAt);
  if (req.body.draft !== undefined) meta.draft = !!req.body.draft;
  await updateMediaMeta(meta);
  res.json({ ok:true, media:publicMedia(meta) });
});
// Validation d'une photo d'événement par un admin ou super admin
app.post('/api/media/:id/validate', requireAuth, requireAdmin, async (req, res) => {
  const meta = mediaItems.find(m=>m.id===req.params.id);
  if (!meta || !meta.eventId) return res.status(404).json({ error:'Fichier introuvable' });
  meta.status = 'published';
  await updateMediaMeta(meta);
  res.json({ ok:true, media:publicMedia(meta) });
});
app.delete('/api/admin/media/:id', requireAuth, requireAdmin, async (req, res) => {
  if (!mediaItems.some(m=>m.id===req.params.id)) return res.status(404).json({ error:'Fichier introuvable' });
  await deleteMedia(req.params.id);
  res.json({ ok:true, bytes:mediaUsage() });
});

// Propositions + commentaires + soutiens
app.post('/api/proposals', requireAuth, async (req, res) => {
  const p = { id: id(), authorId: req.member.id, title: clean(req.body.title, 160), body: clean(req.body.body, 3000), supports: [], comments: [], createdAt: now() };
  if (!p.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.proposals.push(p); await save(); res.json({ ok: true, proposal: p });
});
app.post('/api/proposals/:id/support', requireAuth, async (req, res) => {
  const p = state.proposals.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'Introuvable' });
  const i = p.supports.indexOf(req.member.id);
  if (i >= 0) p.supports.splice(i, 1); else p.supports.push(req.member.id);
  await save(); res.json({ ok: true, supports: p.supports.length, supported: i < 0 });
});
app.post('/api/proposals/:id/comments', requireAuth, async (req, res) => {
  const p = state.proposals.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'Introuvable' });
  const body = clean(req.body.body, 2000); if (!body) return res.status(400).json({ error: 'Commentaire vide' });
  p.comments.push({ id: id(), authorId: req.member.id, body, createdAt: now() }); await save(); res.json({ ok: true });
});
app.delete('/api/proposals/:id', requireAuth, async (req, res) => {
  const p = state.proposals.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'Introuvable' });
  if (p.authorId !== req.member.id && !estSuperAdmin(req.member)) return res.status(403).json({ error: 'Non autorisé' });
  state.proposals = state.proposals.filter(x => x.id !== p.id); await save(); res.json({ ok: true });
});

// Questions au comité + photo de signalement (visible auteur + admins)
async function joindrePhotoSignalement(req, titre, questionId, commentId) {
  if (!req.body.imageBase64) return {};
  const deja = mediaItems.filter(m=>m.kind==='signalement' && m.authorId===req.member.id).length;
  if (deja >= MEDIA_LIMITS.signalementsParMembre) return { status:413, error:'Vous avez déjà ' + deja + ' photos de signalement. Demandez à un administrateur de supprimer les anciennes.' };
  const r = await createMedia({ kind:'signalement', title:titre || 'Photo de signalement', description:'',
    filename:req.body.imageFilename || 'photo-signalement.jpg', dataBase64:req.body.imageBase64,
    thumbBase64:req.body.thumbBase64, authorId:req.member.id, visibility:'committee', questionId, commentId });
  return r.error ? r : { meta:r.meta };
}
async function prevenirAdminsSignalement(req, { titre, body, photo, reponse }) {
  // Push + mail aux administrateurs uniquement (hors auteur), chacun selon
  // les cases « recevoir mail / recevoir push » de sa fiche.
  const admins = state.members.filter(m=>m.active && estAdminRole(m) && m.id!==req.member.id);
  const auteur = (req.member.firstName + ' ' + req.member.lastName).trim();
  const lien = baseUrl(req) + '/?onglet=questions';
  const sujet = (photo ? '📸 Signalement avec photo' : '💬 Nouveau message') + ' — Questions / signalements CHB';
  const texte = auteur + (reponse ? ' a répondu dans' : ' a posté dans') + ' Questions / signalements :\n\n' +
    '« ' + clean(titre,200) + ' »\n' + (body ? clean(body,1000) + '\n' : '') +
    (photo ? '\nUne photo est jointe : elle est visible dans l’application par les administrateurs.\n' : '') +
    '\nOuvrir l’application : ' + lien + '\n\nComité des Habitants Monteux le lac';
  let push = { envoyees:0, destinataires:0 }, mailsEnvoyes = 0, mailsEchoues = 0;
  const pushIds = admins.filter(m=>m.alertSignalementPush !== false).map(m=>m.id);
  try {
    push = await envoyerPush(sujet, auteur + ' : ' + clean(titre,120), '/?onglet=questions',
      { type:'admins' }, { memberIds:pushIds });
  } catch (e) { console.error('Push signalement:', e.message); }
  const mailAdmins = emailConfig().configured ? admins.filter(m=>m.alertSignalementMail !== false && m.email) : [];
  const resultats = await Promise.all(mailAdmins.map(m=>sendEmail(m.email, sujet, texte).catch(e=>({sent:false,reason:e.message}))));
  resultats.forEach(r=>{ if (r.sent) mailsEnvoyes++; else { mailsEchoues++; console.error('Mail signalement:', r.reason); } });
  return { admins: admins.length, pushDestinataires: push.destinataires, pushEnvoyees: push.envoyees,
    mailDestinataires: mailAdmins.length, mailsEnvoyes, mailsEchoues };
}
app.post('/api/questions', requireAuth, async (req, res) => {
  const q = { id: id(), authorId: req.member.id, title: clean(req.body.title, 200), body: clean(req.body.body, 3000), comments: [], createdAt: now() };
  if (!q.title) return res.status(400).json({ error: 'Question obligatoire' });
  const photo = await joindrePhotoSignalement(req, q.title, q.id, null);
  if (photo.error) return res.status(photo.status).json({ error: photo.error });
  state.questions.push(q); await save();
  const alertes = await prevenirAdminsSignalement(req, { titre:q.title, body:q.body, photo:!!photo.meta, reponse:false });
  res.json({ ok: true, question: q, media: photo.meta ? publicMedia(photo.meta) : null, alertes });
});
app.post('/api/questions/:id/comments', requireAuth, async (req, res) => {
  const q = state.questions.find(x => x.id === req.params.id); if (!q) return res.status(404).json({ error: 'Introuvable' });
  const body = clean(req.body.body, 2000);
  if (!body && !req.body.imageBase64) return res.status(400).json({ error: 'Réponse vide' });
  const c = { id: id(), authorId: req.member.id, body, createdAt: now() };
  const photo = await joindrePhotoSignalement(req, q.title, q.id, c.id);
  if (photo.error) return res.status(photo.status).json({ error: photo.error });
  q.comments.push(c); await save();
  const alertes = await prevenirAdminsSignalement(req, { titre:q.title, body, photo:!!photo.meta, reponse:true });
  res.json({ ok: true, media: photo.meta ? publicMedia(photo.meta) : null, alertes });
});
app.delete('/api/questions/:id', requireAuth, async (req, res) => {
  const q = state.questions.find(x => x.id === req.params.id); if (!q) return res.status(404).json({ error: 'Introuvable' });
  if (q.authorId !== req.member.id && !estSuperAdmin(req.member)) return res.status(403).json({ error: 'Non autorisé' });
  for (const m of mediaItems.filter(m=>m.questionId===q.id)) await deleteMedia(m.id);
  state.questions = state.questions.filter(x => x.id !== q.id); await save(); res.json({ ok: true });
});

// Sondages de disponibilité oui/non : créés par les super admins seulement,
// adhérents et admins répondent (vote) sans en proposer.
app.post('/api/polls', requireAuth, requireAdmin, requireDroit('sondages'), async (req, res) => {
  const p = { id: id(), authorId: req.member.id, title: clean(req.body.title, 200), description: clean(req.body.description, 2000), eventId: clean(req.body.eventId, 80) || null, votes: [], publishAt: cleanPublishAt(req.body.publishAt), draft: !!req.body.draft, createdAt: now() };
  if (!p.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.polls.push(p); await save(); res.json({ ok: true, poll: p });
});
app.post('/api/polls/:id/vote', requireAuth, async (req, res) => {
  const p = state.polls.find(x => x.id === req.params.id); if (!p || !estPublie(p)) return res.status(404).json({ error: 'Introuvable' });
  const choice = req.body.choice === 'oui' ? 'oui' : req.body.choice === 'non' ? 'non' : null;
  if (!choice) return res.status(400).json({ error: 'Choix oui/non attendu' });
  p.votes = p.votes.filter(v => v.memberId !== req.member.id);
  p.votes.push({ memberId: req.member.id, choice, at: now() });
  await save();
  res.json({ ok: true, oui: p.votes.filter(v => v.choice === 'oui').length, non: p.votes.filter(v => v.choice === 'non').length });
});
app.put('/api/polls/:id', requireAuth, requireAdmin, async (req, res) => {
  const p = state.polls.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'Introuvable' });
  if (req.body.title !== undefined) p.title = clean(req.body.title, 200);
  if (req.body.description !== undefined) p.description = clean(req.body.description, 2000);
  if (req.body.publishAt !== undefined) p.publishAt = cleanPublishAt(req.body.publishAt);
  if (req.body.draft !== undefined) p.draft = !!req.body.draft;
  await save(); res.json({ ok: true, poll: p });
});
app.delete('/api/polls/:id', requireAuth, async (req, res) => {
  const p = state.polls.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'Introuvable' });
  if (p.authorId !== req.member.id && !estSuperAdmin(req.member)) return res.status(403).json({ error: 'Non autorisé' });
  state.polls = state.polls.filter(x => x.id !== p.id); await save(); res.json({ ok: true });
});


/* ---------- Notifications : abonnement des appareils ---------- */
app.get('/api/push/public-key', requireAuth, (req, res) => res.json({ publicKey: state.vapid.publicKey }));
app.post('/api/push/check', requireAuth, (req, res) => {
  const ep = clean(req.body.endpoint, 1000);
  const connu = !!ep && state.pushSubscriptions.some(x => x.memberId === req.member.id && x.subscription.endpoint === ep);
  res.json({ ok: true, connu });
});
app.post('/api/push/subscribe', requireAuth, async (req, res) => {
  const sub = req.body.subscription;
  if (!sub || !sub.endpoint || !sub.keys || !sub.keys.p256dh || !sub.keys.auth) return res.status(400).json({ error: 'Abonnement invalide' });
  state.pushSubscriptions = state.pushSubscriptions.filter(x => x.subscription.endpoint !== sub.endpoint);
  state.pushSubscriptions.push({ id: id(), memberId: req.member.id, subscription: { endpoint: clean(sub.endpoint, 1000), keys: { p256dh: clean(sub.keys.p256dh, 300), auth: clean(sub.keys.auth, 300) } }, createdAt: now() });
  await save(); res.json({ ok: true, appareils: state.pushSubscriptions.filter(x => x.memberId === req.member.id).length });
});
app.post('/api/push/unsubscribe', requireAuth, async (req, res) => {
  const ep = clean(req.body.endpoint, 1000);
  state.pushSubscriptions = state.pushSubscriptions.filter(x => !(x.memberId === req.member.id && x.subscription.endpoint === ep));
  await save(); res.json({ ok: true });
});
app.post('/api/admin/push', requireAuth, requireAdmin, async (req, res) => {
  const title = clean(req.body.title, 120), body = clean(req.body.body, 300);
  if (!title) return res.status(400).json({ error: 'Titre obligatoire' });
  const r = await envoyerPush(title, body, clean(req.body.url, 300) || '/', req.body.target);
  res.json({ ok: true, ...r });
});
app.get('/api/admin/reminders', requireAuth, requireAdmin, (req, res) => {
  res.json({ reminders: [...state.reminders].sort((a, b) => a.sendAt - b.sendAt), appareilsAbonnes: state.pushSubscriptions.length });
});
app.post('/api/admin/reminders', requireAuth, requireAdmin, async (req, res) => {
  const title = clean(req.body.title, 120), body = clean(req.body.body, 300);
  const sendAt = Number(req.body.sendAt);
  if (!title || !sendAt || sendAt < now() - 60000) return res.status(400).json({ error: 'Titre et date future obligatoires' });
  const target = cleanTarget(req.body.target);
  if (target.type === 'residence' && !target.residence) return res.status(400).json({ error: 'Choisissez la résidence destinataire' });
  if (target.type === 'commission' && !target.commission) return res.status(400).json({ error: 'Choisissez la commission destinataire' });
  const r = { id: id(), title, body, url: clean(req.body.url, 300) || '/', target, sendAt, sentAt: null, createdBy: req.member.id, createdAt: now() };
  state.reminders.push(r); await save(); res.json({ ok: true, reminder: r });
});
app.delete('/api/admin/reminders/sent', requireAuth, requireAdmin, async (req, res) => {
  const avant = state.reminders.length;
  state.reminders = state.reminders.filter(x => !x.sentAt);
  await save(); res.json({ ok: true, supprimes: avant - state.reminders.length });
});
app.delete('/api/admin/reminders/:id', requireAuth, requireAdmin, async (req, res) => {
  state.reminders = state.reminders.filter(x => x.id !== req.params.id); await save(); res.json({ ok: true });
});

/* ---------- v2.4.0 : identité, postes, grades ---------- */
app.put('/api/admin/identite', requireAuth, requirePremier, async (req,res)=>{
  // v2.4.9 : tout est validé AVANT de modifier l'état, pour qu'un logo
  // refusé n'enregistre pas au passage couleurs/dénomination/smiley.
  const corps = req.body || {};
  let smiley;
  if(corps.smileyAdmin!==undefined){
    smiley=cleanSmiley(corps.smileyAdmin);
    if(!smiley) return res.status(400).json({error:'Smiley invalide : choisissez un smiley dans la liste, puis réenregistrez.'});
  }
  let denom;
  if(corps.denomination!==undefined){
    denom=cleanDenomination(corps.denomination);
    if(!denom) return res.status(400).json({error:'Dénomination invalide : un seul mot en lettres (association, club, comité, amicale…), 30 caractères maximum, sans chiffres ni symboles.'});
  }
  for(const champ of ['couleur1','couleur2']){
    if(corps[champ]!==undefined && !/^#[0-9a-fA-F]{6}$/.test(String(corps[champ])))
      return res.status(400).json({error:'Couleur invalide : choisissez la couleur avec la grande pastille, puis réenregistrez.'});
  }
  let logoData;
  if(corps.logoData!==undefined && corps.logoData!==null && corps.supprimerLogo!==true
     && corps.logoMode!=='chb' && corps.logoMode!=='nouici'){
    const brut=String(corps.logoData||'');
    const m=/^data:image\/(png|jpeg|webp|gif);base64,([A-Za-z0-9+/]+={0,2})$/.exec(brut);
    if(!m) return res.status(400).json({error:'Format de logo non accepté : choisissez une image PNG, JPEG, WebP ou GIF (pas un PDF, pas un SVG).'});
    let octets;
    try{ octets=Buffer.from(m[2],'base64').length; }catch(e){ octets=0; }
    if(!octets) return res.status(400).json({error:'Logo illisible : le fichier semble abîmé, choisissez une autre image.'});
    if(octets>500000) return res.status(413).json({error:'Logo trop lourd après réduction ('+Math.round(octets/1000)+' Ko, maximum 500 Ko) : choisissez une image plus petite ou plus simple.'});
    logoData=brut;
  }
  state.association = state.association || {};
  const a=state.association;
  if(corps.couleur1!==undefined) a.couleur1=cleanCouleur(corps.couleur1,a.couleur1||'#4a2390');
  if(corps.couleur2!==undefined) a.couleur2=cleanCouleur(corps.couleur2,a.couleur2||'#7c4dff');
  if(smiley!==undefined){ a.smileyAdmin=smiley; a.smileyAdminChoisi=true; } // choix explicite du Premier de cordée, jamais écrasé par la migration
  if(corps.newsletterPublique!==undefined) a.newsletterPublique=!!corps.newsletterPublique;
  if(denom!==undefined) a.denomination=denom;
  if(corps.supprimerLogo===true || corps.logoData===null){
    // Suppression du logo de l'association : jamais de vide, repli sur
    // le logo Nouici bleu et blanc par défaut.
    a.logoData=null; a.logoMode='nouici';
  } else if(corps.logoMode==='chb' || corps.logoMode==='nouici'){
    a.logoData=null; a.logoMode=corps.logoMode;
  } else if(logoData!==undefined){
    a.logoData=logoData; a.logoMode='perso';
  }
  await save(); res.json({ok:true,association:identiteAssociation()});
});
app.post('/api/admin/newsletter-publique', requireAuth, async (req,res)=>{
  if(!estCordee(req.member)) return res.status(403).json({error:'Réservé au Premier et aux Compagnons de cordée'});
  state.association=state.association||{};
  state.association.newsletterPublique=!!req.body.publique;
  await save(); res.json({ok:true,association:identiteAssociation()});
});
app.put('/api/admin/postes', requireAuth, requirePremier, async (req,res)=>{
  const attributions=Array.isArray(req.body.attributions)?req.body.attributions:[];
  for(const at of attributions){
    const m=state.members.find(x=>x.id===at.memberId);
    if(m) m.postes=cleanPostes(at.postes);
  }
  await save();
  res.json({ok:true,members:state.members.map(publicMember)});
});
app.put('/api/admin/members/:id/grade', requireAuth, requirePremier, async (req,res)=>{
  const m=state.members.find(x=>x.id===req.params.id);
  if(!m) return res.status(404).json({error:'Introuvable'});
  const erreurGrade=appliquerGrade(m, req.body.grade, req.member, req.body.droitsAdmin, req.body.postes);
  if(erreurGrade) return res.status(erreurGrade.includes('compte principal')?400:403).json({error:erreurGrade});
  await save(); res.json({ok:true,member:publicMember(m)});
});

/* ---------- Administration ---------- */
app.get('/api/admin/members', requireAuth, requireAdmin, (req, res) => {
  res.json({ members: state.members.map(publicMember).sort((a, b) => (a.lastName + a.firstName).localeCompare(b.lastName + b.firstName, 'fr')),
    residences: residencesConnues(), commissions: commissionsConnues() });
});
app.get('/api/admin/residences', requireAuth, requireAdmin, (req, res) => res.json({ residences: residencesConnues() }));
app.get('/api/admin/commissions', requireAuth, requireAdmin, (req, res) => res.json({ commissions: commissionsConnues() }));
// État de l'email automatique, sans jamais exposer la clé API
app.get('/api/admin/email-status', requireAuth, requireSuperAdmin, (req, res) => res.json(emailConfig()));
// Avertissement non bloquant : email ou téléphone déjà présents chez un
// autre adhérent (un couple peut partager la même adresse pour l'appli).
function avertissementsDoublons(email, phone, exclureId) {
  const avertissements = [];
  const tel = String(phone || '').replace(/\D/g, '');
  state.members.forEach(m => {
    if (m.id === exclureId) return;
    const nom = (m.firstName + ' ' + m.lastName).trim();
    if (email && m.email === email)
      avertissements.push('Email déjà utilisé par ' + nom + ' (partage possible, non bloquant)');
    if (tel.length >= 6 && String(m.phone || '').replace(/\D/g, '') === tel)
      avertissements.push('Téléphone déjà utilisé par ' + nom + ' (partage possible, non bloquant)');
  });
  return avertissements;
}
/* Import d'une liste d'adhérents Excel (.xlsx) ou CSV.
   Colonnes reconnues, dans n'importe quel ordre : prénom, nom, email,
   téléphone, résidence, sexe, date de naissance, propriétaire/locataire,
   commissions (séparées par des virgules), type (personne/famille).
   Ligne sans nom ni prénom ignorée ; email invalide ignoré mais la
   personne est créée sans compte si elle a un nom ; doublons signalés
   en avertissement, jamais bloquants. Aucune invitation envoyée. */
const zlib = require('zlib');
function lireZipEntrees(buf) {
  const entrees = {};
  let i = 0;
  while (i + 30 <= buf.length) {
    if (buf.readUInt32LE(i) !== 0x04034b50) break;
    const methode = buf.readUInt16LE(i + 8);
    const tailleComp = buf.readUInt32LE(i + 18);
    const nomLen = buf.readUInt16LE(i + 26);
    const extraLen = buf.readUInt16LE(i + 28);
    const nom = buf.slice(i + 30, i + 30 + nomLen).toString('utf8');
    const debut = i + 30 + nomLen + extraLen;
    const donnees = buf.slice(debut, debut + tailleComp);
    try {
      entrees[nom] = methode === 8 ? zlib.inflateRawSync(donnees) : donnees;
    } catch {}
    i = debut + tailleComp;
  }
  return entrees;
}
function texteXml(s) {
  return String(s || '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'").replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n))
    .replace(/&amp;/g, '&');
}
function lignesXlsx(buf) {
  const entrees = lireZipEntrees(buf);
  const partages = [];
  if (entrees['xl/sharedStrings.xml']) {
    const xml = entrees['xl/sharedStrings.xml'].toString('utf8');
    xml.split(/<si>/).slice(1).forEach(si => {
      partages.push([...si.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(m => texteXml(m[1])).join(''));
    });
  }
  const nomFeuille = Object.keys(entrees).find(n => /^xl\/worksheets\/sheet\d+\.xml$/.test(n));
  if (!nomFeuille) return [];
  const xml = entrees[nomFeuille].toString('utf8');
  const lignes = [];
  for (const rowMatch of xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)) {
    const cellules = [];
    for (const c of rowMatch[1].matchAll(/<c\s+([^>]*)>([\s\S]*?)<\/c>/g)) {
      const attrs = c[1], contenu = c[2];
      const ref = (attrs.match(/r="([A-Z]+)\d+"/) || [])[1] || '';
      let col = 0;
      for (const ch of ref) col = col * 26 + (ch.charCodeAt(0) - 64);
      col = Math.max(0, col - 1);
      let valeur = '';
      if (/t="s"/.test(attrs)) {
        const v = (contenu.match(/<v>([^<]*)<\/v>/) || [])[1];
        valeur = partages[parseInt(v, 10)] || '';
      } else if (/t="inlineStr"/.test(attrs)) {
        valeur = [...contenu.matchAll(/<t[^>]*>([^<]*)<\/t>/g)].map(m => texteXml(m[1])).join('');
      } else {
        valeur = texteXml((contenu.match(/<v>([^<]*)<\/v>/) || [])[1] || '');
      }
      cellules[col] = valeur.trim();
    }
    lignes.push(cellules);
  }
  return lignes;
}
function lignesCsv(texte) {
  const lignesBrutes = String(texte).replace(/^\uFEFF/, '').split(/\r?\n/).filter(l => l.trim());
  if (!lignesBrutes.length) return [];
  const sep = (lignesBrutes[0].match(/;/g) || []).length >= (lignesBrutes[0].match(/,/g) || []).length ? ';' : ',';
  return lignesBrutes.map(l => {
    const cellules = []; let courant = '', guillemets = false;
    for (let i = 0; i < l.length; i++) {
      const ch = l[i];
      if (guillemets) {
        if (ch === '"' && l[i + 1] === '"') { courant += '"'; i++; }
        else if (ch === '"') guillemets = false;
        else courant += ch;
      } else if (ch === '"') guillemets = true;
      else if (ch === sep) { cellules.push(courant.trim()); courant = ''; }
      else courant += ch;
    }
    cellules.push(courant.trim());
    return cellules;
  });
}
function cleColonne(s) {
  return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z]/g, '');
}
app.post('/api/admin/members/import', requireAuth, requireSuperAdmin, async (req, res) => {
  const nomFichier = clean(req.body.filename, 200).toLowerCase();
  const base64 = String(req.body.dataBase64 || '');
  if (!base64) return res.status(400).json({ error: 'Aucun fichier reçu' });
  const buf = Buffer.from(base64, 'base64');
  if (buf.length > 5 * 1024 * 1024) return res.status(413).json({ error: 'Fichier trop gros (5 Mo maximum)' });
  let lignes;
  try {
    lignes = nomFichier.endsWith('.csv') || nomFichier.endsWith('.txt')
      ? lignesCsv(buf.toString('utf8')) : lignesXlsx(buf);
  } catch { lignes = []; }
  if (lignes.length < 2)
    return res.status(400).json({ error: 'Fichier illisible ou vide : première ligne = titres des colonnes, puis une ligne par adhérent (.xlsx ou .csv)' });
  const alias = {
    prenom: 'firstName', firstname: 'firstName', nom: 'lastName', lastname: 'lastName',
    email: 'email', mail: 'email', courriel: 'email',
    telephone: 'phone', tel: 'phone', portable: 'phone', mobile: 'phone',
    residence: 'residence', batiment: 'residence', immeuble: 'residence',
    sexe: 'sexe', genre: 'sexe',
    datedenaissance: 'birthDate', naissance: 'birthDate',
    proprietairelocataire: 'tenure', tenure: 'tenure', statut: 'tenure',
    commissions: 'commissions', commission: 'commissions',
    type: 'membership', adhesion: 'membership', typedadhesion: 'membership',
  };
  const colonnes = lignes[0].map(h => alias[cleColonne(h)] || null);
  if (!colonnes.includes('firstName') && !colonnes.includes('lastName'))
    return res.status(400).json({ error: 'Colonnes prénom et/ou nom introuvables dans la première ligne' });
  let crees = 0, ignores = 0;
  const avertissements = [];
  for (const cellules of lignes.slice(1)) {
    const brut = {};
    colonnes.forEach((champ, i) => { if (champ) brut[champ] = clean(cellules[i], 300); });
    if (!brut.firstName && !brut.lastName) { ignores++; continue; }
    const email = (brut.email || '').toLowerCase();
    const m = { id: id(), firstName: clean(brut.firstName, 80), lastName: clean(brut.lastName, 80),
      residence: normalizeResidence(brut.residence), phone: clean(brut.phone, 40),
      email: validEmail(email) ? email : '',
      membership: /famille/i.test(brut.membership || '') ? 'famille' : 'personne',
      familyHeadId: null,
      sexe: /^(f|femme|fille)$/i.test(brut.sexe || '') ? 'F' : /^(h|homme|garcon|garçon)$/i.test(brut.sexe || '') ? 'H' : '',
      birthDate: cleanBirthDate(brut.birthDate),
      tenure: /propri/i.test(brut.tenure || '') ? 'proprietaire' : /loca/i.test(brut.tenure || '') ? 'locataire' : '',
      commissions: normalizeCommissions(String(brut.commissions || '').split(/[,;]/)),
      alertSignalementMail: true, alertSignalementPush: true,
      role: 'adherent', active: true, createdAt: now(), lastLoginAt: null };
    avertissements.push(...avertissementsDoublons(m.email, m.phone, null)
      .map(a => (m.firstName + ' ' + m.lastName).trim() + ' : ' + a));
    if (brut.email && !m.email)
      avertissements.push((m.firstName + ' ' + m.lastName).trim() + ' : email invalide ignoré (' + brut.email + ')');
    state.members.push(m);
    crees++;
  }
  await save();
  res.json({ ok: true, crees, ignores, avertissements: avertissements.slice(0, 50) });
});
app.post('/api/admin/members', requireAuth, requireSuperAdmin, async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
  if (req.body.membership === 'famille-membre') return res.status(400).json({ error: 'Un membre rattaché s’ajoute depuis la fiche du référent famille' });
  const m = { id: id(), firstName: clean(req.body.firstName, 80), lastName: clean(req.body.lastName, 80),
    residence: normalizeResidence(req.body.residence), phone: clean(req.body.phone, 40), email,
    membership: req.body.membership === 'famille' ? 'famille' : 'personne', familyHeadId: null,
    sexe: cleanSexe(req.body.sexe), birthDate: cleanBirthDate(req.body.birthDate), tenure: cleanTenure(req.body.tenure),
    commissions: normalizeCommissions(req.body.commissions),
    alertSignalementMail: cleanAlertPref(req.body.alertSignalementMail), alertSignalementPush: cleanAlertPref(req.body.alertSignalementPush),
    grade: req.body.grade!==undefined ? cleanGrade(req.body.grade) : gradeDepuisRole(cleanRole(req.body.role)), postes: cleanPostes(req.body.postes), droitsAdmin: null, active: true, createdAt: now(), lastLoginAt: null };
  m.role = roleDepuisGrade(m.grade);
  if(m.grade==='admin') m.droitsAdmin = req.body.droitsAdmin!==undefined ? cleanDroits(req.body.droitsAdmin) : droitsDefautAdmin();
  if (!m.firstName && !m.lastName) return res.status(400).json({ error: 'Nom ou prénom obligatoire' });
  const avertissements = avertissementsDoublons(m.email, m.phone, null);
  state.members.push(m); await save();
  res.json({ ok: true, member: publicMember(m), avertissements });
});
// Ajouter un membre à la famille d'un référent : même invitation, même
// interface, aucun paiement supplémentaire (20 € portés par le référent).
app.post('/api/admin/members/:id/family-members', requireAuth, requireSuperAdmin, async (req, res) => {
  const head = state.members.find(x => x.id === req.params.id); if (!head) return res.status(404).json({ error: 'Introuvable' });
  if (estRattache(head)) return res.status(400).json({ error: 'Ce membre est déjà rattaché à une famille : ajoutez le nouveau membre depuis la fiche du référent' });
  if (head.membership !== 'famille') return res.status(400).json({ error: 'Passez d’abord ce membre en adhésion famille (20 €), puis ajoutez les membres de sa famille' });
  const email = clean(req.body.email, 200).toLowerCase();
  // v1.3.0 : email facultatif pour un membre rattaché (enfant sans email ni
  // téléphone) : il figure dans les listes et statistiques, sans compte de
  // connexion, jusqu'à ce qu'un email lui soit ajouté.
  if (email && !validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
  const m = { id: id(), firstName: clean(req.body.firstName, 80), lastName: clean(req.body.lastName, 80),
    residence: normalizeResidence(req.body.residence !== undefined && clean(req.body.residence, 160) ? req.body.residence : head.residence),
    phone: clean(req.body.phone, 40), email,
    membership: 'famille-membre', familyHeadId: head.id,
    sexe: cleanSexe(req.body.sexe), birthDate: cleanBirthDate(req.body.birthDate), tenure: cleanTenure(req.body.tenure),
    commissions: normalizeCommissions(req.body.commissions), alertSignalementMail: true, alertSignalementPush: true,
    role: 'adherent', active: true, createdAt: now(), lastLoginAt: null };
  if (!m.firstName && !m.lastName) return res.status(400).json({ error: 'Nom ou prénom obligatoire' });
  const avertissements = avertissementsDoublons(m.email, m.phone, null);
  state.members.push(m); await save();
  if (!email) return res.json({ ok: true, member: publicMember(m), avertissements, link: null, emailSent: false, emailReason: 'Membre sans email : aucun compte de connexion, il figure dans les listes et les statistiques.', expiresInDays: INVITE_DAYS });
  const r = await deliverLink(req, m, 'invite');
  res.json({ ok: true, member: publicMember(m), avertissements, link: r.link, emailSent: r.emailSent, emailReason: r.emailReason, expiresInDays: INVITE_DAYS });
});
// Enfant rattaché à un adhérent, quelle que soit son adhésion (personne
// 15 € comprise : la famille ne compte que les adultes). Ni compte de
// connexion, ni cotisation, ni propriétaire/locataire : il apparaît dans
// les statistiques (Enfants, quel que soit son sexe) et la pyramide.
function ageAns(birthDate) {
  if (!birthDate) return null;
  const n = new Date(birthDate + 'T00:00:00'), a = new Date();
  let age = a.getFullYear() - n.getFullYear();
  if (a < new Date(a.getFullYear(), n.getMonth(), n.getDate())) age--;
  return age;
}
function lireEnfant(body, existant) {
  const e = existant || {};
  if (body.firstName !== undefined) e.firstName = clean(body.firstName, 80);
  if (body.lastName !== undefined) e.lastName = clean(body.lastName, 80);
  if (body.sexe !== undefined) e.sexe = cleanSexe(body.sexe);
  if (body.birthDate !== undefined) e.birthDate = cleanBirthDate(body.birthDate);
  return e;
}
app.post('/api/admin/members/:id/enfants', requireAuth, requireSuperAdmin, async (req, res) => {
  const parent = state.members.find(x => x.id === req.params.id);
  if (!parent) return res.status(404).json({ error: 'Adhérent introuvable' });
  const e = lireEnfant(req.body, { id: id(), parentId: parent.id, firstName: '', lastName: '', sexe: '', birthDate: '', createdAt: now() });
  if (!e.firstName && !e.lastName) return res.status(400).json({ error: 'Prénom ou nom de l’enfant obligatoire' });
  const age = ageAns(e.birthDate);
  if (age !== null && age >= 18) return res.status(400).json({ error: 'Cet enfant a 18 ans ou plus : ajoutez-le comme membre de la famille ou personne seule, pas comme enfant rattaché' });
  state.enfants = state.enfants || []; state.enfants.push(e); await save();
  res.json({ ok: true, enfant: e, parent: publicMember(parent) });
});
app.put('/api/admin/enfants/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const e = (state.enfants || []).find(x => x.id === req.params.id);
  if (!e) return res.status(404).json({ error: 'Enfant introuvable' });
  lireEnfant(req.body, e);
  if (!e.firstName && !e.lastName) return res.status(400).json({ error: 'Prénom ou nom de l’enfant obligatoire' });
  const age = ageAns(e.birthDate);
  if (age !== null && age >= 18) return res.status(400).json({ error: 'Cet enfant a 18 ans ou plus : ajoutez-le comme membre de la famille ou personne seule, pas comme enfant rattaché' });
  await save(); res.json({ ok: true, enfant: e });
});
app.delete('/api/admin/enfants/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const avant = (state.enfants || []).length;
  state.enfants = (state.enfants || []).filter(x => x.id !== req.params.id);
  if (state.enfants.length === avant) return res.status(404).json({ error: 'Enfant introuvable' });
  await save(); res.json({ ok: true });
});
// Détacher un membre rattaché : il devient personne seule (15 €)
app.post('/api/admin/members/:id/detach', requireAuth, requireSuperAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  if (!estRattache(m)) return res.status(400).json({ error: 'Ce membre n’est rattaché à aucune famille' });
  m.familyHeadId = null; m.membership = 'personne';
  await save(); res.json({ ok: true, member: publicMember(m) });
});
// Transférer le rôle de référent à un membre rattaché (départ d'un conjoint…)
app.post('/api/admin/members/:id/transfer-head', requireAuth, requireSuperAdmin, async (req, res) => {
  const head = state.members.find(x => x.id === req.params.id); if (!head) return res.status(404).json({ error: 'Introuvable' });
  const nouveau = state.members.find(x => x.id === clean(req.body.newHeadId, 80));
  if (!nouveau || nouveau.familyHeadId !== head.id) return res.status(400).json({ error: 'Le nouveau référent doit être un membre rattaché à cette famille' });
  membresFamille(head.id).forEach(m => { if (m.id !== nouveau.id) m.familyHeadId = nouveau.id; });
  nouveau.familyHeadId = null; nouveau.membership = 'famille';
  head.membership = 'famille-membre'; head.familyHeadId = nouveau.id;
  await save(); res.json({ ok: true, member: publicMember(nouveau) });
});
// Désactiver le référent famille désactive toute la famille : la
// cotisation famille (20 €) est portée par lui, s'il ne paie plus ou
// s'il part, le conjoint rattaché et les enfants suivent. Désactiver
// un membre rattaché seul reste possible. Pour garder un conjoint
// adhérent quand le référent part : le détacher ou le passer référent
// avant de désactiver.
function desactiverMembreEtFamille(m) {
  const ids = new Set([m.id]);
  if (!estRattache(m)) membresFamille(m.id).forEach(x => ids.add(x.id));
  state.members.forEach(x => { if (ids.has(x.id)) x.active = false; });
  state.sessions = state.sessions.filter(x => !ids.has(x.memberId));
  return ids.size;
}
app.put('/api/admin/members/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  ['firstName', 'lastName', 'phone'].forEach(k => { if (req.body[k] !== undefined) m[k] = clean(req.body[k], 160); });
  if (req.body.residence !== undefined) m.residence = normalizeResidence(req.body.residence);
  if (req.body.sexe !== undefined) m.sexe = cleanSexe(req.body.sexe);
  if (req.body.birthDate !== undefined) m.birthDate = cleanBirthDate(req.body.birthDate);
  if (req.body.tenure !== undefined) m.tenure = cleanTenure(req.body.tenure);
  if (req.body.commissions !== undefined) m.commissions = normalizeCommissions(req.body.commissions);
  if (req.body.alertSignalementMail !== undefined) m.alertSignalementMail = !!req.body.alertSignalementMail;
  if (req.body.alertSignalementPush !== undefined) m.alertSignalementPush = !!req.body.alertSignalementPush;
  if (req.body.email !== undefined) {
    const email = clean(req.body.email, 200).toLowerCase();
    if (email && !validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
    if (!email && !estRattache(m)) return res.status(400).json({ error: 'Seul un membre rattaché à une famille peut être sans email' });
    m.email = email;
  }
  if (req.body.membership !== undefined) {
    const voulu = req.body.membership === 'famille' ? 'famille' : 'personne';
    if (estRattache(m) && voulu !== m.membership) return res.status(400).json({ error: 'Membre rattaché à une famille : détachez-le d’abord pour changer son type d’adhésion' });
    if (m.membership === 'famille' && voulu === 'personne' && membresFamille(m.id).length)
      return res.status(400).json({ error: 'Ce référent a des membres rattachés : détachez-les ou transférez le rôle de référent avant de repasser en personne seule' });
    if (!estRattache(m)) m.membership = voulu;
  }
  if (req.body.grade !== undefined || req.body.role !== undefined) {
    // Grade = seul titre visible ; l'ancien champ role reste accepté en
    // entrée pour compatibilité, converti en grade sans écraser Premier.
    let gradeVoulu = req.body.grade !== undefined ? cleanGrade(req.body.grade)
      : (m.grade==='premier' && cleanRole(req.body.role)==='superadmin') ? 'premier'
      : gradeDepuisRole(cleanRole(req.body.role));
    const erreurGrade = appliquerGrade(m, gradeVoulu, req.member, req.body.droitsAdmin, req.body.postes);
    if(erreurGrade) return res.status(erreurGrade.includes('compte principal')?400:403).json({ error: erreurGrade });
  } else {
    if(req.body.postes!==undefined) m.postes=cleanPostes(req.body.postes);
    if(req.body.droitsAdmin!==undefined && m.grade==='admin') m.droitsAdmin=cleanDroits(req.body.droitsAdmin);
  }
  if (req.body.active !== undefined) {
    if (m.email === ADMIN_EMAIL && !req.body.active)
      return res.status(400).json({ error: 'Le compte principal ne peut pas être désactivé' });
    if (m.id === req.member.id && !req.body.active) return res.status(400).json({ error: 'Vous ne pouvez pas vous désactiver vous-même' });
    if (req.body.active) m.active = true;
    else desactiverMembreEtFamille(m);
  }
  await save();
  res.json({ ok: true, member: publicMember(m),
    avertissements: avertissementsDoublons(m.email, m.phone, m.id) });
});
app.post('/api/admin/members/:id/invite', requireAuth, requireSuperAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  if (!m.active) return res.status(400).json({ error: 'Compte désactivé : réactivez-le avant d’envoyer une invitation' });
  if (!m.email) return res.status(400).json({ error: 'Ce membre est sans email : ajoutez un email à sa fiche pour lui créer un compte' });
  const r = await deliverLink(req, m, 'invite');
  // Le lien est toujours rendu à l'admin : secours si l'email n'est pas configuré ou échoue
  res.json({ ok: true, link: r.link, emailSent: r.emailSent, emailReason: r.emailReason, expiresInDays: INVITE_DAYS });
});
app.delete('/api/admin/members/:id', requireAuth, requireSuperAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  if (m.email === ADMIN_EMAIL) return res.status(400).json({ error: 'Le compte principal ne peut pas être supprimé' });
  if (m.id === req.member.id) return res.status(400).json({ error: 'Vous ne pouvez pas vous supprimer vous-même' });
  // Supprimer un référent supprime toute la famille, jamais sans confirmation
  // explicite listant les membres concernés.
  const rattaches = membresFamille(m.id);
  const confirme = req.query.confirmFamily === '1' || (req.body && req.body.confirmFamily === true);
  if (rattaches.length && !confirme) {
    return res.status(409).json({ error: 'Ce membre est référent d’une famille : sa suppression supprimera aussi ses membres rattachés. Confirmez explicitement.',
      familyMembers: rattaches.map(x => ({ id: x.id, name: (x.firstName + ' ' + x.lastName).trim() })) });
  }
  if (rattaches.some(x => x.id === req.member.id)) return res.status(400).json({ error: 'Vous faites partie de cette famille : vous ne pouvez pas la supprimer' });
  const ids = new Set([m.id, ...rattaches.map(x => x.id)]);
  state.members = state.members.filter(x => !ids.has(x.id));
  state.sessions = state.sessions.filter(s => !ids.has(s.memberId));
  state.tokens = state.tokens.filter(t => !ids.has(t.memberId));
  state.pushSubscriptions = state.pushSubscriptions.filter(x => !ids.has(x.memberId));
  state.enfants = (state.enfants || []).filter(e => !ids.has(e.parentId));
  await save(); res.json({ ok: true, supprimes: ids.size });
});
function calculerStats() {
  const active = state.members.filter(m => m.active);
  // Comptage par foyer : 20 € par famille (référent), 15 € par personne
  // seule, 0 € pour les membres rattachés. Un foyer famille compte dès
  // qu'au moins un de ses membres (référent ou rattaché) est actif.
  const familles = state.members.filter(m => m.membership === 'famille' && !estRattache(m) &&
    (m.active || membresFamille(m.id).some(x => x.active))).length;
  const personnes = active.filter(m => m.membership === 'personne').length;
  const membresRattaches = active.filter(m => estRattache(m)).length;
  // Résidences : personnes actives et foyers, formes fusionnées (casse/accents)
  const parResidence = {}, parResidenceFoyers = {}, formes = {};
  const forme = (r) => { const k = residenceKey(r || ''); if (!formes[k]) formes[k] = r || '(non renseignée)'; return formes[k]; };
  active.forEach(m => { const r = forme(m.residence); parResidence[r] = (parResidence[r] || 0) + 1; });
  active.filter(m => !estRattache(m)).forEach(m => { const r = forme(m.residence); parResidenceFoyers[r] = (parResidenceFoyers[r] || 0) + 1; });
  // v1.3.0 : sexe, propriétaire/locataire, pyramide des âges (champs optionnels)
  const parSexe = { F: 0, H: 0, A: 0, enfants: 0, nonRenseigne: 0 };
  const parTenure = { proprietaire: 0, locataire: 0, nonRenseigne: 0 };
  const tranches = [[0,17,'0-17 ans'],[18,29,'18-29 ans'],[30,44,'30-44 ans'],[45,59,'45-59 ans'],[60,74,'60-74 ans'],[75,999,'75 ans et +']];
  const pyramide = tranches.map(t => ({ tranche: t[2], F: 0, H: 0, enfants: 0, enfantsH: 0, enfantsF: 0, enfantsAutre: 0, autre: 0 }));
  let agesRenseignes = 0, sansEmail = 0;
  const aujourdhui = new Date();
  active.forEach(m => {
    parSexe[m.sexe === 'F' ? 'F' : m.sexe === 'H' ? 'H' : m.sexe === 'A' ? 'A' : 'nonRenseigne']++;
    parTenure[m.tenure === 'proprietaire' ? 'proprietaire' : m.tenure === 'locataire' ? 'locataire' : 'nonRenseigne']++;
    if (!m.email) sansEmail++;
    if (m.birthDate) {
      const n = new Date(m.birthDate + 'T00:00:00');
      let age = aujourdhui.getFullYear() - n.getFullYear();
      if (aujourdhui < new Date(aujourdhui.getFullYear(), n.getMonth(), n.getDate())) age--;
      const i = tranches.findIndex(t => age >= t[0] && age <= t[1]);
      if (i >= 0) { agesRenseignes++; pyramide[i][m.sexe === 'F' ? 'F' : m.sexe === 'H' ? 'H' : 'autre']++; }
    }
  });
  // Enfants rattachés à un adhérent actif : catégorie Enfants quel que
  // soit leur sexe, pyramide des âges, jamais propriétaire/locataire,
  // ni foyer, ni cotisation, ni commission.
  const enfantsRattaches = (state.enfants || []).filter(e => active.some(m => m.id === e.parentId));
  parSexe.enfants = enfantsRattaches.length;
  enfantsRattaches.forEach(e => {
    const age = ageAns(e.birthDate);
    if (age === null) return;
    const i = tranches.findIndex(t => age >= t[0] && age <= t[1]);
    if (i >= 0) { agesRenseignes++; pyramide[i].enfants++;
      pyramide[i][e.sexe === 'H' ? 'enfantsH' : e.sexe === 'F' ? 'enfantsF' : 'enfantsAutre']++; }
  });
  const parCommission = {}; let sansCommission = 0;
  active.forEach(m => { const cs = m.commissions || []; if (!cs.length) sansCommission++;
    cs.forEach(c=>{ parCommission[c]=(parCommission[c]||0)+1; }); });
  const moisCourant = aujourdhui.getMonth();
  const anniversaires = [];
  active.forEach(m => {
    if (!m.birthDate) return;
    const n = new Date(m.birthDate + 'T00:00:00');
    if (n.getMonth() === moisCourant) anniversaires.push({
      nom: (m.firstName + ' ' + m.lastName).trim(), jour: n.getDate(),
      age: aujourdhui.getFullYear() - n.getFullYear(), enfant: false });
  });
  enfantsRattaches.forEach(e => {
    if (!e.birthDate) return;
    const n = new Date(e.birthDate + 'T00:00:00');
    if (n.getMonth() === moisCourant) anniversaires.push({
      nom: (e.firstName + ' ' + e.lastName).trim(), jour: n.getDate(),
      age: aujourdhui.getFullYear() - n.getFullYear(), enfant: true });
  });
  anniversaires.sort((a, b) => a.jour - b.jour || a.nom.localeCompare(b.nom, 'fr'));
  return { total: state.members.length, actifs: active.length, familles, personnes, membresRattaches, anniversaires,
    parCommission, sansCommission, commissions: commissionsConnues(),
    parSexe, parTenure, pyramide, agesRenseignes, sansEmail, enfants: enfantsRattaches.length,
    foyers: familles + personnes,
    cotisationsAttendues: familles * 20 + personnes * 15,
    administrateurs: active.filter(estAdminRole).length,
    admins: active.filter(m => m.grade === 'admin').length,
    premiersDeCordee: active.filter(m => m.grade === 'premier').length,
    compagnonsDeCordee: active.filter(m => m.grade === 'compagnon').length,
    adherents: active.filter(m => !m.grade || m.grade === 'adherent').length,
    evenementsInterets:[...state.events].sort((a,b)=>(b.date||'').localeCompare(a.date||'')).map(e=>({id:e.id,title:e.title,date:e.date,visibilite:e.visibilite||'prive',theme:e.theme||'autre',commission:e.commission||'',interets:comptesInterets(e)})), parResidence, parResidenceFoyers, propositions: state.proposals.length, questions: state.questions.length, sondages: state.polls.length, appareilsAbonnes: state.pushSubscriptions.length };
}
app.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => res.json(calculerStats()));

/* ---------- Utilisation par compte (compte principal uniquement) ---------- */
function usageCompte(memberId) {
  if (!state.usage) state.usage = {};
  if (!state.usage[memberId]) state.usage[memberId] = { lastSeenAt: null, lastTab: '', totalSeconds: 0, sessions: {}, tabs: {} };
  return state.usage[memberId];
}
app.post('/api/usage', requireAuth, async (req, res) => {
  if (req.vueSimulee) return res.json({ ok: true, simule: true }); // rien enregistré en vue simulée
  const u = usageCompte(req.member.id);
  const tab = clean(req.body.tab, 40);
  const seconds = Math.max(0, Math.min(90, Number(req.body.seconds) || 0));
  const sessionId = clean(req.body.sessionId, 80) || 'inconnue';
  u.lastSeenAt = now();
  if (tab) {
    u.lastTab = tab;
    if (!u.tabs[tab]) u.tabs[tab] = { views: 0, seconds: 0 };
    if (req.body.view) u.tabs[tab].views += 1;
    u.tabs[tab].seconds += seconds;
  }
  u.totalSeconds += seconds;
  if (!u.sessions[sessionId]) u.sessions[sessionId] = { firstAt: now(), lastAt: now(), seconds: 0 };
  u.sessions[sessionId].lastAt = now();
  u.sessions[sessionId].seconds += seconds;
  await save();
  res.json({ ok: true });
});
app.get('/api/admin/utilisation', requireAuth, (req, res) => {
  if (req.vueSimulee || req.member.email !== ADMIN_EMAIL)
    return res.status(403).json({ error: 'Réservé au compte principal' });
  const lignes = state.members.map(m => {
    const u = (state.usage || {})[m.id] || { lastSeenAt: null, lastTab: '', totalSeconds: 0, sessions: {}, tabs: {} };
    const sessions = Object.values(u.sessions || {});
    return {
      id: m.id, nom: (m.firstName + ' ' + m.lastName).trim(), email: m.email, grade: GRADES.includes(m.grade) ? m.grade : gradeDepuisRole(m.role), active: m.active,
      lastLoginAt: m.lastLoginAt, loginCount: m.loginCount || 0,
      lastSeenAt: u.lastSeenAt, lastTab: u.lastTab, totalSeconds: u.totalSeconds || 0,
      sessions: sessions.length,
      moyenneSession: sessions.length ? Math.round((u.totalSeconds || 0) / sessions.length) : 0,
      tabs: u.tabs || {},
    };
  }).sort((a, b) => (b.lastSeenAt || 0) - (a.lastSeenAt || 0));
  res.json({ lignes });
});

/* ---------- v2.3.0 : exports PDF (statistiques, liste des adhérents) ---------- */
function pdfEchapper(t) {
  return String(t == null ? '' : t).replace(/œ/g, 'oe').replace(/Œ/g, 'OE').replace(/€/g, 'EUR')
    .replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/–|—/g, '-').replace(/…/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
}
// lignes : { texte, taille, gras, couleur:[r,g,b], espaceAvant }
function genererPdf(titre, lignes) {
  const pages = [[]]; let y = 800;
  const ajouter = (l) => {
    const h = (l.taille || 11) + 6 + (l.espaceAvant || 0);
    if (y - h < 48) { pages.push([]); y = 800; }
    y -= (l.espaceAvant || 0);
    pages[pages.length - 1].push({ ...l, y });
    y -= (l.taille || 11) + 6;
  };
  ajouter({ texte: titre, taille: 19, gras: true, couleur: [0.10, 0.42, 0.66] });
  ajouter({ texte: 'Comité des habitants de Beaulieu (Monteux) — ' +
    new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }),
    taille: 10, couleur: [0.42, 0.49, 0.55] });
  // Retour à la ligne automatique : aucune ligne ne dépasse la page
  lignes.forEach(l => {
    const maxChars = Math.max(30, Math.floor(495 / ((l.taille || 11) * 0.52)));
    const mots = String(l.texte).split(' ');
    let courant = '';
    const morceaux = [];
    mots.forEach(mot => {
      if (courant && (courant + ' ' + mot).length > maxChars) { morceaux.push(courant); courant = '    ' + mot; }
      else courant = courant ? courant + ' ' + mot : mot;
    });
    if (courant) morceaux.push(courant);
    morceaux.forEach((texte, i) => ajouter({ ...l, texte, espaceAvant: i === 0 ? (l.espaceAvant || 0) : 0 }));
  });
  const objets = [];
  const ajouterObjet = (contenu) => { objets.push(contenu); return objets.length; };
  const fontNormale = ajouterObjet('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontGrasse = ajouterObjet('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pagesIds = [];
  pages.forEach((page, pi) => {
    let flux = '0.10 0.42 0.66 rg 0 822 595 20 re f\n';
    page.forEach(l => {
      const c = l.couleur || [0.12, 0.16, 0.20];
      flux += c.join(' ') + ' rg BT /' + (l.gras ? 'F2' : 'F1') + ' ' + (l.taille || 11) +
        ' Tf 48 ' + l.y + ' Td (' + pdfEchapper(l.texte) + ') Tj ET\n';
    });
    flux += '0.42 0.49 0.55 rg BT /F1 9 Tf 48 30 Td (Page ' + (pi + 1) + ' / ' + pages.length + ') Tj ET\n';
    const contenuId = ajouterObjet('<< /Length ' + Buffer.byteLength(flux, 'latin1') + ' >>\nstream\n' + flux + 'endstream');
    pagesIds.push(ajouterObjet('<< /Type /Page /Parent PAGES_ID /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F1 ' + fontNormale + ' 0 R /F2 ' + fontGrasse + ' 0 R >> >> /Contents ' + contenuId + ' 0 R >>'));
  });
  const pagesRacine = ajouterObjet('<< /Type /Pages /Kids [' + pagesIds.map(i => i + ' 0 R').join(' ') + '] /Count ' + pagesIds.length + ' >>');
  const catalogue = ajouterObjet('<< /Type /Catalog /Pages ' + pagesRacine + ' 0 R >>');
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objets.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += (i + 1) + ' 0 obj\n' + o.replace('PAGES_ID', pagesRacine + ' 0 R') + '\nendobj\n';
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += 'xref\n0 ' + (objets.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= objets.length; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objets.length + 1) + ' /Root ' + catalogue + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(pdf, 'latin1');
}
function envoyerPdf(res, nomFichier, titre, lignes) {
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="' + nomFichier + '"');
  res.send(genererPdf(titre, lignes));
}
const BLEU = [0.10, 0.42, 0.66], ROSE = [0.91, 0.12, 0.39], VERT = [0.18, 0.49, 0.31], ORANGE = [0.95, 0.62, 0.17], GRIS = [0.42, 0.49, 0.55];
/* Cotisations par année : 15 EUR personne seule, 20 EUR famille (référent),
   membres rattachés et enfants couverts, sans cotisation propre. */
function anneeCotisation(v) {
  const a = parseInt(v, 10);
  return (a >= 2027 && a <= 2100) ? String(a) : null;
}
function montantCotisation(m) {
  return m.membership === 'famille' && !estRattache(m) ? 20 : m.membership === 'personne' ? 15 : 0;
}
function lignesCotisations(annee) {
  const paiements = (state.cotisations || {})[annee] || {};
  return state.members.map(m => {
    const montant = montantCotisation(m);
    const referent = m.familyHeadId ? state.members.find(x => x.id === m.familyHeadId) : null;
    const payeur = montant > 0 ? m : referent;
    const p = payeur ? paiements[payeur.id] : null;
    return { id: m.id, firstName: m.firstName, lastName: m.lastName, residence: m.residence,
      membership: m.membership, active: m.active, montant,
      couvertPar: montant === 0 && referent ? (referent.firstName + ' ' + referent.lastName).trim() : null,
      paye: !!(p && p.paye), datePaiement: p && p.paye ? (p.date || '') : '' };
  }).sort((a, b) => (a.lastName + a.firstName).localeCompare(b.lastName + b.firstName, 'fr'));
}
app.get('/api/admin/cotisations', requireAuth, requireAdmin, (req, res) => {
  const annee = anneeCotisation(req.query.annee || '2027');
  if (!annee) return res.status(400).json({ error: 'Année de cotisation invalide (2027 et suivantes)' });
  const lignes = lignesCotisations(annee);
  const historique = Object.keys(state.cotisations || {}).sort().map(a => {
    const l = lignesCotisations(a);
    return { annee: a, totalPaye: l.filter(x => x.paye).reduce((t, x) => t + x.montant, 0),
      totalAttendu: l.reduce((t, x) => t + x.montant, 0),
      aJour: l.filter(x => x.paye).length, aRegler: l.filter(x => !x.paye).length };
  });
  res.json({ annee, lignes, historique,
    aJour: lignes.filter(l => l.paye).length, aRegler: lignes.filter(l => !l.paye).length,
    totalAttendu: lignes.reduce((t, l) => t + l.montant, 0),
    totalPaye: lignes.filter(l => l.paye).reduce((t, l) => t + l.montant, 0) });
});
app.post('/api/admin/cotisations', requireAuth, requireSuperAdmin, async (req, res) => {
  const annee = anneeCotisation(req.body.annee);
  if (!annee) return res.status(400).json({ error: 'Année de cotisation invalide (2027 et suivantes)' });
  const m = state.members.find(x => x.id === req.body.memberId);
  if (!m) return res.status(404).json({ error: 'Adhérent introuvable' });
  if (montantCotisation(m) === 0)
    return res.status(400).json({ error: 'Membre rattaché : sa cotisation est celle du référent de la famille' });
  state.cotisations = state.cotisations || {};
  state.cotisations[annee] = state.cotisations[annee] || {};
  if (req.body.paye) {
    const brut = clean(req.body.date, 10);
    const date = (/^\d{4}-\d{2}-\d{2}$/.test(brut) && !isNaN(Date.parse(brut))) ? brut
      : new Date().toISOString().slice(0, 10);
    state.cotisations[annee][m.id] = { paye: true, date, montant: montantCotisation(m) };
  } else delete state.cotisations[annee][m.id];
  await save();
  res.json({ ok: true, annee, lignes: lignesCotisations(annee) });
});
const TEXTE_RELANCE_DEFAUT = 'Bonjour {prenom},\n\n' +
  'Petit rappel du comité des habitants de Beaulieu : votre cotisation {annee} ' +
  '({montant} EUR) n’apparaît pas encore comme réglée dans nos listes. C’est peut-être déjà ' +
  'fait de votre côté, ou simplement un oubli, aucun souci dans les deux cas.\n\n' +
  'Si ce n’est pas encore fait et que vous souhaitez rester adhérent(e), vous pouvez régler ' +
  'auprès d’un membre du bureau lors d’une prochaine animation, ou nous répondre à ce mail ' +
  'pour convenir ensemble du plus simple.\n\n' +
  'Et si vous ne souhaitez plus faire partie du comité, dites-le-nous simplement en répondant ' +
  'à ce mail, ou en cliquant sur le lien ci-dessous : nous retirerons votre fiche, sans aucun ' +
  'reproche, et vous resterez bien sûr le ou la bienvenu(e) aux animations du quartier.\n\n' +
  '{lienDesinscription}\n\nMerci, et à très bientôt dans le quartier !\n' +
  'Le comité des habitants de Beaulieu';
app.post('/api/admin/members/:id/valider-adhesion', requireAuth, requireAdmissions, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'Introuvable' });
  m.active = true; m.demandeAdhesion = false;
  await save();
  const r = m.email ? await deliverLink(req, m, 'invite') : { link: null, emailSent: false };
  res.json({ ok: true, member: publicMember(m), link: r.link, emailSent: r.emailSent });
});
app.post('/api/admin/members/:id/repondre-adhesion', requireAuth, requireAdmissions, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id);
  if (!m) return res.status(404).json({ error: 'Introuvable' });
  const texte = clean(req.body.texte, 4000);
  if (!texte) return res.status(400).json({ error: 'Texte de réponse vide' });
  if (!m.email) return res.status(400).json({ error: 'Cette fiche n’a pas d’email' });
  const mail = await sendEmail(m.email, 'Votre demande d’adhésion — Comité de Beaulieu',
    'Bonjour ' + (m.firstName || '') + ',\n\n' + texte +
    '\n\nLe comité des habitants de Beaulieu');
  if (!mail.sent) return res.status(502).json({ error: 'Email non envoyé : ' + mail.reason });
  m.derniereReponseAdhesion = { texte, at: now(), par: req.member.id };
  await save();
  res.json({ ok: true, emailEnvoye: true });
});
app.post('/api/admin/cotisations/relance', requireAuth, requireSuperAdmin, async (req, res) => {
  const annee = anneeCotisation(req.body.annee);
  if (!annee) return res.status(400).json({ error: 'Année de cotisation invalide (2027 et suivantes)' });
  const texteModele = clean(req.body.texte, 4000) || TEXTE_RELANCE_DEFAUT;
  const lignes = lignesCotisations(annee).filter(l => !l.paye && l.montant > 0 && l.active);
  let mails = 0, sansEmail = 0;
  const ids = [];
  for (const l of lignes) {
    const m = state.members.find(x => x.id === l.id);
    if (!m) continue;
    ids.push(m.id);
    if (!m.email) { sansEmail++; continue; }
    const token = newToken();
    state.tokens = state.tokens.filter(t => !(t.memberId === m.id && t.kind === 'desinscription'));
    state.tokens.push({ id: id(), memberId: m.id, kind: 'desinscription',
      tokenHash: hash(token), expiresAt: now() + 90 * 864e5, usedAt: null });
    const lien = baseUrl(req) + '/?desinscription=' + token;
    const texte = texteModele
      .replace(/\{prenom\}/g, m.firstName || '')
      .replace(/\{annee\}/g, annee)
      .replace(/\{montant\}/g, String(l.montant))
      .replace(/\{lienDesinscription\}/g, lien);
    const mail = await sendEmail(m.email,
      'Comité de Beaulieu — petit rappel pour la cotisation ' + annee, texte);
    if (mail.sent) mails++;
  }
  await save();
  const push = ids.length ? await envoyerPush('Comité de Beaulieu',
    'Petit rappel : votre cotisation ' + annee + ' n’apparaît pas encore comme réglée. ' +
    'Aucun souci si c’est déjà fait !', '/?onglet=infos', { type: 'tous' }, { memberIds: ids })
    : { envoyees: 0 };
  res.json({ ok: true, annee, destinataires: lignes.length, mailsEnvoyes: mails,
    sansEmail, pushEnvoyees: push.envoyees });
});
// Lien « je ne souhaite plus être adhérent » du mail de relance :
// confirmation explicite, puis fiche désactivée (jamais supprimée d'office).
app.post('/api/desinscription', async (req, res) => {
  const token = clean(req.body.token, 200);
  const t = state.tokens.find(x => x.kind === 'desinscription' &&
    x.tokenHash === hash(token) && x.expiresAt > now() && !x.usedAt);
  if (!t) return res.status(400).json({ error: 'Lien invalide ou expiré. Répondez simplement au mail '+denominationActuelle().de+', nous nous en occuperons.' });
  const m = state.members.find(x => x.id === t.memberId);
  if (!m) return res.status(404).json({ error: 'Fiche introuvable' });
  if (req.body.confirmer !== true)
    return res.json({ ok: true, confirmationRequise: true, nom: (m.firstName + ' ' + m.lastName).trim() });
  t.usedAt = now();
  desactiverMembreEtFamille(m);
  await save();
  res.json({ ok: true, desinscrit: true, nom: (m.firstName + ' ' + m.lastName).trim() });
});
app.get('/api/admin/cotisations.pdf', requireAuth, requireAdmin, (req, res) => {
  const annee = anneeCotisation(req.query.annee || '2027');
  if (!annee) return res.status(400).json({ error: 'Année de cotisation invalide (2027 et suivantes)' });
  const statut = req.query.statut === 'ajour' ? 'ajour' : req.query.statut === 'aregler' ? 'aregler' : 'tous';
  const toutes = lignesCotisations(annee);
  const lignes = toutes.filter(l => statut === 'tous' || (statut === 'ajour') === l.paye);
  const titre = 'Cotisations ' + annee + (statut === 'ajour' ? ' — à jour' : statut === 'aregler' ? ' — à régler' : '');
  const sortie = [{ texte: lignes.length + ' adhérent(s) sur ' + toutes.length +
    '  ·  attendu : ' + toutes.reduce((t, l) => t + l.montant, 0) + ' EUR' +
    '  ·  payé : ' + toutes.filter(l => l.paye).reduce((t, l) => t + l.montant, 0) + ' EUR',
    taille: 11, couleur: GRIS }];
  lignes.forEach(l => {
    sortie.push({ texte: (l.firstName + ' ' + l.lastName).trim() + (l.active ? '' : ' (inactif)'),
      taille: 12, gras: true, espaceAvant: 8 });
    const details = [l.montant ? l.montant + ' EUR' : 'Couvert par la famille' + (l.couvertPar ? ' (' + l.couvertPar + ')' : ''),
      l.residence,
      l.paye ? 'Payé' + (l.datePaiement ? ' le ' + new Date(l.datePaiement + 'T00:00:00').toLocaleDateString('fr-FR') : '') : 'À régler']
      .filter(Boolean).join('  ·  ');
    sortie.push({ texte: '    ' + details, taille: 10.5, couleur: l.paye ? VERT : ORANGE });
  });
  if (!lignes.length) sortie.push({ texte: 'Personne dans cette liste.', taille: 11.5, couleur: GRIS, espaceAvant: 12 });
  envoyerPdf(res, 'cotisations-' + annee + '-' + statut + '.pdf', titre, sortie);
});

app.get('/api/admin/evenements-stats.pdf', requireAuth, requireAdmin, (req,res)=>{
  const ids=String(req.query.ids||'').split(',').filter(Boolean);
  let evts=[...state.events].sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'));
  if(ids.length) evts=evts.filter(e=>ids.includes(e.id));
  const lignes=[{texte:evts.length+' événement(s) — réponses adhérents, visiteurs et total',taille:11,couleur:GRIS}];
  const pc=(c,n)=>c.total?Math.round(100*n/c.total):0;
  evts.forEach(e=>{const c=comptesInterets(e);
    lignes.push({texte:e.title+(e.date?' — '+new Date(e.date+'T00:00:00').toLocaleDateString('fr-FR'):'')+(e.commission?' — commission '+e.commission:'')+(e.visibilite==='ouvert'?' — ouvert à tous':' — privé'),taille:13,gras:true,couleur:BLEU,espaceAvant:14});
    [['Adhérents',c.adherents],['Visiteurs',c.visiteurs],['Total',c.total]].forEach(([lib,x])=>{
      lignes.push({texte:'    '+lib+' ('+x.total+' vote'+(x.total>1?'s':'')+') : intéressés '+x.interested+' ('+pc(x,x.interested)+' %) · peut-être '+x.maybe+' ('+pc(x,x.maybe)+' %) · pas intéressés '+x.not+' ('+pc(x,x.not)+' %)',taille:11.5,gras:lib==='Total'});});
  });
  if(!evts.length) lignes.push({texte:'Aucun événement sélectionné.',taille:11.5,couleur:GRIS,espaceAvant:12});
  envoyerPdf(res,'statistiques-evenements.pdf','Statistiques des événements',lignes);
});
app.get('/api/admin/stats.pdf', requireAuth, requireAdmin, (req, res) => {
  const s = calculerStats();
  const lignes = [];
  const section = (t) => lignes.push({ texte: t, taille: 14, gras: true, couleur: BLEU, espaceAvant: 14 });
  const ligne = (t, couleur) => lignes.push({ texte: t, taille: 11.5, couleur: couleur || null });
  section('Foyers');
  ligne('Familles (20 EUR) : ' + s.familles + '    Personnes seules (15 EUR) : ' + s.personnes +
        '    Foyers : ' + s.foyers);
  ligne('Personnes actives : ' + s.actifs + '    Membres rattachés : ' + s.membresRattaches +
        '    Enfants rattachés : ' + s.enfants);
  ligne('Cotisations attendues : ' + s.cotisationsAttendues + ' EUR');
  section('Grades');
  ligne('★ Premier de cordée : ' + s.premiersDeCordee + '    ★ Compagnon de cordée : ' + s.compagnonsDeCordee +
        '    Admin : ' + s.admins + '    Adhérent : ' + s.adherents);
  section('Femmes, hommes et enfants');
  ligne('Femmes : ' + s.parSexe.F, ROSE);
  ligne('Hommes : ' + s.parSexe.H, BLEU);
  ligne('Enfants : ' + s.parSexe.enfants, VERT);
  if (s.parSexe.A) ligne('Autre : ' + s.parSexe.A, GRIS);
  if (s.parSexe.nonRenseigne) ligne('Sexe non renseigné : ' + s.parSexe.nonRenseigne, GRIS);
  section('Propriétaires et locataires');
  ligne('Propriétaires : ' + s.parTenure.proprietaire, VERT);
  ligne('Locataires : ' + s.parTenure.locataire, ORANGE);
  if (s.parTenure.nonRenseigne) ligne('Non renseigné : ' + s.parTenure.nonRenseigne, GRIS);
  section('Pyramide des âges');
  ligne('Hommes et garçons à gauche, femmes et filles à droite, enfants en vert.', GRIS);
  [...s.pyramide].reverse().forEach(t => {
    ligne(t.tranche + ' :  hommes ' + t.H + '  ·  garçons ' + t.enfantsH +
          '  |  femmes ' + t.F + '  ·  filles ' + t.enfantsF +
          (t.autre ? '  ·  non renseigné ' + t.autre : '') +
          (t.enfantsAutre ? '  ·  enfants (sexe non renseigné) ' + t.enfantsAutre : ''));
  });
  section('Répartition par résidence');
  Object.keys(s.parResidence).sort((a, b) => a.localeCompare(b, 'fr')).forEach(r =>
    ligne(r + ' : ' + s.parResidence[r] + ' personne(s), ' + (s.parResidenceFoyers[r] || 0) + ' foyer(s)'));
  section('Commissions');
  const cs = Object.keys(s.parCommission).sort((a, b) => a.localeCompare(b, 'fr'));
  if (!cs.length) ligne('Aucune commission renseignée pour l’instant.', GRIS);
  cs.forEach(c => ligne(c + ' : ' + s.parCommission[c] + ' personne(s)'));
  if (s.sansCommission) ligne('Sans commission : ' + s.sansCommission + ' personne(s)', GRIS);
  envoyerPdf(res, 'statistiques-chb.pdf', 'Statistiques '+denominationActuelle().de, lignes);
});
/* Export visuel des statistiques, dans le style choisi à l'écran :
   pictogrammes dimensionnés, camemberts ou barres. Le PDF brut et
   concis reste /api/admin/stats.pdf. */
function pdfCouleur(c) { return c.join(' '); }
function pdfTexteOp(x, y, texte, taille, gras, couleur) {
  return pdfCouleur(couleur || [0.12, 0.16, 0.20]) + ' rg BT /' + (gras ? 'F2' : 'F1') + ' ' +
    taille + ' Tf ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' Td (' + pdfEchapper(texte) + ') Tj ET\n';
}
function pdfRectOp(x, y, w, h, couleur) {
  return pdfCouleur(couleur) + ' rg ' + x.toFixed(1) + ' ' + y.toFixed(1) + ' ' +
    w.toFixed(1) + ' ' + h.toFixed(1) + ' re f\n';
}
function pdfCercleOp(cx, cy, r, couleur) {
  const k = 0.5523 * r;
  return pdfCouleur(couleur) + ' rg ' +
    (cx + r).toFixed(1) + ' ' + cy.toFixed(1) + ' m ' +
    (cx + r).toFixed(1) + ' ' + (cy + k).toFixed(1) + ' ' + (cx + k).toFixed(1) + ' ' + (cy + r).toFixed(1) + ' ' + cx.toFixed(1) + ' ' + (cy + r).toFixed(1) + ' c ' +
    (cx - k).toFixed(1) + ' ' + (cy + r).toFixed(1) + ' ' + (cx - r).toFixed(1) + ' ' + (cy + k).toFixed(1) + ' ' + (cx - r).toFixed(1) + ' ' + cy.toFixed(1) + ' c ' +
    (cx - r).toFixed(1) + ' ' + (cy - k).toFixed(1) + ' ' + (cx - k).toFixed(1) + ' ' + (cy - r).toFixed(1) + ' ' + cx.toFixed(1) + ' ' + (cy - r).toFixed(1) + ' c ' +
    (cx + k).toFixed(1) + ' ' + (cy - r).toFixed(1) + ' ' + (cx + r).toFixed(1) + ' ' + (cy - k).toFixed(1) + ' ' + (cx + r).toFixed(1) + ' ' + cy.toFixed(1) + ' c f\n';
}
function pdfSecteurOp(cx, cy, r, a1, a2, couleur) {
  // angles en degrés, 0 = haut, sens horaire
  const pt = (a) => [cx + r * Math.sin(a * Math.PI / 180), cy + r * Math.cos(a * Math.PI / 180)];
  let op = pdfCouleur(couleur) + ' rg ' + cx.toFixed(1) + ' ' + cy.toFixed(1) + ' m ';
  const pas = Math.max(2, Math.ceil((a2 - a1) / 6));
  for (let i = 0; i <= pas; i++) {
    const [x, y] = pt(a1 + (a2 - a1) * i / pas);
    op += x.toFixed(1) + ' ' + y.toFixed(1) + ' l ';
  }
  return op + 'h f\n';
}
function pdfPersonneOp(cx, base, h, couleur) {
  const rTete = h * 0.16, cyTete = base + h - rTete;
  const larg = h * 0.42, hautCorps = h * 0.62;
  return pdfCercleOp(cx, cyTete, rTete, couleur) +
    pdfRectOp(cx - larg / 2, base, larg, hautCorps, couleur);
}
function genererPdfVisuel(style, s) {
  const COULEURS = [[0.10,0.42,0.66],[0.18,0.49,0.31],[0.95,0.62,0.17],[0.91,0.12,0.39],
    [0.48,0.30,0.70],[0.00,0.59,0.53],[0.85,0.35,0.20],[0.35,0.45,0.55]];
  const sections = [
    { titre: 'Foyers', parts: [
      { libelle: 'Familles 20 EUR', n: s.familles, couleur: VERT },
      { libelle: 'Personnes 15 EUR', n: s.personnes, couleur: BLEU }] },
    { titre: 'Femmes, hommes et enfants', parts: [
      { libelle: 'Femmes', n: s.parSexe.F, couleur: ROSE },
      { libelle: 'Hommes', n: s.parSexe.H, couleur: BLEU },
      { libelle: 'Enfants', n: s.parSexe.enfants, couleur: VERT }]
      .concat(s.parSexe.nonRenseigne ? [{ libelle: 'Non renseigné', n: s.parSexe.nonRenseigne, couleur: GRIS }] : []) },
    { titre: 'Propriétaires et locataires', parts: [
      { libelle: 'Propriétaires', n: s.parTenure.proprietaire, couleur: VERT },
      { libelle: 'Locataires', n: s.parTenure.locataire, couleur: ORANGE }]
      .concat(s.parTenure.nonRenseigne ? [{ libelle: 'Non renseigné', n: s.parTenure.nonRenseigne, couleur: GRIS }] : []) },
    { titre: 'Répartition par résidence', parts: Object.keys(s.parResidence)
      .sort((a, b) => a.localeCompare(b, 'fr'))
      .map((r, i) => ({ libelle: r, n: s.parResidence[r], couleur: COULEURS[i % COULEURS.length] })) },
    { titre: 'Commissions', parts: Object.keys(s.parCommission)
      .sort((a, b) => a.localeCompare(b, 'fr'))
      .map((c, i) => ({ libelle: c, n: s.parCommission[c], couleur: COULEURS[i % COULEURS.length] }))
      .concat(s.sansCommission ? [{ libelle: 'Sans commission', n: s.sansCommission, couleur: GRIS }] : []) },
  ].filter(sec => sec.parts.length && sec.parts.some(p => p.n > 0));
  const pages = [[]]; let y = 800;
  const place = (h) => { if (y - h < 56) { pages.push([]); y = 800; } };
  const op = (o) => pages[pages.length - 1].push(o);
  op(pdfTexteOp(48, y, 'Statistiques '+denominationActuelle().de, 19, true, BLEU)); y -= 22;
  op(pdfTexteOp(48, y, 'Comité des habitants de Beaulieu (Monteux) — ' +
    new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }) +
    ' — présentation : ' + style, 10, false, GRIS)); y -= 14;
  sections.forEach(sec => {
    const total = sec.parts.reduce((t, p) => t + p.n, 0) || 1;
    const max = Math.max(...sec.parts.map(p => p.n), 1);
    if (style === 'barres') {
      place(34 + sec.parts.length * 30);
      y -= 20; op(pdfTexteOp(48, y, sec.titre, 14, true, BLEU)); y -= 12;
      sec.parts.forEach(p => {
        y -= 20;
        op(pdfTexteOp(48, y + 4, p.libelle, 10.5, false));
        const w = Math.max(4, 250 * p.n / max);
        op(pdfRectOp(230, y, w, 16, p.couleur));
        op(pdfTexteOp(238 + w, y + 4, String(p.n), 11, true, p.couleur));
        y -= 10;
      });
    } else if (style === 'camemberts') {
      place(190);
      y -= 20; op(pdfTexteOp(48, y, sec.titre, 14, true, BLEU));
      const cx = 140, cy = y - 82, r = 68;
      let angle = 0;
      sec.parts.forEach(p => {
        if (!p.n) return;
        const sweep = 360 * p.n / total;
        if (sweep >= 359.9) op(pdfCercleOp(cx, cy, r, p.couleur));
        else op(pdfSecteurOp(cx, cy, r, angle, angle + sweep, p.couleur));
        angle += sweep;
      });
      let ly = y - 26;
      sec.parts.forEach(p => {
        op(pdfRectOp(245, ly - 2, 13, 13, p.couleur));
        op(pdfTexteOp(266, ly, p.libelle + ' : ' + p.n + ' (' + Math.round(100 * p.n / total) + ' %)', 11, false));
        ly -= 24;
      });
      y -= 168;
    } else { // pictogrammes dimensionnés
      place(190);
      y -= 20; op(pdfTexteOp(48, y, sec.titre, 14, true, BLEU));
      const base = y - 128, largeurZone = 500, pas = largeurZone / sec.parts.length;
      sec.parts.forEach((p, i) => {
        const cx = 48 + pas * i + pas / 2;
        const h = p.n ? 34 + 78 * Math.sqrt(p.n / max) : 0;
        if (h) op(pdfPersonneOp(cx, base, h, p.couleur));
        const libelle = p.libelle.length > 24 ? p.libelle.slice(0, 23) + '…' : p.libelle;
        op(pdfTexteOp(cx - libelle.length * 2.9, base - 16, libelle, 10, true));
        op(pdfTexteOp(cx - String(p.n).length * 3.4, base - 30, String(p.n), 11, false, GRIS));
      });
      y -= 168;
    }
  });
  // Pyramide des âges, toujours en barres segmentées
  place(230);
  y -= 20; op(pdfTexteOp(48, y, 'Pyramide des âges', 14, true, BLEU)); y -= 16;
  op(pdfTexteOp(48, y, 'Hommes et garçons à gauche, femmes et filles à droite, enfants en vert.', 10, false, GRIS));
  const maxP = Math.max(1, ...s.pyramide.map(t =>
    Math.max(t.H + t.enfantsH, t.F + t.enfantsF + t.autre + t.enfantsAutre)));
  const centre = 297, demi = 170;
  [...s.pyramide].reverse().forEach(t => {
    y -= 26;
    op(pdfTexteOp(centre - 34, y + 4, t.tranche, 10, true, GRIS));
    const segG = [[t.enfantsH, VERT], [t.H, BLEU]];
    let x = centre - 52;
    segG.forEach(([n, c]) => {
      if (!n) return;
      const w = Math.max(16, demi * n / maxP); x -= w;
      op(pdfRectOp(x, y, w, 17, c));
      op(pdfTexteOp(x + w / 2 - 3, y + 5, String(n), 10, true, [1, 1, 1]));
    });
    const segD = [[t.F, ROSE], [t.enfantsF, VERT], [t.autre, GRIS], [t.enfantsAutre, [0.40, 0.73, 0.42]]];
    x = centre + 52;
    segD.forEach(([n, c]) => {
      if (!n) return;
      const w = Math.max(16, demi * n / maxP);
      op(pdfRectOp(x, y, w, 17, c));
      op(pdfTexteOp(x + w / 2 - 3, y + 5, String(n), 10, true, [1, 1, 1]));
      x += w;
    });
  });
  // Assemblage PDF
  const objets = [];
  const ajouterObjet = (contenu) => { objets.push(contenu); return objets.length; };
  const fontNormale = ajouterObjet('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontGrasse = ajouterObjet('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pagesIds = [];
  pages.forEach((page, pi) => {
    let flux = '0.10 0.42 0.66 rg 0 822 595 20 re f\n' + page.join('');
    flux += pdfTexteOp(48, 30, 'Page ' + (pi + 1) + ' / ' + pages.length, 9, false, GRIS);
    const contenuId = ajouterObjet('<< /Length ' + Buffer.byteLength(flux, 'latin1') + ' >>\nstream\n' + flux + 'endstream');
    pagesIds.push(ajouterObjet('<< /Type /Page /Parent PAGES_ID /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F1 ' + fontNormale + ' 0 R /F2 ' + fontGrasse + ' 0 R >> >> /Contents ' + contenuId + ' 0 R >>'));
  });
  const pagesRacine = ajouterObjet('<< /Type /Pages /Kids [' + pagesIds.map(i => i + ' 0 R').join(' ') + '] /Count ' + pagesIds.length + ' >>');
  const catalogue = ajouterObjet('<< /Type /Catalog /Pages ' + pagesRacine + ' 0 R >>');
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objets.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += (i + 1) + ' 0 obj\n' + o.replace('PAGES_ID', pagesRacine + ' 0 R') + '\nendobj\n';
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += 'xref\n0 ' + (objets.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= objets.length; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objets.length + 1) + ' /Root ' + catalogue + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(pdf, 'latin1');
}
app.get('/api/admin/stats-visuel.pdf', requireAuth, requireAdmin, (req, res) => {
  const style = ['pictogrammes', 'camemberts', 'barres'].includes(req.query.style) ? req.query.style : 'pictogrammes';
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="statistiques-chb-' + style + '.pdf"');
  res.send(genererPdfVisuel(style, calculerStats()));
});
/* Liste des adhérents en encarts arrondis : une famille par encart
   (référent, conjoint et rattachés, enfants en vert) quand on cherche
   par résidence ou toute la liste ; en recherche par commission, seule
   la personne de la commission, sans conjoint ni enfants. */
function pdfEncartOp(x, yBas, w, h, couleur) {
  const r = 10, k = 0.5523 * r, yHaut = yBas + h;
  return pdfCouleur(couleur) + ' RG 1.2 w ' +
    (x + r).toFixed(1) + ' ' + yBas.toFixed(1) + ' m ' +
    (x + w - r).toFixed(1) + ' ' + yBas.toFixed(1) + ' l ' +
    (x + w - r + k).toFixed(1) + ' ' + yBas.toFixed(1) + ' ' + (x + w).toFixed(1) + ' ' + (yBas + r - k).toFixed(1) + ' ' + (x + w).toFixed(1) + ' ' + (yBas + r).toFixed(1) + ' c ' +
    (x + w).toFixed(1) + ' ' + (yHaut - r).toFixed(1) + ' l ' +
    (x + w).toFixed(1) + ' ' + (yHaut - r + k).toFixed(1) + ' ' + (x + w - r + k).toFixed(1) + ' ' + yHaut.toFixed(1) + ' ' + (x + w - r).toFixed(1) + ' ' + yHaut.toFixed(1) + ' c ' +
    (x + r).toFixed(1) + ' ' + yHaut.toFixed(1) + ' l ' +
    (x + r - k).toFixed(1) + ' ' + yHaut.toFixed(1) + ' ' + x.toFixed(1) + ' ' + (yHaut - r + k).toFixed(1) + ' ' + x.toFixed(1) + ' ' + (yHaut - r).toFixed(1) + ' c ' +
    x.toFixed(1) + ' ' + (yBas + r).toFixed(1) + ' l ' +
    x.toFixed(1) + ' ' + (yBas + r - k).toFixed(1) + ' ' + (x + r - k).toFixed(1) + ' ' + yBas.toFixed(1) + ' ' + (x + r).toFixed(1) + ' ' + yBas.toFixed(1) + ' c S\n';
}
function decouperLigne(texte, maxChars) {
  const mots = String(texte).split(' '); const morceaux = []; let courant = '';
  mots.forEach(mot => {
    if (courant && (courant + ' ' + mot).length > maxChars) { morceaux.push(courant); courant = mot; }
    else courant = courant ? courant + ' ' + mot : mot;
  });
  if (courant) morceaux.push(courant);
  return morceaux.length ? morceaux : [''];
}
function genererPdfAdherents(choix, sousTitre, groupes) {
  // groupes : [{ titreGroupe|null, personnes: [{ nom, details, commissions, enfants: [] }] }]
  const pages = [[]]; let y = 800;
  const op = (o) => pages[pages.length - 1].push(o);
  op(pdfTexteOp(48, y, 'Liste des adhérents', 19, true, BLEU)); y -= 22;
  op(pdfTexteOp(48, y, 'Comité des habitants de Beaulieu (Monteux) — ' +
    new Date().toLocaleDateString('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }), 10, false, GRIS)); y -= 16;
  if (choix) { decouperLigne(choix, 52).forEach(l => { y -= 22; op(pdfTexteOp(48, y, l, 16, true, BLEU)); }); }
  y -= 18; op(pdfTexteOp(48, y, sousTitre, 11, false, GRIS)); y -= 8;
  let titreCourant = null;
  groupes.forEach(g => {
    if (g.titreGroupe && g.titreGroupe !== titreCourant) {
      titreCourant = g.titreGroupe;
      if (y - 40 < 56) { pages.push([]); y = 800; }
      y -= 24; op(pdfTexteOp(48, y, titreCourant, 14, true, BLEU)); y -= 8;
    }
    // Hauteur de l'encart
    const blocs = g.personnes.map(p => {
      const lignes = [];
      const premiere = p.nom + (p.details ? '   ·   ' + p.details : '');
      if (premiere.length <= 88) lignes.push({ segments: [
        { texte: p.nom, gras: true }, ...(p.details ? [{ texte: '   ·   ' + p.details, gras: false }] : [])],
        taille: 11.5 });
      else {
        lignes.push({ texte: p.nom, gras: true, couleur: null, taille: 11.5 });
        decouperLigne(p.details, 92).forEach(l =>
          lignes.push({ texte: l, gras: false, couleur: GRIS, taille: 10.5 }));
      }
      if (p.commissions) decouperLigne('Commissions : ' + p.commissions, 92)
        .forEach(l => lignes.push({ texte: l, gras: false, couleur: GRIS, taille: 10.5 }));
      (p.enfants || []).forEach(e => lignes.push({ texte: e, gras: false, couleur: VERT, taille: 10.5 }));
      return lignes;
    });
    const nbLignes = blocs.reduce((t, b) => t + b.length, 0);
    const hauteur = nbLignes * 16 + (g.personnes.length - 1) * 8 + 20;
    if (y - hauteur - 12 < 56) { pages.push([]); y = 800; }
    y -= 12;
    op(pdfEncartOp(48, y - hauteur, 499, hauteur, [0.62, 0.76, 0.85]));
    let ly = y - 22;
    blocs.forEach((lignes, bi) => {
      lignes.forEach(l => {
        if (l.segments) {
          let x = 62;
          l.segments.forEach(seg => {
            op(pdfTexteOp(x, ly, seg.texte, l.taille, seg.gras, null));
            x += seg.texte.length * l.taille * (seg.gras ? 0.58 : 0.52);
          });
        } else op(pdfTexteOp(62, ly, l.texte, l.taille, l.gras, l.couleur));
        ly -= 16;
      });
      if (bi < blocs.length - 1) ly -= 8;
    });
    y -= hauteur;
  });
  if (!groupes.length) { y -= 24; op(pdfTexteOp(48, y, 'Aucun adhérent pour ce choix.', 11.5, false, GRIS)); }
  const objets = [];
  const ajouterObjet = (contenu) => { objets.push(contenu); return objets.length; };
  const fontNormale = ajouterObjet('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>');
  const fontGrasse = ajouterObjet('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>');
  const pagesIds = [];
  pages.forEach((page, pi) => {
    let flux = '0.10 0.42 0.66 rg 0 822 595 20 re f\n' + page.join('');
    flux += pdfTexteOp(48, 30, 'Page ' + (pi + 1) + ' / ' + pages.length, 9, false, GRIS);
    const contenuId = ajouterObjet('<< /Length ' + Buffer.byteLength(flux, 'latin1') + ' >>\nstream\n' + flux + 'endstream');
    pagesIds.push(ajouterObjet('<< /Type /Page /Parent PAGES_ID /MediaBox [0 0 595 842] ' +
      '/Resources << /Font << /F1 ' + fontNormale + ' 0 R /F2 ' + fontGrasse + ' 0 R >> >> /Contents ' + contenuId + ' 0 R >>'));
  });
  const pagesRacine = ajouterObjet('<< /Type /Pages /Kids [' + pagesIds.map(i => i + ' 0 R').join(' ') + '] /Count ' + pagesIds.length + ' >>');
  const catalogue = ajouterObjet('<< /Type /Catalog /Pages ' + pagesRacine + ' 0 R >>');
  let pdf = '%PDF-1.4\n'; const offsets = [0];
  objets.forEach((o, i) => {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += (i + 1) + ' 0 obj\n' + o.replace('PAGES_ID', pagesRacine + ' 0 R') + '\nendobj\n';
  });
  const xref = Buffer.byteLength(pdf, 'latin1');
  pdf += 'xref\n0 ' + (objets.length + 1) + '\n0000000000 65535 f \n';
  for (let i = 1; i <= objets.length; i++) pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  pdf += 'trailer\n<< /Size ' + (objets.length + 1) + ' /Root ' + catalogue + ' 0 R >>\nstartxref\n' + xref + '\n%%EOF';
  return Buffer.from(pdf, 'latin1');
}
app.get('/api/admin/members.pdf', requireAuth, requireAdmin, (req, res) => {
  const tri = ['nom', 'residence', 'commission'].includes(req.query.tri) ? req.query.tri : 'nom';
  const filtreResidence = clean(req.query.residence, 120);
  const filtreCommission = clean(req.query.commission, 120);
  let membres = state.members.map(publicMember);
  if (filtreResidence) membres = membres.filter(m => residenceKey(m.residence) === residenceKey(filtreResidence));
  if (filtreCommission === '__sans__') membres = membres.filter(m => !(m.commissions || []).length);
  else if (filtreCommission) membres = membres.filter(m => (m.commissions || []).includes(filtreCommission));
  const nom = (m) => (m.lastName + ' ' + m.firstName).trim();
  const parNom = (a, b) => nom(a).localeCompare(nom(b), 'fr');
  const cle = (m) => tri === 'residence' ? (m.residence || '(résidence non renseignée)')
    : tri === 'commission' ? ((m.commissions || [])[0] || '(sans commission)') : '';
  membres.sort((a, b) => cle(a).localeCompare(cle(b), 'fr') || parNom(a, b));
  const modeCommission = tri === 'commission' || !!filtreCommission;
  const personne = (m, avecEnfants) => ({
    nom: (m.firstName + ' ' + m.lastName).trim() + (m.active ? '' : ' (inactif)'),
    details: [libelleGrade(m), m.residence, m.phone, m.email].filter(Boolean).join('  ·  '),
    commissions: (m.commissions || []).join(', '),
    enfants: avecEnfants ? (m.enfants || []).map(e =>
      'Enfant rattaché : ' + (e.firstName + ' ' + e.lastName).trim() +
      (ageAns(e.birthDate) !== null ? ', ' + ageAns(e.birthDate) + ' ans' : '')) : [],
  });
  let groupes;
  if (modeCommission) {
    // Recherche par commission : seule la personne concernée, ni conjoint
    // ni enfants. Classés par commission, une personne dans plusieurs
    // commissions apparaît dans chacune.
    if (tri === 'commission' && !filtreCommission) {
      groupes = [];
      membres.forEach(m => {
        const cs = (m.commissions || []).length ? m.commissions : ['(sans commission)'];
        cs.forEach(c => groupes.push({ titreGroupe: c, personnes: [personne(m, false)], _tri: m }));
      });
      groupes.sort((a, b) => a.titreGroupe.localeCompare(b.titreGroupe, 'fr') || parNom(a._tri, b._tri));
    } else {
      groupes = membres.map(m => ({ titreGroupe: tri === 'commission' ? cle(m) : null,
        personnes: [personne(m, false)] }));
    }
  } else {
    // Toute la liste ou par résidence : une famille par encart
    const parFamille = new Map();
    membres.forEach(m => {
      const racine = m.familyHeadId || m.id;
      if (!parFamille.has(racine)) parFamille.set(racine, []);
      parFamille.get(racine).push(m);
    });
    groupes = [...parFamille.values()].map(famille => {
      const triee = famille.slice().sort((a, b) =>
        (a.familyHeadId ? 1 : 0) - (b.familyHeadId ? 1 : 0) || parNom(a, b));
      return { titreGroupe: tri === 'residence' ? cle(triee[0]) : null,
        personnes: triee.map(m => personne(m, true)), _tri: triee[0] };
    }).sort((a, b) => cle(a._tri).localeCompare(cle(b._tri), 'fr') || parNom(a._tri, b._tri));
  }
  const libelleTri = tri === 'residence' ? 'classés par résidence' : tri === 'commission' ? 'classés par commission' : 'par ordre alphabétique';
  const choix = [];
  if (tri === 'residence') choix.push('Classés par résidence');
  if (tri === 'commission') choix.push('Classés par commission');
  if (filtreResidence) choix.push('Résidence : ' + filtreResidence);
  if (filtreCommission) choix.push('Commission : ' + (filtreCommission === '__sans__' ? 'sans commission' : filtreCommission));
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="adherents-chb.pdf"');
  res.send(genererPdfAdherents(choix.join('   ·   '),
    membres.length + ' adhérent(s), ' + libelleTri, groupes));
});
app.use('/api', (req, res) => res.status(404).json({ error: 'Route inconnue' }));

if (require.main === module) {
  initDb().then(() => app.listen(PORT, () => console.log('Comité de Beaulieu v' + VERSION + ' sur le port ' + PORT)))
    .catch(e => { console.error('Démarrage impossible :', e.message); process.exit(1); });
}
module.exports = { app, initDb, estPublie, cleanPublishAt, traiterRappels, getState: () => state, sendEmail, emailConfig, normalizeResidence, normalizeCommissions, commissionsConnues, cleanRole, estAdminRole, estSuperAdmin, migrerRoles, migrerCordee, VUES_SIMULEES, membreSimule, estPremier, estCompagnon, appliquerGrade, libelleGrade, cleanSmiley, SMILEY_ADMIN_DEFAUT, roleDepuisGrade, gradeDepuisRole, peutAdmissions, responsablesAdmissions, identiteAssociation, cleanDenomination, formesDenomination, genreDenomination, denominationActuelle, membresCibles, cleanTarget, EVENT_THEMES, cleanIcone, VERSION, MEDIA_LIMITS, detectMime, canSeeMedia, getMedia: () => mediaItems };
