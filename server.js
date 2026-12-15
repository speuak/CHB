'use strict';
/* Comité de Beaulieu — application collaborative v1.3.0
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
const VERSION = '1.3.0';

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

/* ---------- Familles : un référent paie 20 €, les rattachés ne paient pas ---------- */
const estRattache = (m) => !!m.familyHeadId;
const membresFamille = (headId) => state.members.filter(m => m.familyHeadId === headId);

function seedState() {
  const t = now();
  return {
    version: 1,
    members: [], tokens: [], sessions: [],
    events: [
      { id: id(), title: 'Tournoi de pétanque', theme: 'petanque', date: '', place: 'Quartier de Beaulieu', description: 'Animation envisagée en début d’année. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Vide-grenier', theme: 'vide-grenier', date: '', place: 'Quartier de Beaulieu', description: 'Emplacements loués, buvette. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Fête du quartier', theme: 'fete', date: '', place: 'Quartier de Beaulieu', description: 'Fête annuelle, petit marché et atelier nettoyage. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Noël des Restos du Cœur — bourse aux jouets', theme: 'noel', date: '', place: 'Quartier de Beaulieu', description: 'Fin novembre / début décembre : vente, troc et don de jouets au profit des Restos du Cœur.', createdAt: t },
    ],
    proposals: [], questions: [], polls: [], pushSubscriptions: [], reminders: [], vapid: null,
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
  // Migration douce des anciennes bases + clés VAPID (générées une fois, stockées en base)
  state.pushSubscriptions = state.pushSubscriptions || [];
  state.reminders = state.reminders || [];
  // v1.2.0 : rattachement familial (null = personne seule ou référent famille)
  state.members.forEach(m => { if (m.familyHeadId === undefined) m.familyHeadId = null; });
  // v1.3.0 : champs optionnels des fiches + thème des événements
  state.members.forEach(m => {
    if (m.sexe === undefined) m.sexe = '';
    if (m.birthDate === undefined) m.birthDate = '';
    if (m.tenure === undefined) m.tenure = '';
    if (m.email === undefined) m.email = '';
  });
  state.events.forEach(e => { if (!e.theme) e.theme = 'autre'; });
  state.reminders.forEach(r => { if (!r.target) r.target = { type: 'tous', residence: '' }; });
  if (!state.vapid || !state.vapid.publicKey) { state.vapid = webpush.generateVAPIDKeys(); await persistNow(); }
  webpush.setVapidDetails('mailto:' + CONTACT_EMAIL, state.vapid.publicKey, state.vapid.privateKey);
  // Premier administrateur (créé une seule fois, aucun faux adhérent)
  if (!state.members.some(m => m.email === ADMIN_EMAIL)) {
    const [firstName, ...rest] = ADMIN_NAME.split(' ');
    state.members.push({ id: id(), firstName: firstName || 'Admin', lastName: rest.join(' '), residence: '', phone: '', email: ADMIN_EMAIL, membership: 'personne', familyHeadId: null, sexe: '', birthDate: '', tenure: '', role: 'admin', active: true, createdAt: now(), lastLoginAt: null });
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
  const type = t && ['tous', 'residence', 'admins', 'adherents'].includes(t.type) ? t.type : 'tous';
  return { type, residence: type === 'residence' ? normalizeResidence(t.residence) : '' };
}
function membresCibles(target) {
  const t = cleanTarget(target);
  return state.members.filter(m => m.active && m.email !== undefined).filter(m => {
    if (t.type === 'admins') return m.role === 'admin';
    if (t.type === 'adherents') return m.role !== 'admin';
    if (t.type === 'residence') return residenceKey(m.residence) === residenceKey(t.residence);
    return true;
  });
}
async function envoyerPush(title, body, url, target) {
  const payload = JSON.stringify({ title: clean(title, 120) || 'Comité de Beaulieu', body: clean(body, 300), url: clean(url, 300) || '/', icon: '/icon-192.png', badge: '/icon-192.png' });
  let envoyees = 0, echouees = 0;
  const cibles = membresCibles(target);
  const actifs = new Set(cibles.map(m => m.id));
  const restantes = [];
  for (const sub of state.pushSubscriptions) {
    if (!actifs.has(sub.memberId)) continue;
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
app.use(express.json({ limit: '200kb' }));
app.use(express.static(__dirname, { index: 'index.html', extensions: ['html'] }));

function baseUrl(req) { return APP_URL || (req.protocol + '://' + req.get('host')); }
function publicMember(m) {
  const rattaches = membresFamille(m.id);
  const referent = m.familyHeadId ? state.members.find(x => x.id === m.familyHeadId) : null;
  return { id: m.id, firstName: m.firstName, lastName: m.lastName, residence: m.residence, phone: m.phone, email: m.email,
    membership: m.membership, familyHeadId: m.familyHeadId || null, sexe: m.sexe || '', birthDate: m.birthDate || '', tenure: m.tenure || '', sansEmail: !m.email,
    familyHeadName: referent ? (referent.firstName + ' ' + referent.lastName).trim() : null,
    familyMembers: rattaches.map(x => ({ id: x.id, name: (x.firstName + ' ' + x.lastName).trim(), active: x.active })),
    role: m.role, active: m.active, createdAt: m.createdAt, lastLoginAt: m.lastLoginAt };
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
function requireAdmin(req, res, next) { if (req.member.role !== 'admin') return res.status(403).json({ error: 'Réservé aux administrateurs' }); next(); }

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

/* ---------- Auth ---------- */
app.post('/api/auth/request-link', async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  const member = state.members.find(m => m.email === email && m.active);
  // Réponse identique que le compte existe ou non (pas d'énumération)
  if (member) {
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
app.get('/api/config', (req, res) => res.json({ name: 'Comité des Habitants Monteux le lac', shortName: 'Comité de Beaulieu', sigle: 'CHB', motto: 'Œuvrer ensemble pour le bien-être de tous', city: 'Monteux, France, 84170', contactEmail: CONTACT_EMAIL, facebookUrl: FACEBOOK_URL }));
app.get('/api/health', (req, res) => { traiterRappels(); res.json({ ok: true, version: VERSION, database: pgPool ? 'postgres' : 'fichier-local', notifications: state ? state.pushSubscriptions.length : 0, emailConfigured: emailConfig().configured, keepAlive: KEEP_ALIVE_ACTIF }); });

/* ---------- Contenu partagé ---------- */
app.get('/api/content', requireAuth, (req, res) => {
  const decorate = (arr) => arr.map(x => ({ ...x, authorName: x.authorId ? memberName(x.authorId) : undefined,
    comments: (x.comments || []).map(c => ({ ...c, authorName: memberName(c.authorId) })) }));
  res.json({
    me: publicMember(req.member),
    events: [...state.events].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999')),
    news: [...state.news].sort((a, b) => b.createdAt - a.createdAt),
    proposals: decorate([...state.proposals].sort((a, b) => b.createdAt - a.createdAt)),
    questions: decorate([...state.questions].sort((a, b) => b.createdAt - a.createdAt)),
    polls: state.polls.map(p => ({ ...p, authorName: memberName(p.authorId),
      votes: p.votes.map(v => ({ ...v, name: memberName(v.memberId) })) })).sort((a, b) => b.createdAt - a.createdAt),
  });
});

// Calendrier + infos : administrateurs uniquement
app.post('/api/events', requireAuth, requireAdmin, async (req, res) => {
  const e = { id: id(), title: clean(req.body.title, 160), theme: cleanTheme(req.body.theme), date: clean(req.body.date, 40), place: clean(req.body.place, 160), description: clean(req.body.description, 2000), createdAt: now() };
  if (!e.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.events.push(e); await save(); res.json({ ok: true, event: e });
});
app.put('/api/events/:id', requireAuth, requireAdmin, async (req, res) => {
  const e = state.events.find(x => x.id === req.params.id); if (!e) return res.status(404).json({ error: 'Introuvable' });
  ['title', 'date', 'place', 'description'].forEach(k => { if (req.body[k] !== undefined) e[k] = clean(req.body[k], k === 'description' ? 2000 : 200); });
  if (req.body.theme !== undefined) e.theme = cleanTheme(req.body.theme);
  await save(); res.json({ ok: true, event: e });
});
app.delete('/api/events/:id', requireAuth, requireAdmin, async (req, res) => {
  state.events = state.events.filter(x => x.id !== req.params.id); await save(); res.json({ ok: true });
});
app.post('/api/news', requireAuth, requireAdmin, async (req, res) => {
  const n = { id: id(), title: clean(req.body.title, 160), body: clean(req.body.body, 3000), createdAt: now() };
  if (!n.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.news.push(n); await save(); res.json({ ok: true, news: n });
});
app.delete('/api/news/:id', requireAuth, requireAdmin, async (req, res) => {
  state.news = state.news.filter(x => x.id !== req.params.id); await save(); res.json({ ok: true });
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
  if (p.authorId !== req.member.id && req.member.role !== 'admin') return res.status(403).json({ error: 'Non autorisé' });
  state.proposals = state.proposals.filter(x => x.id !== p.id); await save(); res.json({ ok: true });
});

// Questions
app.post('/api/questions', requireAuth, async (req, res) => {
  const q = { id: id(), authorId: req.member.id, title: clean(req.body.title, 200), body: clean(req.body.body, 3000), comments: [], createdAt: now() };
  if (!q.title) return res.status(400).json({ error: 'Question obligatoire' });
  state.questions.push(q); await save(); res.json({ ok: true, question: q });
});
app.post('/api/questions/:id/comments', requireAuth, async (req, res) => {
  const q = state.questions.find(x => x.id === req.params.id); if (!q) return res.status(404).json({ error: 'Introuvable' });
  const body = clean(req.body.body, 2000); if (!body) return res.status(400).json({ error: 'Réponse vide' });
  q.comments.push({ id: id(), authorId: req.member.id, body, createdAt: now() }); await save(); res.json({ ok: true });
});
app.delete('/api/questions/:id', requireAuth, async (req, res) => {
  const q = state.questions.find(x => x.id === req.params.id); if (!q) return res.status(404).json({ error: 'Introuvable' });
  if (q.authorId !== req.member.id && req.member.role !== 'admin') return res.status(403).json({ error: 'Non autorisé' });
  state.questions = state.questions.filter(x => x.id !== q.id); await save(); res.json({ ok: true });
});

// Sondages de disponibilité oui/non
app.post('/api/polls', requireAuth, async (req, res) => {
  const p = { id: id(), authorId: req.member.id, title: clean(req.body.title, 200), description: clean(req.body.description, 2000), eventId: clean(req.body.eventId, 80) || null, votes: [], createdAt: now() };
  if (!p.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.polls.push(p); await save(); res.json({ ok: true, poll: p });
});
app.post('/api/polls/:id/vote', requireAuth, async (req, res) => {
  const p = state.polls.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'Introuvable' });
  const choice = req.body.choice === 'oui' ? 'oui' : req.body.choice === 'non' ? 'non' : null;
  if (!choice) return res.status(400).json({ error: 'Choix oui/non attendu' });
  p.votes = p.votes.filter(v => v.memberId !== req.member.id);
  p.votes.push({ memberId: req.member.id, choice, at: now() });
  await save();
  res.json({ ok: true, oui: p.votes.filter(v => v.choice === 'oui').length, non: p.votes.filter(v => v.choice === 'non').length });
});
app.delete('/api/polls/:id', requireAuth, async (req, res) => {
  const p = state.polls.find(x => x.id === req.params.id); if (!p) return res.status(404).json({ error: 'Introuvable' });
  if (p.authorId !== req.member.id && req.member.role !== 'admin') return res.status(403).json({ error: 'Non autorisé' });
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

/* ---------- Administration ---------- */
app.get('/api/admin/members', requireAuth, requireAdmin, (req, res) => {
  res.json({ members: state.members.map(publicMember).sort((a, b) => (a.lastName + a.firstName).localeCompare(b.lastName + b.firstName, 'fr')),
    residences: residencesConnues() });
});
app.get('/api/admin/residences', requireAuth, requireAdmin, (req, res) => res.json({ residences: residencesConnues() }));
// État de l'email automatique, sans jamais exposer la clé API
app.get('/api/admin/email-status', requireAuth, requireAdmin, (req, res) => res.json(emailConfig()));
app.post('/api/admin/members', requireAuth, requireAdmin, async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
  if (state.members.some(m => m.email === email)) return res.status(409).json({ error: 'Un adhérent avec cet email existe déjà' });
  if (req.body.membership === 'famille-membre') return res.status(400).json({ error: 'Un membre rattaché s’ajoute depuis la fiche du référent famille' });
  const m = { id: id(), firstName: clean(req.body.firstName, 80), lastName: clean(req.body.lastName, 80),
    residence: normalizeResidence(req.body.residence), phone: clean(req.body.phone, 40), email,
    membership: req.body.membership === 'famille' ? 'famille' : 'personne', familyHeadId: null,
    sexe: cleanSexe(req.body.sexe), birthDate: cleanBirthDate(req.body.birthDate), tenure: cleanTenure(req.body.tenure),
    role: req.body.role === 'admin' ? 'admin' : 'adherent', active: true, createdAt: now(), lastLoginAt: null };
  if (!m.firstName && !m.lastName) return res.status(400).json({ error: 'Nom ou prénom obligatoire' });
  state.members.push(m); await save();
  res.json({ ok: true, member: publicMember(m) });
});
// Ajouter un membre à la famille d'un référent : même invitation, même
// interface, aucun paiement supplémentaire (20 € portés par le référent).
app.post('/api/admin/members/:id/family-members', requireAuth, requireAdmin, async (req, res) => {
  const head = state.members.find(x => x.id === req.params.id); if (!head) return res.status(404).json({ error: 'Introuvable' });
  if (estRattache(head)) return res.status(400).json({ error: 'Ce membre est déjà rattaché à une famille : ajoutez le nouveau membre depuis la fiche du référent' });
  if (head.membership !== 'famille') return res.status(400).json({ error: 'Passez d’abord ce membre en adhésion famille (20 €), puis ajoutez les membres de sa famille' });
  const email = clean(req.body.email, 200).toLowerCase();
  // v1.3.0 : email facultatif pour un membre rattaché (enfant sans email ni
  // téléphone) : il figure dans les listes et statistiques, sans compte de
  // connexion, jusqu'à ce qu'un email lui soit ajouté.
  if (email && !validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
  if (email && state.members.some(m => m.email === email)) return res.status(409).json({ error: 'Un adhérent avec cet email existe déjà : modifiez sa fiche ou détachez-le plutôt que de créer un doublon' });
  const m = { id: id(), firstName: clean(req.body.firstName, 80), lastName: clean(req.body.lastName, 80),
    residence: normalizeResidence(req.body.residence !== undefined && clean(req.body.residence, 160) ? req.body.residence : head.residence),
    phone: clean(req.body.phone, 40), email,
    membership: 'famille-membre', familyHeadId: head.id,
    sexe: cleanSexe(req.body.sexe), birthDate: cleanBirthDate(req.body.birthDate), tenure: cleanTenure(req.body.tenure),
    role: 'adherent', active: true, createdAt: now(), lastLoginAt: null };
  if (!m.firstName && !m.lastName) return res.status(400).json({ error: 'Nom ou prénom obligatoire' });
  state.members.push(m); await save();
  if (!email) return res.json({ ok: true, member: publicMember(m), link: null, emailSent: false, emailReason: 'Membre sans email : aucun compte de connexion, il figure dans les listes et les statistiques.', expiresInDays: INVITE_DAYS });
  const r = await deliverLink(req, m, 'invite');
  res.json({ ok: true, member: publicMember(m), link: r.link, emailSent: r.emailSent, emailReason: r.emailReason, expiresInDays: INVITE_DAYS });
});
// Détacher un membre rattaché : il devient personne seule (15 €)
app.post('/api/admin/members/:id/detach', requireAuth, requireAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  if (!estRattache(m)) return res.status(400).json({ error: 'Ce membre n’est rattaché à aucune famille' });
  m.familyHeadId = null; m.membership = 'personne';
  await save(); res.json({ ok: true, member: publicMember(m) });
});
// Transférer le rôle de référent à un membre rattaché (départ d'un conjoint…)
app.post('/api/admin/members/:id/transfer-head', requireAuth, requireAdmin, async (req, res) => {
  const head = state.members.find(x => x.id === req.params.id); if (!head) return res.status(404).json({ error: 'Introuvable' });
  const nouveau = state.members.find(x => x.id === clean(req.body.newHeadId, 80));
  if (!nouveau || nouveau.familyHeadId !== head.id) return res.status(400).json({ error: 'Le nouveau référent doit être un membre rattaché à cette famille' });
  membresFamille(head.id).forEach(m => { if (m.id !== nouveau.id) m.familyHeadId = nouveau.id; });
  nouveau.familyHeadId = null; nouveau.membership = 'famille';
  head.membership = 'famille-membre'; head.familyHeadId = nouveau.id;
  await save(); res.json({ ok: true, member: publicMember(nouveau) });
});
app.put('/api/admin/members/:id', requireAuth, requireAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  ['firstName', 'lastName', 'phone'].forEach(k => { if (req.body[k] !== undefined) m[k] = clean(req.body[k], 160); });
  if (req.body.residence !== undefined) m.residence = normalizeResidence(req.body.residence);
  if (req.body.sexe !== undefined) m.sexe = cleanSexe(req.body.sexe);
  if (req.body.birthDate !== undefined) m.birthDate = cleanBirthDate(req.body.birthDate);
  if (req.body.tenure !== undefined) m.tenure = cleanTenure(req.body.tenure);
  if (req.body.email !== undefined) {
    const email = clean(req.body.email, 200).toLowerCase();
    if (email && !validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
    if (email && state.members.some(x => x.id !== m.id && x.email === email)) return res.status(409).json({ error: 'Un adhérent avec cet email existe déjà' });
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
    if (m.id === req.member.id && req.body.role !== 'admin') return res.status(400).json({ error: 'Vous ne pouvez pas vous rétrograder vous-même' });
    m.role = req.body.role === 'admin' ? 'admin' : 'adherent';
  }
  if (req.body.active !== undefined) {
    if (m.id === req.member.id && !req.body.active) return res.status(400).json({ error: 'Vous ne pouvez pas vous désactiver vous-même' });
    m.active = !!req.body.active;
    if (!m.active) state.sessions = state.sessions.filter(s => s.memberId !== m.id);
  }
  await save(); res.json({ ok: true, member: publicMember(m) });
});
app.post('/api/admin/members/:id/invite', requireAuth, requireAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  if (!m.active) return res.status(400).json({ error: 'Compte désactivé : réactivez-le avant d’envoyer une invitation' });
  if (!m.email) return res.status(400).json({ error: 'Ce membre est sans email : ajoutez un email à sa fiche pour lui créer un compte' });
  const r = await deliverLink(req, m, 'invite');
  // Le lien est toujours rendu à l'admin : secours si l'email n'est pas configuré ou échoue
  res.json({ ok: true, link: r.link, emailSent: r.emailSent, emailReason: r.emailReason, expiresInDays: INVITE_DAYS });
});
app.delete('/api/admin/members/:id', requireAuth, requireAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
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
  await save(); res.json({ ok: true, supprimes: ids.size });
});
app.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => {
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
  const parSexe = { F: 0, H: 0, nonRenseigne: 0 };
  const parTenure = { proprietaire: 0, locataire: 0, nonRenseigne: 0 };
  const tranches = [[0,17,'0-17 ans'],[18,29,'18-29 ans'],[30,44,'30-44 ans'],[45,59,'45-59 ans'],[60,74,'60-74 ans'],[75,999,'75 ans et +']];
  const pyramide = tranches.map(t => ({ tranche: t[2], F: 0, H: 0, autre: 0 }));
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
  res.json({ total: state.members.length, actifs: active.length, familles, personnes, membresRattaches,
    parSexe, parTenure, pyramide, agesRenseignes, sansEmail,
    foyers: familles + personnes,
    cotisationsAttendues: familles * 20 + personnes * 15,
    administrateurs: active.filter(m => m.role === 'admin').length,
    parResidence, parResidenceFoyers, propositions: state.proposals.length, questions: state.questions.length, sondages: state.polls.length, appareilsAbonnes: state.pushSubscriptions.length });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Route inconnue' }));

if (require.main === module) {
  initDb().then(() => app.listen(PORT, () => console.log('Comité de Beaulieu v' + VERSION + ' sur le port ' + PORT)))
    .catch(e => { console.error('Démarrage impossible :', e.message); process.exit(1); });
}
module.exports = { app, initDb, getState: () => state, sendEmail, emailConfig, normalizeResidence, membresCibles, cleanTarget, EVENT_THEMES, VERSION };
