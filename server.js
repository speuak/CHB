'use strict';
/* Comité de Beaulieu — application collaborative v1.0.1
   Connexion sans mot de passe (lien magique), rôles admin/adhérent.
   Base : Neon Postgres gratuit permanent via DATABASE_URL (recommandé).
   Sans DATABASE_URL : fichier JSON local (développement/tests uniquement,
   les données sont perdues à chaque redéploiement sur Render gratuit). */
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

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

const id = () => crypto.randomUUID();
const now = () => Date.now();
const hash = (s) => crypto.createHash('sha256').update(String(s)).digest('hex');
const newToken = () => crypto.randomBytes(32).toString('base64url');
const clean = (s, max = 500) => String(s == null ? '' : s).trim().slice(0, max);
const validEmail = (s) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s);

function seedState() {
  const t = now();
  return {
    version: 1,
    members: [], tokens: [], sessions: [],
    events: [
      { id: id(), title: 'Tournoi de pétanque', date: '', place: 'Quartier de Beaulieu', description: 'Animation envisagée en début d’année. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Vide-grenier', date: '', place: 'Quartier de Beaulieu', description: 'Emplacements loués, buvette. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Fête du quartier', date: '', place: 'Quartier de Beaulieu', description: 'Fête annuelle, petit marché et atelier nettoyage. Date à confirmer.', createdAt: t },
      { id: id(), title: 'Noël des Restos du Cœur — bourse aux jouets', date: '', place: 'Quartier de Beaulieu', description: 'Fin novembre / début décembre : vente, troc et don de jouets au profit des Restos du Cœur.', createdAt: t },
    ],
    proposals: [], questions: [], polls: [],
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
  // Premier administrateur (créé une seule fois, aucun faux adhérent)
  if (!state.members.some(m => m.email === ADMIN_EMAIL)) {
    const [firstName, ...rest] = ADMIN_NAME.split(' ');
    state.members.push({ id: id(), firstName: firstName || 'Admin', lastName: rest.join(' '), residence: '', phone: '', email: ADMIN_EMAIL, membership: 'personne', role: 'admin', active: true, createdAt: now(), lastLoginAt: null });
    await persistNow();
    console.log('Premier administrateur créé : ' + ADMIN_EMAIL);
  }
}
async function persistNow() {
  if (pgPool) await pgPool.query('INSERT INTO app_state(id,data) VALUES(1,$1) ON CONFLICT(id) DO UPDATE SET data=EXCLUDED.data', [JSON.stringify(state)]);
  else fs.writeFileSync(DATA_FILE, JSON.stringify(state, null, 2));
}
function save() { saveQueue = saveQueue.then(persistNow).catch(e => console.error('Sauvegarde:', e.message)); return saveQueue; }

/* ---------- Email (API HTTPS, SMTP bloqué sur Render gratuit) ---------- */
async function sendEmail(to, subject, text) {
  const from = process.env.EMAIL_FROM;
  if (!from) return { sent: false, reason: 'EMAIL_FROM non configuré' };
  try {
    if (process.env.BREVO_API_KEY) {
      const r = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST', headers: { 'api-key': process.env.BREVO_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ sender: { email: from, name: 'Comité des Habitants de Beaulieu (CHB)' }, to: [{ email: to }], subject, textContent: text }),
      });
      return { sent: r.ok, reason: r.ok ? '' : 'Brevo HTTP ' + r.status };
    }
    if (process.env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { authorization: 'Bearer ' + process.env.RESEND_API_KEY, 'content-type': 'application/json' },
        body: JSON.stringify({ from: 'Comité des Habitants de Beaulieu (CHB) <' + from + '>', to: [to], subject, text }),
      });
      return { sent: r.ok, reason: r.ok ? '' : 'Resend HTTP ' + r.status };
    }
    return { sent: false, reason: 'Aucune clé email configurée' };
  } catch (e) { return { sent: false, reason: e.message }; }
}

/* ---------- App ---------- */
const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '200kb' }));
app.use(express.static(__dirname, { index: 'index.html', extensions: ['html'] }));

function baseUrl(req) { return APP_URL || (req.protocol + '://' + req.get('host')); }
function publicMember(m) { return { id: m.id, firstName: m.firstName, lastName: m.lastName, residence: m.residence, phone: m.phone, email: m.email, membership: m.membership, role: m.role, active: m.active, createdAt: m.createdAt, lastLoginAt: m.lastLoginAt }; }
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
app.get('/api/health', (req, res) => res.json({ ok: true, version: '1.0.1', database: pgPool ? 'postgres' : 'fichier-local' }));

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
  const e = { id: id(), title: clean(req.body.title, 160), date: clean(req.body.date, 40), place: clean(req.body.place, 160), description: clean(req.body.description, 2000), createdAt: now() };
  if (!e.title) return res.status(400).json({ error: 'Titre obligatoire' });
  state.events.push(e); await save(); res.json({ ok: true, event: e });
});
app.put('/api/events/:id', requireAuth, requireAdmin, async (req, res) => {
  const e = state.events.find(x => x.id === req.params.id); if (!e) return res.status(404).json({ error: 'Introuvable' });
  ['title', 'date', 'place', 'description'].forEach(k => { if (req.body[k] !== undefined) e[k] = clean(req.body[k], k === 'description' ? 2000 : 200); });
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

/* ---------- Administration ---------- */
app.get('/api/admin/members', requireAuth, requireAdmin, (req, res) => {
  res.json({ members: state.members.map(publicMember).sort((a, b) => (a.lastName + a.firstName).localeCompare(b.lastName + b.firstName)) });
});
app.post('/api/admin/members', requireAuth, requireAdmin, async (req, res) => {
  const email = clean(req.body.email, 200).toLowerCase();
  if (!validEmail(email)) return res.status(400).json({ error: 'Adresse email invalide' });
  if (state.members.some(m => m.email === email)) return res.status(409).json({ error: 'Un adhérent avec cet email existe déjà' });
  const m = { id: id(), firstName: clean(req.body.firstName, 80), lastName: clean(req.body.lastName, 80),
    residence: clean(req.body.residence, 160), phone: clean(req.body.phone, 40), email,
    membership: req.body.membership === 'famille' ? 'famille' : 'personne',
    role: req.body.role === 'admin' ? 'admin' : 'adherent', active: true, createdAt: now(), lastLoginAt: null };
  if (!m.firstName && !m.lastName) return res.status(400).json({ error: 'Nom ou prénom obligatoire' });
  state.members.push(m); await save();
  res.json({ ok: true, member: publicMember(m) });
});
app.put('/api/admin/members/:id', requireAuth, requireAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  ['firstName', 'lastName', 'residence', 'phone'].forEach(k => { if (req.body[k] !== undefined) m[k] = clean(req.body[k], 160); });
  if (req.body.membership !== undefined) m.membership = req.body.membership === 'famille' ? 'famille' : 'personne';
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
  const r = await deliverLink(req, m, 'invite');
  // Le lien est toujours rendu à l'admin : secours si l'email n'est pas configuré ou échoue
  res.json({ ok: true, link: r.link, emailSent: r.emailSent, emailReason: r.emailReason, expiresInDays: INVITE_DAYS });
});
app.delete('/api/admin/members/:id', requireAuth, requireAdmin, async (req, res) => {
  const m = state.members.find(x => x.id === req.params.id); if (!m) return res.status(404).json({ error: 'Introuvable' });
  if (m.id === req.member.id) return res.status(400).json({ error: 'Vous ne pouvez pas vous supprimer vous-même' });
  state.members = state.members.filter(x => x.id !== m.id);
  state.sessions = state.sessions.filter(s => s.memberId !== m.id);
  state.tokens = state.tokens.filter(t => t.memberId !== m.id);
  await save(); res.json({ ok: true });
});
app.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => {
  const active = state.members.filter(m => m.active);
  const familles = active.filter(m => m.membership === 'famille').length;
  const personnes = active.filter(m => m.membership !== 'famille').length;
  const parResidence = {};
  active.forEach(m => { const r = m.residence || '(non renseignée)'; parResidence[r] = (parResidence[r] || 0) + 1; });
  res.json({ total: state.members.length, actifs: active.length, familles, personnes,
    cotisationsAttendues: familles * 20 + personnes * 15,
    administrateurs: active.filter(m => m.role === 'admin').length,
    parResidence, propositions: state.proposals.length, questions: state.questions.length, sondages: state.polls.length });
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Route inconnue' }));

if (require.main === module) {
  initDb().then(() => app.listen(PORT, () => console.log('Comité de Beaulieu v1.0.1 sur le port ' + PORT)))
    .catch(e => { console.error('Démarrage impossible :', e.message); process.exit(1); });
}
module.exports = { app, initDb, getState: () => state };
