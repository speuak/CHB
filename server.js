'use strict';
/* Comité de Beaulieu — application collaborative v2.4.0
   v2.4.0 : architecture cordée (24 décembre 2026) — Premier de cordée
   (étoile or), Compagnon de cordée (étoile argent), Admin (smiley du
   club, droits cochés), Adhérent, Visiteur public (Infos, Calendrier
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
const VERSION = '2.4.0';

const id = () => crypto.randomUUID();
const now = () => Date.now();
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const clean = (s, max = 500) => String(s == null ? '' : s).trim().slice(0, max);
const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);
/* ---------- v1.3.0 : fiches enrichies, thèmes d'événements ---------- */
const cleanSexe = (v) => (v === 'F' || v === 'H') ? v : '';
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
  return /^[\p{Extended_Pictographic}\p{Emoji_Component}\u200d\ufe0f#*0-9]+$/u.test(t) ? t : '';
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
const POSTES = ['admissions','secretaire','tresorier'];
const DROITS_ADMIN = ['publier','sondages','newsletter','repondre','admissions','voirAdherents'];
const SMILEYS_ADMIN = ['⚽','🩰','🎸','📚','🎨','🏀','🎭','🌿','🎾','🚴','🎤','🍳','🧩','🌻'];
const cleanGrade = (g) => GRADES.includes(g) ? g : 'adherent';
const cleanPostes = (v) => [...new Set((Array.isArray(v)?v:[]).filter(x=>POSTES.includes(x)))];
const cleanDroits = (v) => { const o={}; DROITS_ADMIN.forEach(d=>o[d]=!!(v&&v[d])); return o; };
const droitsDefautAdmin = () => ({ publier:true, sondages:true, newsletter:true, repondre:true, admissions:false, voirAdherents:true });
const estRoot = (m) => !!m && m.email === ADMIN_EMAIL;
const estPremier = (m) => !!m && (estRoot(m) || m.grade === 'premier');
const estCompagnon = (m) => !!m && m.grade === 'compagnon';
const estCordee = (m) => estPremier(m) || estCompagnon(m);
const aDroit = (m,d) => estCordee(m) || estRoot(m) || (!!m && m.role==='admin' && !!(m.droitsAdmin&&m.droitsAdmin[d]));
const cleanCouleur = (v,defaut) => /^#[0-9a-fA-F]{6}$/.test(clean(v,7)) ? clean(v,7).toLowerCase() : defaut;
const cleanVisibilite = (v) => v === 'ouvert' ? 'ouvert' : 'prive';
function identiteAssociation(){
  const a = state.association || {};
  return { couleur1: cleanCouleur(a.couleur1,'#4a2390'), couleur2: cleanCouleur(a.couleur2,'#7c4dff'),
    smileyAdmin: SMILEYS_ADMIN.includes(a.smileyAdmin) ? a.smileyAdmin : '🧩',
    newsletterPublique: a.newsletterPublique !== false,
    logoUrl: a.logoData ? '/api/logo-association' : '/logo-chb.png' };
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
  if(!st.association){ st.association={ couleur1:'#4a2390', couleur2:'#7c4dff', smileyAdmin:'🧩', newsletterPublique:true, logoData:null }; change=true; }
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
    association: { couleur1:'#4a2390', couleur2:'#7c4dff', smileyAdmin:'🧩', newsletterPublique:true, logoData:null },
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
        (e.place?e.place+' · ':'')+'Pensez à l’animation du comité ! Touchez pour ouvrir le calendrier.',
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
app.use(express.json({ limit: '200kb' }));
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
    role: m.role, grade: m.grade || (m.role==='superadmin'?'compagnon':m.role), postes: m.postes || [], droitsAdmin: m.droitsAdmin || null, estPrincipal: m.email === ADMIN_EMAIL || m.email === 'xavier.guilloz@gmail.com' || (m.role === 'superadmin' && m.firstName === 'Xavier' && m.lastName === 'Guilloz'), active: m.active, demandeAdhesion: !!m.demandeAdhesion,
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
function requireAuth(req, res, next) { const m = currentMember(req); if (!m) return res.status(401).json({ error: 'Non connecté' }); req.member = m; next(); }
function requireAdmin(req, res, next) { if (!estAdminRole(req.member)) return res.status(403).json({ error: 'Réservé aux administrateurs' }); next(); }
function requireSuperAdmin(req, res, next) { if (!estSuperAdmin(req.member)) return res.status(403).json({ error: 'Réservé aux super administrateurs' }); next(); }
function requirePremier(req, res, next) { if (!estPremier(req.member)) return res.status(403).json({ error: 'Réservé au Premier de cordée' }); next(); }
function requireAdmissions(req, res, next) { if (!peutAdmissions(req.member)) return res.status(403).json({ error: 'Réservé aux responsables des admissions' }); next(); }
function requireDroit(droit){ return (req,res,next)=>{ if(!aDroit(req.member,droit)) return res.status(403).json({ error:'Droit non accordé pour cette action' }); next(); }; }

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
app.post('/api/adhesion', async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  const firstName = clean(req.body.firstName, 80), lastName = clean(req.body.lastName, 80);
  if (!firstName && !lastName) return res.status(400).json({ error: 'Nom ou prénom obligatoire' });
  if (!validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
  if (state.members.some(m => m.email === email && m.active))
    return res.json({ ok: true, message: 'Votre demande est bien reçue. Le comité vous répondra très vite.' });
  if (state.members.some(m => m.email === email && m.demandeAdhesion))
    return res.json({ ok: true, message: 'Votre demande est déjà entre les mains du comité, il vous répondra très vite.' });
  const m = { id: id(), firstName, lastName, residence: normalizeResidence(req.body.residence),
    phone: clean(req.body.phone, 40), email, membership: 'personne', familyHeadId: null,
    sexe: '', birthDate: '', tenure: '', commissions: [],
    alertSignalementMail: true, alertSignalementPush: true,
    role: 'adherent', grade: 'adherent', postes: [], messageAdhesion: clean(req.body.message, 1000), active: false, demandeAdhesion: true, createdAt: now(), lastLoginAt: null };
  state.members.push(m); await save();
  const nom = (firstName + ' ' + lastName).trim();
  const destinataires = responsablesAdmissions();
  await envoyerPush('Nouvelle demande d’adhésion',
    nom + ' souhaite rejoindre le comité. À valider dans l’onglet Adhérents.',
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
  res.json({ ok: true, message: 'Merci ! Votre demande est bien reçue. Le comité vous répondra très vite.' });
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
  res.json({ ok: true, message: 'Si cette adresse est connue du comité, un lien de connexion vient d’être envoyé. Pensez à vérifier les courriers indésirables.' });
});

app.post('/api/auth/redeem', async (req, res) => {
  const token = clean(req.body.token, 200);
  const t = state.tokens.find(x => x.tokenHash === hash(token) && !x.usedAt && x.expiresAt > now());
  if (!t) return res.status(400).json({ error: 'Lien invalide ou expiré. Demandez un nouveau lien de connexion.' });
  const member = state.members.find(m => m.id === t.memberId);
  if (!member || !member.active) return res.status(403).json({ error: 'Compte inactif. Contactez un administrateur du comité.' });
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

app.get('/api/me', (req, res) => { const m = currentMember(req); res.json({ member: m ? publicMember(m) : null }); });
app.get('/api/config', (req, res) => res.json({ name: 'Comité des Habitants Monteux le lac', shortName: 'Comité de Beaulieu', sigle: 'CHB', motto: 'Œuvrer ensemble pour le bien-être de tous', contactEmail: CONTACT_EMAIL, facebookUrl: FACEBOOK_URL }));
app.get('/api/health', (req, res) => { traiterRappels(); res.json({ ok: true, version: VERSION, database: pgPool ? 'postgres' : 'fichier-local', notifications: state ? state.pushSubscriptions.length : 0, emailConfigured: emailConfig().configured, keepAlive: KEEP_ALIVE_ACTIF, media: mediaItems.length, mediaBytes: mediaUsage() }); });

/* ---------- Vue Visiteur publique (sans compte) ----------
   Infos ouvertes, calendrier non privé, newsletter si publique.
   Aucune donnée d'adhérent, aucun intérêt nominatif, aucun étage supérieur. */
app.get('/api/logo-association', (req,res)=>{
  const a=state.association||{};
  if(!a.logoData) return res.redirect('/logo-chb.png');
  const m=/^data:(image\/(?:png|jpeg|webp|gif));base64,(.+)$/.exec(a.logoData);
  if(!m) return res.redirect('/logo-chb.png');
  res.setHeader('Content-Type',m[1]); res.setHeader('Cache-Control','public, max-age=3600');
  res.send(Buffer.from(m[2],'base64'));
});
app.get('/api/public', (req,res)=>{
  const idt=identiteAssociation();
  res.json({ association:idt,
    news:[...state.news].filter(n=>estPublie(n)&&n.visibilite==='ouvert').sort((a,b)=>b.createdAt-a.createdAt)
      .map(n=>({id:n.id,title:n.title,body:n.body,createdAt:n.createdAt})),
    events:[...state.events].filter(e=>estPublie(e)&&e.visibilite==='ouvert').sort((a,b)=>(a.date||'9999').localeCompare(b.date||'9999'))
      .map(e=>({id:e.id,title:e.title,theme:e.theme,icone:e.icone,date:e.date,dateEnd:e.dateEnd,place:e.place,description:e.description,annule:!!e.annule})),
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

/* ---------- Contenu partagé ---------- */
app.get('/api/content', requireAuth, (req, res) => {
  const decorate = (arr) => arr.map(x => ({ ...x, authorName: x.authorId ? memberName(x.authorId) : undefined,
    comments: (x.comments || []).map(c => ({ ...c, authorName: memberName(c.authorId) })) }));
  const superAdmin = estSuperAdmin(req.member);
  const visible = (x) => superAdmin || estPublie(x);
  res.json({
    me: publicMember(req.member), association: identiteAssociation(),
    demandesAdhesion: peutAdmissions(req.member) ? state.members.filter(m=>m.demandeAdhesion).length : 0,
    urgent: (state.urgent && state.urgent.expiresAt > now()) ? state.urgent : null,
    events: [...state.events].filter(visible).sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))
      .map(e => ({ ...e, interests: (e.interests||[]).map(i => ({ ...i, name: memberName(i.memberId) })),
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
  const e = { id: id(), title: clean(req.body.title, 160), theme: cleanTheme(req.body.theme), icone: cleanIcone(req.body.icone), date: cleanDateJour(req.body.date), dateEnd: cleanDateJour(req.body.dateEnd), place: clean(req.body.place, 160), description: clean(req.body.description, 2000), interests: [], visibilite: cleanVisibilite(req.body.visibilite), publishAt: cleanPublishAt(req.body.publishAt), draft: !!req.body.draft, reminderSentAt: null, createdAt: now() };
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
  state.association = state.association || {};
  const a=state.association;
  if(req.body.couleur1!==undefined) a.couleur1=cleanCouleur(req.body.couleur1,a.couleur1||'#4a2390');
  if(req.body.couleur2!==undefined) a.couleur2=cleanCouleur(req.body.couleur2,a.couleur2||'#7c4dff');
  if(req.body.smileyAdmin!==undefined){
    if(!SMILEYS_ADMIN.includes(req.body.smileyAdmin)) return res.status(400).json({error:'Smiley hors liste'});
    a.smileyAdmin=req.body.smileyAdmin;
  }
  if(req.body.newsletterPublique!==undefined) a.newsletterPublique=!!req.body.newsletterPublique;
  if(req.body.logoData!==undefined){
    if(req.body.logoData===null) a.logoData=null;
    else{
      const brut=String(req.body.logoData||'');
      if(brut.length>700000 || !/^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(brut))
        return res.status(400).json({error:'Logo invalide ou trop lourd (500 Ko maximum, PNG/JPEG/WebP/GIF)'});
      a.logoData=brut;
    }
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
  if(estRoot(m)) return res.status(400).json({error:'Le compte principal ne peut pas être rétrogradé'});
  const grade=cleanGrade(req.body.grade);
  if(m.grade==='premier' && grade!=='premier' && !estRoot(req.member))
    return res.status(403).json({error:'Un Premier de cordée ne peut être rétrogradé que par le compte principal'});
  m.grade=grade;
  m.role = (grade==='premier'||grade==='compagnon') ? 'superadmin' : grade;
  if(grade==='admin') m.droitsAdmin = req.body.droitsAdmin!==undefined ? cleanDroits(req.body.droitsAdmin) : (m.droitsAdmin||droitsDefautAdmin());
  if(req.body.postes!==undefined) m.postes=cleanPostes(req.body.postes);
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
    role: cleanRole(req.body.role), grade: cleanRole(req.body.role)==='superadmin'?'compagnon':cleanRole(req.body.role), postes: [], droitsAdmin: cleanRole(req.body.role)==='admin'?droitsDefautAdmin():null, active: true, createdAt: now(), lastLoginAt: null };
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
  if (req.body.role !== undefined) {
    if (m.email === ADMIN_EMAIL && cleanRole(req.body.role) !== 'superadmin')
      return res.status(400).json({ error: 'Le compte super administrateur principal ne peut pas être rétrogradé' });
    if (m.id === req.member.id && cleanRole(req.body.role) !== 'superadmin') return res.status(400).json({ error: 'Vous ne pouvez pas vous rétrograder vous-même' });
    m.role = cleanRole(req.body.role);
    if(!(m.grade==='premier'&&m.role==='superadmin')) m.grade = m.role==='superadmin'?'compagnon':m.role;
    if(m.grade==='admin'&&!m.droitsAdmin) m.droitsAdmin=droitsDefautAdmin();
  }
  if (req.body.active !== undefined) {
    if (m.email === ADMIN_EMAIL && !req.body.active)
      return res.status(400).json({ error: 'Le compte super administrateur principal ne peut pas être désactivé' });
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
  if (m.email === ADMIN_EMAIL) return res.status(400).json({ error: 'Le compte super administrateur principal ne peut pas être supprimé' });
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
  const parSexe = { F: 0, H: 0, enfants: 0, nonRenseigne: 0 };
  const parTenure = { proprietaire: 0, locataire: 0, nonRenseigne: 0 };
  const tranches = [[0,17,'0-17 ans'],[18,29,'18-29 ans'],[30,44,'30-44 ans'],[45,59,'45-59 ans'],[60,74,'60-74 ans'],[75,999,'75 ans et +']];
  const pyramide = tranches.map(t => ({ tranche: t[2], F: 0, H: 0, enfants: 0, enfantsH: 0, enfantsF: 0, enfantsAutre: 0, autre: 0 }));
  let agesRenseignes = 0, sansEmail = 0;
  const aujourdhui = new Date();
  active.forEach(m => {
    parSexe[m.sexe === 'F' ? 'F' : m.sexe === 'H' ? 'H' : 'nonRenseigne']++;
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
    adminsLectureSeule: active.filter(m => m.role === 'admin').length,
    superAdministrateurs: active.filter(estSuperAdmin).length,
    parResidence, parResidenceFoyers, propositions: state.proposals.length, questions: state.questions.length, sondages: state.polls.length, appareilsAbonnes: state.pushSubscriptions.length };
}
app.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => res.json(calculerStats()));

/* ---------- Utilisation par compte (compte principal uniquement) ---------- */
function usageCompte(memberId) {
  if (!state.usage) state.usage = {};
  if (!state.usage[memberId]) state.usage[memberId] = { lastSeenAt: null, lastTab: '', totalSeconds: 0, sessions: {}, tabs: {} };
  return state.usage[memberId];
}
app.post('/api/usage', requireAuth, async (req, res) => {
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
  if (req.member.email !== ADMIN_EMAIL)
    return res.status(403).json({ error: 'Réservé au compte principal' });
  const lignes = state.members.map(m => {
    const u = (state.usage || {})[m.id] || { lastSeenAt: null, lastTab: '', totalSeconds: 0, sessions: {}, tabs: {} };
    const sessions = Object.values(u.sessions || {});
    return {
      id: m.id, nom: (m.firstName + ' ' + m.lastName).trim(), email: m.email, role: m.role, active: m.active,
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
  if (!t) return res.status(400).json({ error: 'Lien invalide ou expiré. Répondez simplement au mail du comité, nous nous en occuperons.' });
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
  section('Femmes, hommes et enfants');
  ligne('Femmes : ' + s.parSexe.F, ROSE);
  ligne('Hommes : ' + s.parSexe.H, BLEU);
  ligne('Enfants : ' + s.parSexe.enfants, VERT);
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
  envoyerPdf(res, 'statistiques-chb.pdf', 'Statistiques du comité', lignes);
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
  op(pdfTexteOp(48, y, 'Statistiques du comité', 19, true, BLEU)); y -= 22;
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
    details: [m.residence, m.phone, m.email].filter(Boolean).join('  ·  '),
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
module.exports = { app, initDb, estPublie, cleanPublishAt, traiterRappels, getState: () => state, sendEmail, emailConfig, normalizeResidence, normalizeCommissions, commissionsConnues, cleanRole, estAdminRole, estSuperAdmin, migrerRoles, migrerCordee, estPremier, estCompagnon, peutAdmissions, responsablesAdmissions, identiteAssociation, membresCibles, cleanTarget, EVENT_THEMES, cleanIcone, VERSION, MEDIA_LIMITS, detectMime, canSeeMedia, getMedia: () => mediaItems };
