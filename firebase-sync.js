import { initializeApp } from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-app.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  onSnapshot,
  deleteField,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
  collection,
  getDocs,
  deleteDoc,
  addDoc,
  query,
  where,
  documentId
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-firestore.js';
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut
} from 'https://www.gstatic.com/firebasejs/12.19.0/firebase-auth.js';
import { firebaseConfig } from './firebase-config.js';

// The store (DIC) is no longer hardcoded: it is looked up from users/{uid} after sign-in.
let STORE_ID = null;
let STORE_NAME = '';
const CONFIGURED = firebaseConfig.apiKey && !firebaseConfig.apiKey.includes('PASTE_') && firebaseConfig.projectId && !firebaseConfig.projectId.includes('PASTE_');

// Usernames are turned into this fake e-mail domain for Firebase sign-in
// (type "jky" on the login screen -> jky@rr7024.app). Typing a full e-mail also works.
const LOGIN_DOMAIN = 'rr7024.app';

let db = null;
let auth = null;
if (CONFIGURED) {
  const app = initializeApp(firebaseConfig);
  // Keep a copy on the phone: entries made with a weak or missing signal are stored locally and sent when the connection is back.
  try { db = initializeFirestore(app, { localCache: persistentLocalCache({ tabManager: persistentMultipleTabManager() }) }); }
  catch (e) { console.warn('[Firebase] offline storage not available, using online-only mode:', e); db = getFirestore(app); }
  auth = getAuth(app);
}
function sref(...segs) {
  if (!STORE_ID) throw new Error('No DIC assigned to this account');
  return doc(db, 'stores', STORE_ID, ...segs);
}
function scol(name) {
  if (!STORE_ID) throw new Error('No DIC assigned to this account');
  return collection(db, 'stores', STORE_ID, name);
}
function toEmail(username) {
  const u = String(username || '').trim().toLowerCase();
  return u.includes('@') ? u : u + '@' + LOGIN_DOMAIN;
}
const authSubscribers = [];
let lastAuthEmit = null;
window.RRAUTH = (CONFIGURED && auth) ? {
  signIn: (username, password) => signInWithEmailAndPassword(auth, toEmail(username), password),
  signOut: () => signOut(auth),
  onChange: (cb) => { authSubscribers.push(cb); if (lastAuthEmit) cb(...lastAuthEmit); },
  store: () => (STORE_ID ? { id: STORE_ID, name: STORE_NAME } : null),
  currentName: () => { const u = auth.currentUser; return (u && u.email && u.email.endsWith('@' + LOGIN_DOMAIN)) ? u.email.split('@')[0] : (u && u.email) || ''; },
  displayName: (user) => (user && user.email && user.email.endsWith('@' + LOGIN_DOMAIN)) ? user.email.split('@')[0] : (user && user.email) || ''
} : null;

function dateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
function dayRef(date = new Date()) {
  return sref('daily', dateKey(date));
}
function weeklyScheduleRef() {
  return sref('weeklySchedule', 'current');
}
function clean(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === 'number' && !Number.isFinite(value)) return null;
  if (Array.isArray(value)) return value.map(clean);
  if (typeof value === 'object') {
    const out = {};
    Object.entries(value).forEach(([k, v]) => { out[k] = clean(v); });
    return out;
  }
  return value;
}
function setStatus(text, ok = true) {
  const el = document.getElementById('firebase-save-status');
  if (!el) return;
  el.textContent = text;
  el.style.color = ok ? '#4ade80' : '#f87171';
}

// ── Safe saving ──────────────────────────────────────────────
// 1) Only the fields that CHANGED on this device are written, so a phone that still shows old numbers can no longer
//    overwrite what someone else just typed on another phone.
// 2) A failed save is never silent: a red banner shows, and the save is retried automatically.
const META_KEYS = new Set(['updatedAt', 'updatedMs']);
const baselines = new Map();   // doc path -> last known copy of that document
const failing = new Map();     // doc path -> what could not be saved
const retryFns = new Map();    // doc path -> function that tries again
let retryTimer = null, retryRound = 0;
let pendingState = null, saveTimer = null, flushing = false, deferredRemote = false;
const clone = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));
const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
function stripMeta(o) { const out = {}; if (o && typeof o === 'object') Object.keys(o).forEach(k => { if (!META_KEYS.has(k)) out[k] = o[k]; }); return out; }
function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b || a === null || b === null || typeof a !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const ka = Object.keys(a), kb = Object.keys(b);
  if (ka.length !== kb.length) return false;
  return ka.every(k => Object.prototype.hasOwnProperty.call(b, k) && deepEqual(a[k], b[k]));
}
function setBase(path, data) { baselines.set(path, clone(stripMeta(clean(data || {})))); }
// deletes: 'all' = a key that is gone locally is removed in the cloud; 'nested' = only below the top level; 'none' = never
function allowDelete(mode, depth) { return mode === 'all' || (mode === 'nested' && depth > 0); }
function buildPatch(prev, next, mode, depth = 0) {
  const out = {}; let changed = false;
  new Set([...Object.keys(prev || {}), ...Object.keys(next || {})]).forEach(k => {
    const a = prev ? prev[k] : undefined, b = next ? next[k] : undefined;
    if (b === undefined) { if (a !== undefined && allowDelete(mode, depth)) { out[k] = deleteField(); changed = true; } return; }
    if (isMap(a) && isMap(b)) { const sub = buildPatch(a, b, mode, depth + 1); if (sub.changed) { out[k] = sub.out; changed = true; } return; }
    if (!deepEqual(a, b)) { out[k] = b; changed = true; }
  });
  return { out, changed };
}
function mergeBase(prev, next, mode, depth = 0) {
  const out = clone(prev || {});
  Object.keys(next || {}).forEach(k => { out[k] = (isMap(next[k]) && isMap(out[k])) ? mergeBase(out[k], next[k], mode, depth + 1) : clone(next[k]); });
  Object.keys(prev || {}).forEach(k => { if (!(next && k in next) && allowDelete(mode, depth)) delete out[k]; });
  return out;
}
function refreshAlert() {
  const el = document.getElementById('save-alert'); if (!el) return;
  if (!failing.size) { el.style.display = 'none'; return; }
  const t = el.querySelector('span'); if (t) t.textContent = '⚠ Not saved yet (' + [...new Set(failing.values())].join(', ') + ') — retrying. Keep this page open.';
  el.style.display = 'flex';
}
function scheduleRetry() {
  clearTimeout(retryTimer);
  if (retryRound >= 8) return;    // stop after a while; the banner stays and "Retry now" still works
  const wait = Math.min(60000, 3000 * 2 ** retryRound); retryRound++;
  retryTimer = setTimeout(() => { retryNow(); }, wait);
}
async function retryNow() {
  clearTimeout(retryTimer);
  for (const [, fn] of [...retryFns.entries()]) { try { await fn(); } catch (e) { /* a new retry is already scheduled */ } }
}
function noteFailure(path, label, retryFn, err) {
  console.error('[Firebase] save failed (' + label + '):', err);
  failing.set(path, label); retryFns.set(path, retryFn);
  setStatus('⚠ ' + label + ' not saved — retrying…', false); refreshAlert(); scheduleRetry();
}
function noteSuccess(path) {
  failing.delete(path); retryFns.delete(path);
  if (!failing.size) { retryRound = 0; clearTimeout(retryTimer); }
  refreshAlert();
}
if (typeof window !== 'undefined') {
  window.addEventListener('online', () => { retryRound = 0; if (retryFns.size) retryNow(); });
  window.addEventListener('beforeunload', (e) => { if (pendingState || flushing || failing.size) { e.preventDefault(); e.returnValue = ''; } });
}
// Waits for the cloud to confirm. With no signal the change is already stored on the phone, so we carry on and report it.
async function sendWrite(promise, onLateFail) {
  const first = await Promise.race([promise.then(() => 'ok'), new Promise(r => setTimeout(() => r('slow'), 5000))]);
  if (first === 'ok') return 'ok';
  if (navigator.onLine) { setStatus('☁ Saving… (slow connection)'); await promise; return 'ok'; }
  setStatus('📴 Offline — saved on this phone, will send when you are back online');
  promise.then(() => { if (!failing.size) setStatus('✓ Saved to Firebase'); }).catch(onLateFail);
  return 'queued';
}
async function writeState(ref, state, opts = {}) {
  const path = ref.path, label = opts.label || 'Changes', mode = opts.deletes || 'all';
  const next = stripMeta(clean(state));
  const stamp = opts.stamp ? opts.stamp() : {};
  const base = baselines.get(path);
  let payload, mergeOpt;
  if (!base) { payload = { ...next, ...stamp }; mergeOpt = opts.merge ? { merge: true } : undefined; }
  else {
    const { out, changed } = buildPatch(base, next, mode);
    if (!changed) { noteSuccess(path); return false; }
    payload = { ...out, ...stamp }; mergeOpt = { merge: true };
  }
  const prev = base;
  baselines.set(path, prev ? mergeBase(prev, next, mode) : clone(next));
  const undo = () => { if (prev) baselines.set(path, prev); else baselines.delete(path); };
  const fail = (err) => { undo(); noteFailure(path, label, () => writeState(ref, state, opts), err); };
  try { const r = await sendWrite(setDoc(ref, payload, mergeOpt), fail); noteSuccess(path); return r === 'queued' ? 'queued' : true; }
  catch (err) { fail(err); throw err; }
}
async function getWithBase(ref) {
  const snap = await getDoc(ref);
  setBase(ref.path, snap.exists() ? snap.data() : {});
  return snap;
}
async function loadDay() {
  if (!CONFIGURED || !db) { setStatus('⚠ Firebase config needed', false); return null; }
  try {
    const snap = await getWithBase(dayRef());
    if (!snap.exists()) { setStatus('☁ Firebase ready — new day'); return null; }
    setStatus('☁ Loaded from Firebase');
    return snap.data();
  } catch (err) { console.error('[Firebase] load failed:', err); setStatus('⚠ Firebase load failed', false); throw err; }
}
async function saveDay(state, immediate = false) {
  if (!CONFIGURED || !db) return;
  pendingState = clean(state);
  if (!immediate) { clearTimeout(saveTimer); saveTimer = setTimeout(() => flushSave(), 350); return; }
  await flushSave();
}
async function flushSave() {
  if (!pendingState) return;
  const state = pendingState; pendingState = null; flushing = true; setStatus('☁ Saving...');
  const ref = dayRef();
  try {
    const r = await writeState(ref, state, { merge: true, deletes: 'nested', label: 'Today’s entries', stamp: () => ({ updatedAt: serverTimestamp() }) });
    if (!failing.size && r !== 'queued') setStatus('✓ Saved to Firebase');
  } catch (err) { /* writeState already showed the banner and scheduled a retry */ }
  finally { flushing = false; }
  if (deferredRemote && !pendingState && !failing.size) { deferredRemote = false; refreshFromServer(); }
}
// Live updates: when another phone changes today's entries, this screen follows (see onRemoteDay in index.html).
// The callback returns false when the screen is busy (someone is typing); the change is then NOT marked as seen,
// so a later save can never write old numbers over it, and we try again shortly.
let unsubDay = null, dayWatchCb = null, retryRemoteTimer = null;
function deliverRemote(ref, data) {
  const cur = stripMeta(clean(data || {}));
  let applied = true;
  try { if (dayWatchCb) applied = dayWatchCb(data) !== false; } catch (e) { console.error(e); }
  if (!applied) { clearTimeout(retryRemoteTimer); retryRemoteTimer = setTimeout(refreshFromServer, 2000); return; }
  baselines.set(ref.path, clone(cur));
}
function watchDay(cb) {
  if (!CONFIGURED || !db) return;
  dayWatchCb = cb;
  if (unsubDay) unsubDay();
  const ref = dayRef();
  unsubDay = onSnapshot(ref, (snap) => {
    if (snap.metadata && snap.metadata.hasPendingWrites) return;      // our own change, not yet confirmed
    const data = snap.exists() ? snap.data() : null;
    const cur = stripMeta(clean(data || {}));
    const base = baselines.get(ref.path);
    if (base && deepEqual(cur, base)) return;                          // nothing new
    if (pendingState || flushing) { deferredRemote = true; return; }   // finish our own save first
    deliverRemote(ref, data);
  }, (err) => console.warn('[Firebase] live updates stopped:', err));
}
async function refreshFromServer() {
  try {
    if (pendingState || flushing) { clearTimeout(retryRemoteTimer); retryRemoteTimer = setTimeout(refreshFromServer, 1500); return; }
    const ref = dayRef(), snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : null, cur = stripMeta(clean(data || {})), base = baselines.get(ref.path);
    if (base && deepEqual(cur, base)) return;
    deliverRemote(ref, data);
  } catch (e) { /* offline: try again on the next update */ }
}
async function loadWeeklySchedule() {
  if (!CONFIGURED || !db) { setStatus('⚠ Firebase config needed', false); return null; }
  const snap = await getWithBase(weeklyScheduleRef());
  if (!snap.exists()) return null;
  return snap.data();
}
async function saveWeeklySchedule(schedule) {
  if (!CONFIGURED || !db) { setStatus('⚠ Firebase config needed', false); return; }
  try {
    await writeState(weeklyScheduleRef(), { weeklySchedule: schedule }, { merge: true, deletes: 'none', label: 'Schedule', stamp: () => ({ updatedAt: serverTimestamp() }) });
    setStatus('✓ Schedule saved to Firebase');
  } catch (err) {
    console.error('[Firebase] weekly schedule save failed:', err);
    setStatus('⚠ Schedule save failed — check connection', false);
    throw err;
  }
}
function dailyCheckerRef(monthKey) {
  return sref('dailyChecker', monthKey);
}
async function loadDailyChecker(monthKey) {
  if (!CONFIGURED || !db) { setStatus('⚠ Firebase config needed', false); throw new Error('Firebase is not configured'); }
  try {
    const snap = await getWithBase(dailyCheckerRef(monthKey));
    return snap.exists() ? snap.data() : null;
  } catch (err) {
    console.error('[Firebase] Daily Checker load failed:', err);
    setStatus('⚠ Daily Checker load failed', false);
    throw err;
  }
}
const dailyCheckerSaveTimers = new Map();
const dailyCheckerPending = new Map();
async function saveDailyChecker(monthKey, entries, immediate = false) {
  if (!CONFIGURED || !db) throw new Error('Firebase is not configured');
  dailyCheckerPending.set(monthKey, clean(entries));
  if (!immediate) {
    clearTimeout(dailyCheckerSaveTimers.get(monthKey));
    dailyCheckerSaveTimers.set(monthKey, setTimeout(() => { flushDailyChecker(monthKey).catch(() => {}); }, 400));
    return;
  }
  clearTimeout(dailyCheckerSaveTimers.get(monthKey));
  await flushDailyChecker(monthKey);
}
async function flushDailyChecker(monthKey) {
  if (!dailyCheckerPending.has(monthKey)) return;
  const entries = dailyCheckerPending.get(monthKey);
  dailyCheckerPending.delete(monthKey);
  dailyCheckerSaveTimers.delete(monthKey);
  setStatus('☁ Saving Daily Checker...');
  try {
    await writeState(dailyCheckerRef(monthKey), { month: monthKey, entries }, { merge: true, deletes: 'nested', label: 'Daily Checker', stamp: () => ({ updatedAt: serverTimestamp() }) });
    setStatus('✓ Daily Checker saved to Firebase');
  } catch (err) {
    console.error('[Firebase] Daily Checker save failed:', err);
    dailyCheckerPending.set(monthKey, entries);
    setStatus('⚠ Daily Checker save failed — check connection', false);
    throw err;
  }
}
async function clearDailyChecker(monthKey) {
  await saveDailyChecker(monthKey, {}, true);
}

function nonCashRef(month) {
  return sref('nonCash', month);
}
async function loadNonCash(month) {
  if (!CONFIGURED || !db) return null;
  const snap = await getWithBase(nonCashRef(month));
  return snap.exists() ? snap.data() : null;
}
async function saveNonCash(month, state) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await writeState(nonCashRef(month), state, { deletes: 'all', label: 'Non-cash' });
}
// PMF – one document per saved Product Movement Form
async function listPmf() {
  if (!CONFIGURED || !db) return null;
  const snap = await getDocs(scol('pmf'));
  return snap.docs.map(d => ({ ...d.data(), id: d.id }));
}
async function savePmf(id, form) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await setDoc(sref('pmf', id), clean(form));
}
async function deletePmf(id) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await deleteDoc(sref('pmf', id));
}
// Discount report – one document per month (e.g. 2026-11)
async function loadDiscounts(month) {
  if (!CONFIGURED || !db) return null;
  const snap = await getWithBase(sref('discounts', month));
  return snap.exists() ? snap.data() : null;
}
async function saveDiscounts(month, state) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await writeState(sref('discounts', month), state, { deletes: 'all', label: 'Discounts' });
}
// OSS Attendance – one document per month and cut-off (e.g. 2026-11-b)
async function loadOss(id) {
  if (!CONFIGURED || !db) return null;
  const snap = await getWithBase(sref('ossAttendance', id));
  return snap.exists() ? snap.data() : null;
}
async function saveOss(id, state) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await writeState(sref('ossAttendance', id), state, { deletes: 'all', label: 'OSS Attendance' });
}
// MAT (Summary of Adjustments) – one document per month and cut-off (e.g. 2026-11-b)
async function loadMat(id) {
  if (!CONFIGURED || !db) return null;
  const snap = await getWithBase(sref('matAdjustments', id));
  return snap.exists() ? snap.data() : null;
}
async function saveMat(id, state) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await writeState(sref('matAdjustments', id), state, { deletes: 'all', label: 'MAT' });
}
// Manage Products: added/removed products, groups and mapping names live in ONE shared document, so they survive
// code updates and show up on every device. (index.html already calls these two functions.)
function productConfigRef() {
  return sref('config', 'products');
}
async function loadProductConfig() {
  if (!CONFIGURED || !db) return null;
  const snap = await getWithBase(productConfigRef());
  return snap.exists() ? snap.data() : null;
}
// Live updates for the product list. Same idea as watchDay: a change is only marked as seen once the screen has applied it.
let unsubProducts = null, retryProductsTimer = null;
function watchProductConfig(cb) {
  if (!CONFIGURED || !db) return;
  if (unsubProducts) unsubProducts();
  const ref = productConfigRef();
  let latest = null;
  const deliver = () => {
    clearTimeout(retryProductsTimer);
    const cur = stripMeta(clean(latest || {})), base = baselines.get(ref.path);
    if (base && deepEqual(cur, base)) return;
    let applied = false;
    try { applied = cb(latest ? clone(latest) : null) !== false; } catch (e) { console.error(e); }
    if (applied) baselines.set(ref.path, clone(cur));
    else retryProductsTimer = setTimeout(deliver, 2000);
  };
  unsubProducts = onSnapshot(ref, (snap) => {
    if (snap.metadata && snap.metadata.hasPendingWrites) return;
    latest = snap.exists() ? snap.data() : null;
    deliver();
  }, (err) => console.warn('[Firebase] product live updates stopped:', err));
}
async function saveProductConfig(payload) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await writeState(productConfigRef(), payload, { deletes: 'all', label: 'Product settings', stamp: () => ({ updatedMs: Date.now() }) });
  return true;
}
// Sales fields that must survive day changes and code updates (everything except Sales / TC / Waste / Discount)
async function loadSalesKeep() {
  if (!CONFIGURED || !db) return null;
  const snap = await getDoc(sref('config', 'salesKeep'));
  return snap.exists() ? snap.data() : null;
}
async function saveSalesKeep(vals) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  const ref = sref('config', 'salesKeep');
  const fail = (err) => noteFailure(ref.path, 'Sales fields', () => saveSalesKeep(vals), err);
  try { await sendWrite(setDoc(ref, clean({ ...vals, updatedMs: Date.now() }), { merge: true }), fail); noteSuccess(ref.path); }
  catch (err) { fail(err); throw err; }
  return true;
}
// Forecast – numbered product list, product links and typed order quantities (one shared document)
async function loadForecast() {
  if (!CONFIGURED || !db) return null;
  const snap = await getWithBase(sref('forecast', 'state'));
  return snap.exists() ? snap.data() : null;
}
async function saveForecast(state) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await writeState(sref('forecast', 'state'), state, { deletes: 'all', label: 'Forecast' });
}
// FCPO – incoming orders (DRY / BAK / CHI) and item-code mapping, one shared document
async function loadFcpo() {
  if (!CONFIGURED || !db) return null;
  const snap = await getWithBase(sref('fcpo', 'state'));
  return snap.exists() ? snap.data() : null;
}
async function saveFcpo(state) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  await writeState(sref('fcpo', 'state'), state, { deletes: 'all', label: 'FCPO' });
}
// Help assistant: remember questions it could not answer and videos that did not help (stores/<DIC>/helpLog)
async function logHelp(entry) {
  if (!CONFIGURED || !db || !STORE_ID) return;
  try { await addDoc(scol('helpLog'), { ...clean(entry), at: serverTimestamp() }); }
  catch (err) { console.warn('[Firebase] help log failed:', err); }
}
// Past days, for the calendar. Read-only: nothing here sets a save baseline or writes.
async function listDays(month) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  const snap = await getDocs(query(scol('daily'), where(documentId(), '>=', month + '-01'), where(documentId(), '<=', month + '-31')));
  return snap.docs.map(d => ({ id: d.id, data: d.data() }));
}
async function loadDayByKey(key) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  const snap = await getDoc(sref('daily', key));
  return snap.exists() ? snap.data() : null;
}
// MTD TGT / MTD LY per day, one document per month
async function loadSalesPlan(month) {
  if (!CONFIGURED || !db) return null;
  const snap = await getDoc(sref('salesPlan', month));
  return snap.exists() ? snap.data() : null;
}
async function saveSalesPlan(month, part) {
  if (!CONFIGURED || !db) throw new Error('Firebase not configured');
  const ref = sref('salesPlan', month);
  const fail = (err) => noteFailure(ref.path, 'Sales targets', () => saveSalesPlan(month, part), err);
  try { await sendWrite(setDoc(ref, clean(part), { merge: true }), fail); noteSuccess(ref.path); }
  catch (err) { fail(err); throw err; }
}
window.RRFB = { listDays, loadDayByKey, loadSalesPlan, saveSalesPlan, watchDay, watchProductConfig, retryNow, hasUnsaved: () => !!(pendingState || flushing || failing.size), loadSalesKeep, saveSalesKeep, logHelp, loadForecast, saveForecast, loadFcpo, saveFcpo, dateKey, loadDay, saveDay, flushSave, loadWeeklySchedule, saveWeeklySchedule, loadDailyChecker, saveDailyChecker, clearDailyChecker, setStatus, loadNonCash, saveNonCash, listPmf, savePmf, deletePmf, loadDiscounts, saveDiscounts, loadOss, saveOss, loadMat, saveMat, loadProductConfig, saveProductConfig };
// ── One user = one DIC ───────────────────────────────────────
// After sign-in we read users/{uid} (only that user can read it, nobody can write it from the app).
// It says which store the account belongs to, e.g. { storeId: "RR7024", storeName: "RR Waltermart Plaridel" }.
// The page only starts once this is known, and the database rules enforce the same thing server-side.
async function resolveStore(user) {
  const snap = await getDoc(doc(db, 'users', user.uid));
  const data = snap.exists() ? snap.data() : null;
  if (!data || !data.storeId) { const e = new Error('No DIC assigned'); e.code = 'rr/no-store'; throw e; }
  STORE_ID = String(data.storeId);
  STORE_NAME = String(data.storeName || data.storeId);
  return { id: STORE_ID, name: STORE_NAME };
}
function emitAuth(user, store, err) {
  lastAuthEmit = [user, store, err];
  authSubscribers.forEach(cb => { try { cb(user, store, err); } catch (e) { console.error(e); } });
}
window.RRFB.storeId = () => STORE_ID;
window.dispatchEvent(new CustomEvent('rr-auth-ready'));
if (window.RRAUTH) {
  let announced = false, lastFail = null;
  onAuthStateChanged(auth, async (user) => {
    if (!user) { STORE_ID = null; STORE_NAME = ''; announced = false; emitAuth(null, null, lastFail); lastFail = null; return; }
    try {
      const store = await resolveStore(user);
      emitAuth(user, store, null);
      if (!announced) { announced = true; window.dispatchEvent(new CustomEvent('rr-firebase-ready')); }
    } catch (err) {
      console.error('[Firebase] store lookup failed:', err);
      lastFail = err;
      await signOut(auth); // fires the !user branch above, which reports the error
    }
  });
}
