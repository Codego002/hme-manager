"use strict";

const API_KEY_PLACEHOLDER = "<API_KEY>";
const STORAGE_KEY = "hme-api-key";

const $ = (id) => document.getElementById(id);
const statusEl = $("status");
const viewTitleEl = $("viewTitle");
const responsePreviewEl = $("responsePreview");
const actualOutputEl = $("actualOutput");
const requestPreviewEl = $("requestPreview");
const curlOutputEl = $("curlOutput");
const methodBadge = $("methodBadge");
const endpointList = $("endpointList");
const tableEl = $("table");
const aliasSourceEl = $("aliasSource");
const aliasFilterInput = $("aliasFilterInput");
const aliasTabs = $("aliasTabs");
const aliasCountSub = $("aliasCountSub");
const createAliasForm = $("createAliasForm");
const sessionIndicatorEl = $("sessionIndicator");
const sessionMiniStatusEl = $("sessionMiniStatus");
const sessionMiniEl = $("sessionMini");
const sessionDotEl = $("sessionDot");
const autoRefreshMiniEl = $("autoRefreshMini");
const sessionMailEl = $("sessionMail");
const sessionRequiredEl = $("sessionRequired");
const sessionDsidEl = $("sessionDsid");
const sessionHostEl = $("sessionHost");
const sessionSavedAtEl = $("sessionSavedAt");
const sessionSyncedAtEl = $("sessionSyncedAt");
const sessionStateEl = $("sessionState");
const autoRefreshEnabledEl = $("autoRefreshEnabled");
const autoRefreshIntervalEl = $("autoRefreshInterval");
const autoRefreshStatusEl = $("autoRefreshStatus");
const sessionRegionEl = $("sessionRegion");
const mailFolderSelect = $("mailFolderSelect");
const mailAliasSelect = $("mailAliasSelect");
const mailListEl = $("mailList");
const mailReaderEl = $("mailReader");
const toastsEl = $("toasts");

const VIEW_TITLES = { aliases: "Liste des alias", inbox: "Boîte de réception", builder: "API Builder", session: "Session & actualisation automatique" };

let aliasRows = [];
let aliasesLoadedOnce = false;
let lastSessionStatus = null;
let lastAliasSyncAt = null;
let lastSessionRefreshAt = null;
let lastAutoRefresh = null;
let autoRefreshCountdownTimer = null;
let currentOperation = "list";
let currentView = "aliases";
let mailFolders = [];
let mailMessages = [];        // currently displayed (after alias filter)
let mailAllMessages = [];     // cached messages of the current folder
let mailCacheFolder = null;
let mailCacheAt = null;
let mailTotal = null;
const mailDetailCache = new Map();
let mailAliasFilter = "";
let currentMailGuid = null;
let inboxLoadedOnce = false;
let mailPollTimer = null;
const MAIL_POLL_MS = 20000;

const operations = {
  status: { method: "GET", path: "/v1/session/status", body: null },
  refresh: { method: "POST", path: "/v1/session/refresh", body: null },
  list: { method: "GET", path: "/v1/aliases", body: null },
  create: { method: "POST", path: "/v1/aliases", body: { label: "GPT", note: "" } },
  disable: { method: "POST", path: "/v1/aliases/{anonymousId}/disable", body: null },
  enable: { method: "POST", path: "/v1/aliases/{anonymousId}/enable", body: null },
  delete: { method: "POST", path: "/v1/aliases/{anonymousId}/delete", body: null },
  mailFolders: { method: "GET", path: "/v1/mail/folders", body: null },
  mailMessages: { method: "GET", path: "/v1/mail/messages?limit=20&offset=0", body: null },
  mailMessage: { method: "GET", path: "/v1/mail/messages/{guid}", body: null }
};

const META = { service: "hme-manager", version: "1", requestId: null };
const responseExamples = {
  status: { ok: true, data: { metadataDetected: true, persistedSession: true, sessionValid: true, needsReauth: false, lastRefreshAt: 1778246060, lastValidAt: 1778246060, lastSavedAt: 1778246000, expiresHint: "apple-controlled", lastError: null, metadata: { dsid: "608658063", host: "p119-maildomainws.icloud.com" }, hme: { selectedForwardTo: "user@example.com", aliasCount: 1 } }, error: null, meta: META },
  refresh: { ok: true, data: { metadataDetected: true, persistedSession: true, sessionValid: true, needsReauth: false, lastRefreshAt: 1778246060, lastValidAt: 1778246060, lastSavedAt: 1778246000, expiresHint: "apple-controlled", lastError: null, metadata: { dsid: "608658063", host: "p119-maildomainws.icloud.com" }, hme: { selectedForwardTo: "user@example.com", aliasCount: 1 } }, error: null, meta: META },
  list: { ok: true, data: [{ origin: "ON_DEMAND", anonymousId: "example123", domain: "", forwardToEmail: "user@example.com", hme: "example.alias@icloud.com", label: "GPT", note: "", createTimestamp: 1778246060430, isActive: true, recipientMailId: "" }], error: null, meta: META },
  create: { ok: true, data: { origin: "ON_DEMAND", anonymousId: "newalias123", domain: "", hme: "new.alias@icloud.com", label: "GPT", note: "", createTimestamp: 1778246060430, isActive: true, recipientMailId: "" }, error: null, meta: META },
  disable: { ok: true, data: { anonymousId: "example123", isActive: false }, error: null, meta: META },
  enable: { ok: true, data: { anonymousId: "example123", isActive: true }, error: null, meta: META },
  delete: { ok: true, data: { anonymousId: "example123", deleted: true }, error: null, meta: META },
  mailFolders: { ok: true, data: [{ guid: "folder-guid-1", name: "Inbox", role: "INBOX", unreadCount: 2, totalCount: 48 }], error: null, meta: META },
  mailMessages: { ok: true, data: { folder: "folder-guid-1", offset: 0, total: 48, messages: [{ guid: "message-guid-1", from: "OpenAI <noreply@openai.com>", to: "example.alias@icloud.com", subject: "Your verification code", date: "2026-08-13T02:00:00+00:00", snippet: "Your code is 123456", isRead: false }] }, error: null, meta: META },
  mailMessage: { ok: true, data: { guid: "message-guid-1", from: "OpenAI <noreply@openai.com>", to: "example.alias@icloud.com", subject: "Your verification code", date: "2026-08-13T02:00:00+00:00", snippet: "", isRead: true, textBody: "Your code is 123456", htmlBody: "", attachments: [] }, error: null, meta: META }
};

// ---------- API key ----------
function getStoredApiKey() { return localStorage.getItem(STORAGE_KEY) || ""; }
function setStoredApiKey(key) { localStorage.setItem(STORAGE_KEY, key); }
function readApiKey() { return getStoredApiKey(); }

function apiHeaders() {
  const key = readApiKey();
  if (!key) { showModal(); throw new Error("MISSING_API_KEY"); }
  return { "Content-Type": "application/json", "X-API-Key": key };
}

// ---------- status / output ----------
function setStatus(text) {
  statusEl.textContent = text;
}

// ---------- toasts & clipboard ----------
function toast(message, kind = "info") {
  setStatus(message);
  if (!toastsEl) return;
  const item = document.createElement("div");
  item.className = `toast ${kind}`;
  item.textContent = message;
  toastsEl.appendChild(item);
  while (toastsEl.children.length > 4) toastsEl.removeChild(toastsEl.firstChild);
  window.setTimeout(() => {
    item.classList.add("leaving");
    window.setTimeout(() => item.remove(), 240);
  }, 3200);
}

async function copyText(text, label = "Copié") {
  if (!text) return false;
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const scratch = document.createElement("textarea");
      scratch.value = text;
      scratch.style.position = "fixed";
      scratch.style.opacity = "0";
      document.body.appendChild(scratch);
      scratch.select();
      document.execCommand("copy");
      scratch.remove();
    }
    toast(`${label} : ${text.length > 42 ? text.slice(0, 42) + "…" : text}`, "ok");
    return true;
  } catch (error) {
    toast("Échec de la copie, veuillez sélectionner le texte manuellement", "bad");
    return false;
  }
}

function show(data, isError = false) {
  setStatus(isError ? "Une erreur s'est produite" : "Terminé", isError);
  if (isError) {
    const message = data && data.error && (data.error.message || data.error.code)
      ? (data.error.message || data.error.code)
      : "Une erreur s'est produite";
    toast(String(message).slice(0, 160), "bad");
  }
  showActualOutput(data);
}
function setResponseKind(actual) {
  const chip = $("responseKind");
  if (!chip) return;
  chip.textContent = actual ? "Réponse réelle" : "Exemple de réponse";
  chip.classList.toggle("actual", actual);
}
function showActualOutput(data) {
  actualOutputEl.textContent = JSON.stringify(data, null, 2);
  responsePreviewEl.hidden = true;
  actualOutputEl.hidden = false;
  setResponseKind(true);
}
function showResponseExample() {
  responsePreviewEl.hidden = false;
  actualOutputEl.hidden = true;
  setResponseKind(false);
}

async function request(path, options = {}) {
  try {
    const response = await fetch(path, options);
    if (response.status === 401) { showModal(); return null; }
    const data = await response.json();
    if (!response.ok || data.ok === false) { show(data, true); return null; }
    show(data);
    return data;
  } catch (error) {
    show({ ok: false, error: String(error) }, true);
    return null;
  }
}

// ---------- view switching ----------
function showView(name) {
  currentView = VIEW_TITLES[name] ? name : "aliases";
  document.querySelectorAll(".view").forEach((view) => {
    view.hidden = view.id !== `view-${currentView}`;
  });
  document.querySelectorAll(".nav-item[data-view]").forEach((item) => {
    item.classList.toggle("active", item.dataset.view === currentView);
  });
  viewTitleEl.textContent = VIEW_TITLES[currentView];
  if (aliasCountSub) aliasCountSub.hidden = currentView !== "aliases";
  window.location.hash = currentView;
  if (currentView === "aliases") { renderAliases(); refreshAliasTable(); }
  if (currentView === "session") { loadStatus(); loadAutoRefresh(); }
  if (currentView === "inbox" && !inboxLoadedOnce) { inboxLoadedOnce = true; initInbox(); }
}

window.addEventListener("hashchange", () => {
  const view = (window.location.hash || "").replace("#", "");
  if (VIEW_TITLES[view] && view !== currentView) showView(view);
});

// ---------- session info ----------
function formatSessionTime(value) {
  if (!value) return "Inconnu";
  const date = value instanceof Date ? value : new Date(Number(value) * 1000);
  return Number.isNaN(date.getTime()) ? "Inconnu" : date.toLocaleString();
}
function yesNo(value) { return value ? "Oui" : "Non"; }

function inferForwardTo(status) {
  if (status && status.hme && status.hme.selectedForwardTo) return status.hme.selectedForwardTo;
  const firstAlias = aliasRows.find((alias) => alias.forwardToEmail);
  return firstAlias ? firstAlias.forwardToEmail : "Inconnu";
}

function regionLabel(status) {
  const region = status && status.region
    ? status.region
    : (status && status.metadata && status.metadata.host && status.metadata.host.endsWith(".icloud.com.cn") ? "china" : null);
  if (region === "china") return "Chine continentale (icloud.com.cn)";
  if (region === "global") return "International (icloud.com)";
  return status && status.metadata && status.metadata.host ? "International (icloud.com)" : "Inconnu";
}

function renderSessionInfo(status = lastSessionStatus) {
  lastSessionStatus = status || lastSessionStatus || {};
  const s = lastSessionStatus;
  const metadata = s.metadata || {};
  const hme = s.hme || {};
  const hasMetadata = Boolean(s.metadataDetected || metadata.dsid);
  const hasSession = Boolean(s.persistedSession || s.sessionValid);
  const hasApiKey = Boolean(readApiKey());
  const requiredOk = hasMetadata && hasSession && hasApiKey;
  const aliasCount = aliasRows.length || hme.aliasCount || 0;
  if (sessionMailEl) {
    sessionMailEl.textContent = inferForwardTo(s);
    sessionRequiredEl.textContent = `metadata ${yesNo(hasMetadata)} / session ${yesNo(hasSession)} / API key ${yesNo(hasApiKey)}`;
    sessionDsidEl.textContent = metadata.dsid || "Inconnu";
    sessionHostEl.textContent = metadata.host || "Inconnu";
    if (sessionRegionEl) sessionRegionEl.textContent = regionLabel(s);
    sessionSavedAtEl.textContent = formatSessionTime(s.lastSavedAt || s.configUpdatedAt);
    sessionSyncedAtEl.textContent = lastAliasSyncAt ? `${formatSessionTime(lastAliasSyncAt)} / ${aliasCount} alias` : `Pas encore synchronisée / ${aliasCount} alias`;
  }
  let stateText;
  let stateKind;
  if (s.needsReauth) {
    stateText = `Réimportation de la Session requise${s.lastError ? " : " + s.lastError : ""}`;
    stateKind = "bad";
  } else if (s.sessionValid) {
    const checkedAt = s.lastValidAt || s.lastRefreshAt || lastSessionRefreshAt;
    stateText = checkedAt ? `Valide, dernière actualisation : ${formatSessionTime(checkedAt)}` : "Valide";
    stateKind = "ok";
  } else if (requiredOk) {
    stateText = `Enregistrée, validité non confirmée${s.lastRefreshAt ? ", dernière vérification : " + formatSessionTime(s.lastRefreshAt) : ""}`;
    stateKind = "warn";
  } else {
    stateText = "Peut-être expirée ou données insuffisantes ; cliquez sur « Actualiser la Session »";
    stateKind = "warn";
  }
  if (sessionStateEl) sessionStateEl.textContent = stateText;
  const sessionMiniText = `Session ${stateKind === "ok" ? "valide" : stateKind === "bad" ? "à réimporter" : "non confirmée"}`;
  sessionMiniEl.textContent = sessionMiniText;
  sessionMiniStatusEl.setAttribute("aria-label", sessionMiniText);
  sessionMiniStatusEl.title = sessionMiniText;
  sessionDotEl.className = `dot ${stateKind}`;
  sessionIndicatorEl.className = `session-indicator ${stateKind}`;
}

// ---------- auto refresh ----------
function secondsUntilNextRefresh(config = lastAutoRefresh) {
  if (!config || !config.enabled) return null;
  const interval = Number(config.intervalSeconds || 600);
  if (config.nextRunAt) return Math.max(0, Math.ceil(Number(config.nextRunAt) - Date.now() / 1000));
  if (config.remainingSeconds !== null && config.remainingSeconds !== undefined) {
    const baseNow = Number(config.serverNow || Date.now() / 1000);
    return Math.max(0, Math.ceil(baseNow + Number(config.remainingSeconds || 0) - Date.now() / 1000));
  }
  const lastRun = Number(config.lastRunAt || config.lastSuccessAt || 0);
  return lastRun ? Math.max(0, Math.ceil(lastRun + interval - Date.now() / 1000)) : interval;
}
function formatCountdown(seconds) {
  if (seconds === null || seconds === undefined) return "désactivée";
  const s = Math.max(0, Number(seconds) || 0);
  if (s < 60) return `dans ${s} s`;
  if (s < 3600) return `dans ${Math.round(s / 60)} min`;
  return `dans ${Math.round(s / 3600)} h`;
}
function updateAutoRefreshButton() {
  if (!lastAutoRefresh || !lastAutoRefresh.enabled) {
    setAutoRefreshMini("Actualisation auto : désactivée", lastAutoRefresh && (lastAutoRefresh.disabledReason || lastAutoRefresh.lastError) ? "bad" : "warn");
    return;
  }
  const seconds = secondsUntilNextRefresh(lastAutoRefresh);
  setAutoRefreshMini(seconds <= 0 ? "Actualisation auto : en cours" : `Actualisation auto : ${formatCountdown(seconds)}`, seconds <= 0 ? "warn" : "ok");
  if (seconds <= 0 && !lastAutoRefresh._reloading) {
    lastAutoRefresh._reloading = true;
    window.setTimeout(async () => { await loadAutoRefresh(); if (lastAutoRefresh) lastAutoRefresh._reloading = false; }, 30000);
  }
}
function setAutoRefreshMini(text, stateKind) {
  autoRefreshMiniEl.textContent = text;
  autoRefreshMiniEl.setAttribute("aria-label", text);
  autoRefreshMiniEl.title = text;
  autoRefreshMiniEl.classList.remove("ok", "warn", "bad");
  autoRefreshMiniEl.classList.add(stateKind);
}
function startAutoRefreshCountdown() {
  if (autoRefreshCountdownTimer !== null) window.clearInterval(autoRefreshCountdownTimer);
  autoRefreshCountdownTimer = window.setInterval(updateAutoRefreshButton, 1000);
  updateAutoRefreshButton();
}
function renderAutoRefresh(config = lastAutoRefresh) {
  lastAutoRefresh = config || lastAutoRefresh || {};
  const c = lastAutoRefresh;
  if (autoRefreshEnabledEl) {
    autoRefreshEnabledEl.checked = Boolean(c.enabled);
    autoRefreshIntervalEl.value = c.intervalSeconds || 600;
    const parts = [c.enabled ? `Activée, prochaine exécution ${formatCountdown(secondsUntilNextRefresh(c))}` : "Désactivée"];
    if (c.workerRunning !== undefined) parts.push(`worker ${c.workerRunning ? "en cours d'exécution" : "à l'arrêt"}`);
    if (c.lastSuccessAt) parts.push(`dernier succès : ${formatSessionTime(c.lastSuccessAt)}`);
    if (c.disabledReason) parts.push(`raison de la désactivation : ${c.disabledReason}`);
    else if (c.lastError) parts.push(`erreur : ${c.lastError}`);
    autoRefreshStatusEl.textContent = parts.join(" · ");
  }
  startAutoRefreshCountdown();
}
async function loadAutoRefresh() {
  try {
    const response = await fetch("/v1/auto-refresh", { headers: apiHeaders() });
    const data = await response.json();
    if (response.ok && data.ok && data.data) renderAutoRefresh(data.data);
    return data;
  } catch (error) {
    if (autoRefreshStatusEl) autoRefreshStatusEl.textContent = `Échec du chargement : ${String(error)}`;
    return null;
  }
}
async function saveAutoRefreshSettings() {
  const payload = { enabled: autoRefreshEnabledEl.checked, intervalSeconds: Number(autoRefreshIntervalEl.value || 600) };
  const data = await request("/v1/auto-refresh", { method: "POST", headers: apiHeaders(), body: JSON.stringify(payload) });
  if (data && data.data) { renderAutoRefresh(data.data); toast("Paramètres d'actualisation automatique enregistrés", "ok"); }
  return data;
}
async function runAutoRefreshNow() {
  const data = await request("/v1/auto-refresh/run", { method: "POST", headers: apiHeaders(), body: "{}" });
  if (data && data.data && data.data.autoRefresh) {
    renderAutoRefresh(data.data.autoRefresh);
    if (data.data.session) { renderSessionInfo(data.data.session); }
    if (data.data.session && data.data.session.sessionValid) { await refreshAliasTable(); toast("Actualisation manuelle réussie, liste synchronisée", "ok"); }
  }
  return data;
}

// ---------- API Builder ----------
function setSelectedOperation(operationName) {
  currentOperation = operations[operationName] ? operationName : "list";
  endpointList.querySelectorAll("[data-endpoint]").forEach((button) => {
    const isActive = button.dataset.endpoint === currentOperation;
    button.classList.toggle("active", isActive);
    button.setAttribute("aria-pressed", isActive ? "true" : "false");
  });
  syncRequestPreview();
  showResponseExample();
  renderPathParamPicker();
}

// ---------- Builder path-param picker ----------
// {anonymousId}/{guid} come from data the workbench already has cached;
// nobody should have to excavate IDs from the JSON tab.
const pathParamRow = $("pathParamRow");
const pathParamSelect = $("pathParamSelect");
const pathParamText = $("pathParamText");

function templateParam(operationName = currentOperation) {
  const path = (operations[operationName] || {}).path || "";
  if (path.includes("{anonymousId}")) return "anonymousId";
  if (path.includes("{guid}")) return "guid";
  return null;
}

async function renderPathParamPicker() {
  if (!pathParamRow) return;
  const param = templateParam();
  if (!param) { pathParamRow.hidden = true; return; }
  pathParamRow.hidden = false;
  if (param === "anonymousId" && !aliasRows.length && !aliasesLoadedOnce) await refreshAliasTable();
  const options = ['<option value="">Choisir pour renseigner le path automatiquement…</option>'];
  if (param === "anonymousId") {
    aliasRows.forEach((alias) => {
      if (!alias.anonymousId) return;
      const label = `${alias.label || alias.hme || alias.anonymousId} — ${alias.hme || alias.anonymousId}`;
      options.push(`<option value="${escapeHtml(alias.anonymousId)}">${escapeHtml(label)}</option>`);
    });
    if (options.length === 1) options.push('<option value="" disabled>(Aucun alias disponible ; commencez par actualiser la « Liste des alias »)</option>');
  } else {
    mailAllMessages.forEach((message) => {
      if (!message.guid) return;
      const label = `${message.subject || "(sans objet)"} — ${message.guid}`;
      options.push(`<option value="${escapeHtml(message.guid)}">${escapeHtml(label)}</option>`);
    });
    if (options.length === 1) options.push('<option value="" disabled>(Commencez par charger les e-mails dans la « Boîte de réception »)</option>');
  }
  pathParamSelect.innerHTML = options.join("");
  if (pathParamText) pathParamText.textContent = param === "anonymousId" ? "Sélectionner un alias (anonymousId inséré automatiquement)" : "Sélectionner un e-mail (guid inséré automatiquement)";
}
function requestTemplate(operationName = currentOperation) {
  const operation = operations[operationName] || operations.list;
  return {
    method: operation.method,
    path: operation.path,
    headers: { "X-API-Key": readApiKey() || API_KEY_PLACEHOLDER, ...(operation.body ? { "Content-Type": "application/json" } : {}) },
    body: operation.body
  };
}
function syncRequestPreview() {
  const requestData = requestTemplate();
  methodBadge.textContent = requestData.method;
  requestPreviewEl.value = JSON.stringify(requestData, null, 2);
  responsePreviewEl.textContent = JSON.stringify(responseExamples[currentOperation] || responseExamples.list, null, 2);
  syncCurlFromRequestEditor();
}
function showCurl(method, path, body, headers = {}) {
  const key = headers["X-API-Key"] || headers["x-api-key"] || readApiKey() || API_KEY_PLACEHOLDER;
  const bodyPart = body ? ` \\\n  -H "Content-Type: application/json" \\\n  --data '${JSON.stringify(body)}'` : "";
  curlOutputEl.textContent = `curl -X ${method} "http://127.0.0.1:8000${path}" \\\n  -H "X-API-Key: ${key}"${bodyPart}`;
}
function readRequestJson(validate = false) {
  try {
    const data = JSON.parse(requestPreviewEl.value || "{}");
    if (validate && (!data.method || !data.path)) throw new Error("method et path sont requis");
    if (validate && (String(data.path).includes("{anonymousId}") || String(data.path).includes("{guid}"))) {
      show({ ok: false, data: null, error: { code: "MISSING_PATH_PARAM", message: "Veuillez d'abord remplacer {anonymousId} / {guid} dans le path par un ID réel." }, meta: META }, true);
      throw new Error("MISSING_PATH_PARAM");
    }
    return data;
  } catch (error) {
    if (validate && String(error.message || error) === "MISSING_PATH_PARAM") throw error;
    if (validate) {
      show({ ok: false, data: null, error: { code: "INVALID_REQUEST_JSON", message: `Format de l'API Request JSON invalide : ${String(error.message || error)}` }, meta: META }, true);
      throw error;
    }
    return null;
  }
}
function syncCurlFromRequestEditor() {
  const requestData = readRequestJson(false);
  if (!requestData) { curlOutputEl.textContent = "Format de l'API Request JSON invalide ; le curl se synchronisera automatiquement après correction."; return; }
  methodBadge.textContent = requestData.method || "GET";
  showCurl(requestData.method || "GET", requestData.path || "/v1/aliases", requestData.body, requestData.headers || {});
}
async function runSelectedOperation(operationName = null) {
  if (operationName) setSelectedOperation(operationName);
  else syncCurlFromRequestEditor();
  const requestData = readRequestJson(true);
  const activeOperation = operationName || currentOperation;
  const path = String(requestData.path || "");
  if (path.includes("/delete") && !window.confirm(`Confirmer la suppression de l'alias désigné par ${path} ? Cette action est irréversible.`)) return null;
  const headers = { ...(requestData.headers || {}) };
  if (!headers["X-API-Key"] && !headers["x-api-key"]) headers["X-API-Key"] = readApiKey();
  if (requestData.body != null && !headers["Content-Type"] && !headers["content-type"]) headers["Content-Type"] = "application/json";
  const data = await request(requestData.path, {
    method: requestData.method,
    headers,
    body: requestData.body != null ? JSON.stringify(requestData.body) : undefined
  });
  if (data && data.data && activeOperation === "list") { setAliasRows(data.data); }
  if (data && data.data && activeOperation === "refresh") {
    lastSessionRefreshAt = data.data.lastRefreshAt || new Date();
    renderSessionInfo(data.data);
    if (data.data.needsReauth) { toast("La Session doit être réimportée", "bad"); return data; }
    if (data.data.sessionValid) { await refreshAliasTable(); toast("Session actualisée, liste synchronisée", "ok"); }
  }
  if (data && data.data && ["create", "disable", "enable", "delete"].includes(activeOperation)) await refreshAliasTable();
  return data;
}

// ---------- aliases ----------
function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char]));
}
function filterAliases(aliases) {
  const keyword = (aliasFilterInput.value || "").trim().toLowerCase();
  if (!keyword) return aliases;
  return aliases.filter((alias) => [alias.hme, alias.anonymousId, alias.label, alias.note, alias.forwardToEmail, alias.isActive ? "active" : "inactive"]
    .some((value) => String(value || "").toLowerCase().includes(keyword)));
}
function setAliasRows(rows) {
  aliasRows = Array.isArray(rows) ? rows : [];
  aliasesLoadedOnce = true;
  lastAliasSyncAt = new Date();
  renderAliases();
  renderSessionInfo();
  if (inboxLoadedOnce) renderMailAliasOptions();
  if (pathParamRow && !pathParamRow.hidden) renderPathParamPicker();
}
function renderAliases() {
  aliasSourceEl.textContent = JSON.stringify(aliasRows || [], null, 2);
  if (aliasCountSub) aliasCountSub.textContent = `${aliasRows.length} alias`;
  const filtered = filterAliases(aliasRows);
  if (!filtered.length) {
    let hint;
    if (!aliasesLoadedOnce) hint = "Chargement de la liste des alias…";
    else if (aliasRows.length) hint = "Aucun alias ne correspond à la recherche.";
    else hint = 'Aucun alias disponible pour le moment. Rendez-vous dans « Session &amp; actualisation automatique » pour importer ou actualiser la Session, puis cliquez sur « Actualiser ».';
    tableEl.innerHTML = `<div class="empty-state">${hint}</div>`;
    return;
  }
  const rows = filtered.map((alias, index) => {
    const active = alias.isActive;
    const toggleAction = active ? "disable" : "enable";
    const toggleLabel = active ? "Désactiver" : "Activer";
    const created = alias.createTimestamp ? new Date(Number(alias.createTimestamp)).toLocaleString() : "";
    return `<tr>
      <td class="mono hme-cell">
        <button type="button" class="copy-btn" data-action="copy-alias" data-index="${index}" title="Copier l'adresse de l'alias" aria-label="Copier l'adresse de l'alias">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
        </button><span>${escapeHtml(alias.hme || "")}</span>
      </td>
      <td>${escapeHtml(alias.label || "")}</td>
      <td>${escapeHtml(alias.note || "")}</td>
      <td class="mono">${escapeHtml(alias.forwardToEmail || "")}</td>
      <td class="mono created-cell">${escapeHtml(created)}</td>
      <td><span class="badge ${active ? "on" : "off"}">${active ? "active" : "inactive"}</span></td>
      <td class="row-actions">
        <button type="button" data-action="inbox-alias" data-index="${index}" title="Voir les e-mails reçus par cet alias">Réception</button>
        <button type="button" data-action="toggle-alias" data-index="${index}" data-alias-action="${toggleAction}">${toggleLabel}</button>
        <button type="button" class="danger" data-action="delete-alias" data-index="${index}">Supprimer</button>
      </td></tr>`;
  }).join("");
  tableEl.innerHTML = `<table>
      <thead><tr><th>hme</th><th>label</th><th>note</th><th>forwardTo</th><th>Créé le</th><th>status</th><th>Actions</th></tr></thead>
      <tbody>${rows}</tbody></table>`;
}
let aliasFetchInFlight = null;
async function refreshAliasTable() {
  // Concurrent callers (boot view + background inbox warm-up) share one fetch.
  if (aliasFetchInFlight) return aliasFetchInFlight;
  aliasFetchInFlight = fetchAliasesOnce();
  try { return await aliasFetchInFlight; } finally { aliasFetchInFlight = null; }
}
async function fetchAliasesOnce() {
  try {
    const response = await fetch("/v1/aliases", { headers: apiHeaders() });
    if (response.status === 401) { showModal(); return null; }
    const data = await response.json();
    if (response.ok && data.ok !== false && data.data) setAliasRows(data.data);
    return data;
  } catch (error) {
    setStatus("Échec de l'actualisation de la liste");
    return null;
  } finally {
    if (!aliasesLoadedOnce) { aliasesLoadedOnce = true; renderAliases(); }
  }
}
async function runAliasAction(alias, action) {
  showActualOutput({ running: true, action, anonymousId: alias.anonymousId });
  const data = await request(`/v1/aliases/${encodeURIComponent(alias.anonymousId || "")}/${action}`, {
    method: "POST",
    headers: apiHeaders()
  });
  await refreshAliasTable();
  return data;
}
async function submitCreateAlias(event) {
  event.preventDefault();
  const label = ($("createLabel").value || "").trim();
  if (!label) { toast("Le champ label est obligatoire", "bad"); return; }
  const note = $("createNote").value || "";
  const submitBtn = $("createSubmitBtn");
  submitBtn.disabled = true;
  submitBtn.textContent = "Création…";
  try {
    const data = await request("/v1/aliases", { method: "POST", headers: apiHeaders(), body: JSON.stringify({ label, note }) });
    if (data && data.data) {
      $("createLabel").value = "";
      $("createNote").value = "";
      createAliasForm.hidden = true;
      toast(`Alias ${data.data.hme || label} créé et copié dans le presse-papiers`, "ok");
      if (data.data.hme) copyText(data.data.hme, "Nouvel alias copié");
      await refreshAliasTable();
    }
  } finally {
    submitBtn.disabled = false;
    submitBtn.textContent = "Créer";
  }
}

async function exportAliasesCsv() {
  try {
    const response = await fetch("/v1/aliases/export.csv", { headers: apiHeaders() });
    if (response.status === 401) { showModal(); return; }
    const data = await response.json();
    if (!response.ok || data.ok === false || typeof data.data !== "string") {
      show(data, true);
      return;
    }
    const blob = new Blob(["\ufeff" + data.data], { type: "text/csv;charset=utf-8" });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = `hme-aliases-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(link.href);
    toast("CSV exporté", "ok");
  } catch (error) {
    toast(`Échec de l'export : ${String(error)}`, "bad");
  }
}

// ---------- inbox ----------
function formatMailTime(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  return sameDay
    ? date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "numeric", day: "numeric" }) + " " + date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function extractVerificationCode(message) {
  const haystacks = [message.subject || "", message.snippet || "", message.textBody || "", (message.htmlBody || "").replace(/<[^>]+>/g, " ")];
  const labelled = /(?:code|verification|one[- ]?time|otp|pin|驗證碼|验证码|校驗碼|校验码|動態密碼|动态密码)\D{0,20}?(\d{4,8})/i;
  for (const text of haystacks) {
    const match = text.match(labelled);
    if (match) return match[1];
  }
  for (const text of haystacks) {
    const match = text.match(/(?:^|\s)(\d{6})(?:\s|$|[.,!])/);
    if (match) return match[1];
  }
  return null;
}

function renderMailFolders() {
  if (!mailFolderSelect) return;
  if (!mailFolders.length) {
    mailFolderSelect.innerHTML = '<option value="">Aucun dossier trouvé</option>';
    return;
  }
  mailFolderSelect.innerHTML = mailFolders.map((folder) => {
    const unread = folder.unreadCount ? ` (${folder.unreadCount} non lus)` : "";
    return `<option value="${escapeHtml(folder.guid)}">${escapeHtml(folder.name)}${unread}</option>`;
  }).join("");
  const inbox = mailFolders.find((folder) => String(folder.role || "").toUpperCase() === "INBOX")
    || mailFolders.find((folder) => /inbox|收件/i.test(folder.name || ""))
    || mailFolders[0];
  mailFolderSelect.value = inbox.guid;
}

function renderMailAliasOptions() {
  if (!mailAliasSelect) return;
  const options = ['<option value="">Tous les e-mails</option>'];
  aliasRows.forEach((alias) => {
    if (!alias.hme) return;
    const label = alias.label ? `${alias.label} — ${alias.hme}` : alias.hme;
    options.push(`<option value="${escapeHtml(alias.hme)}">${escapeHtml(label)}</option>`);
  });
  mailAliasSelect.innerHTML = options.join("");
  mailAliasSelect.value = mailAliasFilter;
  if (mailAliasSelect.value !== mailAliasFilter) {
    // filter address is not in the alias list (e.g. deleted); keep it selectable
    mailAliasSelect.insertAdjacentHTML("beforeend", `<option value="${escapeHtml(mailAliasFilter)}">${escapeHtml(mailAliasFilter)}</option>`);
    mailAliasSelect.value = mailAliasFilter;
  }
}

function mailLoadMoreHtml() {
  if (!mailTotal || mailAllMessages.length >= mailTotal) return "";
  return `<button type="button" class="load-more" data-action="load-more-mail">Charger les e-mails plus anciens (${mailAllMessages.length}/${mailTotal} en cache)</button>`;
}

function renderMailList() {
  if (!mailListEl) return;
  if (!mailMessages.length) {
    const empty = mailAliasFilter
      ? `<div class="empty-state">Aucun e-mail pour cet alias parmi les ${mailAllMessages.length} messages en cache.<br><small class="mono">${escapeHtml(mailAliasFilter)}</small></div>`
      : '<div class="empty-state">Ce dossier ne contient aucun e-mail.</div>';
    mailListEl.innerHTML = empty + mailLoadMoreHtml();
    return;
  }
  mailListEl.innerHTML = mailMessages.map((message, index) => `
    <button type="button" class="mail-item${message.guid === currentMailGuid ? " active" : ""}${message.isRead === false ? " unread" : ""}" data-mail-index="${index}">
      <span class="mail-item-top"><span class="mail-from">${escapeHtml(message.from || "(expéditeur inconnu)")}</span><span class="mail-date">${escapeHtml(formatMailTime(message.date))}</span></span>
      <span class="mail-subject">${escapeHtml(message.subject || "(sans objet)")}</span>
      ${message.snippet ? `<span class="mail-snippet">${escapeHtml(message.snippet)}</span>` : ""}
    </button>`).join("") + mailLoadMoreHtml();
}

function applyMailFilter() {
  const key = (mailAliasFilter || "").trim().toLowerCase();
  mailMessages = key
    ? mailAllMessages.filter((message) => String(message.to || "").toLowerCase().includes(key))
    : mailAllMessages.slice();
  renderMailList();
  const at = mailCacheAt ? mailCacheAt.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) : "";
  setStatus(key
    ? `Affichage : ${mailMessages.length} sur ${mailAllMessages.length} e-mails en cache (${at})`
    : `${mailAllMessages.length} e-mails en cache (${at})`);
}

function renderMailReader(message) {
  if (!mailReaderEl) return;
  if (!message) {
    mailReaderEl.innerHTML = '<div class="empty-state">Sélectionnez un e-mail à gauche pour le lire. Si un code de vérification est détecté, vous pouvez le copier en un clic.</div>';
    return;
  }
  const code = extractVerificationCode(message);
  const attachments = Array.isArray(message.attachments) && message.attachments.length
    ? `<div class="mail-attachments">Pièces jointes : ${message.attachments.map((a) => escapeHtml(a.filename || "(sans nom)")).join(", ")}</div>`
    : "";
  let bodyHtml;
  if (message.htmlBody) {
    bodyHtml = `<iframe class="mail-html" sandbox="" referrerpolicy="no-referrer" title="Contenu de l'e-mail"></iframe>`;
  } else if (message.textBody) {
    bodyHtml = `<pre class="mail-text">${escapeHtml(message.textBody)}</pre>`;
  } else {
    bodyHtml = '<div class="empty-state">(Aucun contenu à afficher pour cet e-mail)</div>';
  }
  mailReaderEl.innerHTML = `
    <div class="mail-head">
      <div class="mail-head-subject">${escapeHtml(message.subject || "(sans objet)")}</div>
      <dl class="mail-meta">
        <dt>Expéditeur</dt><dd>${escapeHtml(message.from || "Inconnu")}</dd>
        <dt>Destinataire</dt><dd class="mono">${escapeHtml(message.to || "Inconnu")}</dd>
        <dt>Date</dt><dd>${escapeHtml(message.date ? new Date(message.date).toLocaleString() : "Inconnu")}</dd>
      </dl>
      ${code ? `<button type="button" class="code-chip" data-code="${escapeHtml(code)}" title="Cliquer pour copier le code de vérification">Code de vérification <strong>${escapeHtml(code)}</strong> (cliquer pour copier)</button>` : ""}
      ${attachments}
    </div>
    ${bodyHtml}`;
  const frame = mailReaderEl.querySelector("iframe.mail-html");
  if (frame && message.htmlBody) frame.srcdoc = message.htmlBody;
  const chip = mailReaderEl.querySelector(".code-chip");
  if (chip) chip.addEventListener("click", () => copyText(chip.dataset.code, "Code de vérification copié"));
}

async function loadMailFolders() {
  try {
    const response = await fetch("/v1/mail/folders", { headers: apiHeaders() });
    if (response.status === 401) { showModal(); return false; }
    const data = await response.json();
    if (!response.ok || data.ok === false || !Array.isArray(data.data)) {
      renderMailError(data);
      return false;
    }
    mailFolders = data.data;
    renderMailFolders();
    return true;
  } catch (error) {
    renderMailError({ error: { message: String(error) } });
    return false;
  }
}

async function loadMailMessages(force = false) {
  const folder = mailFolderSelect ? mailFolderSelect.value : "";
  if (!folder) return;
  // Same folder already cached: filter locally, no network round-trip.
  if (!force && folder === mailCacheFolder && mailAllMessages.length) {
    applyMailFilter();
    return;
  }
  const sameFolder = folder === mailCacheFolder;
  mailListEl.innerHTML = '<div class="empty-state">Chargement des e-mails…</div>';
  try {
    const response = await fetch(`/v1/mail/messages?folder=${encodeURIComponent(folder)}&limit=100`, { headers: apiHeaders() });
    if (response.status === 401) { showModal(); return; }
    const data = await response.json();
    if (!response.ok || data.ok === false || !data.data) {
      renderMailError(data);
      return;
    }
    mailAllMessages = Array.isArray(data.data.messages) ? data.data.messages : [];
    mailCacheFolder = folder;
    mailCacheAt = new Date();
    const total = Number(data.data.total);
    mailTotal = Number.isFinite(total) ? total : null;
    // Message details are immutable; keep the cache. Keep the open message
    // too when it still exists in the refreshed folder.
    if (!sameFolder || !mailAllMessages.some((message) => message.guid === currentMailGuid)) {
      currentMailGuid = null;
      renderMailReader(null);
    }
    applyMailFilter();
  } catch (error) {
    renderMailError({ error: { message: String(error) } });
  }
}

async function loadMoreMailMessages(button) {
  if (!mailCacheFolder) return;
  if (button) { button.disabled = true; button.textContent = "Chargement…"; }
  try {
    const offset = mailAllMessages.length;
    const response = await fetch(`/v1/mail/messages?folder=${encodeURIComponent(mailCacheFolder)}&limit=100&offset=${offset}`, { headers: apiHeaders() });
    if (response.status === 401) { showModal(); return; }
    const data = await response.json();
    if (!response.ok || data.ok === false || !data.data) { renderMailError(data); return; }
    const known = new Set(mailAllMessages.map((message) => message.guid));
    const fresh = (Array.isArray(data.data.messages) ? data.data.messages : []).filter((message) => !known.has(message.guid));
    mailAllMessages = mailAllMessages.concat(fresh);
    const total = Number(data.data.total);
    if (Number.isFinite(total)) mailTotal = total;
    if (!fresh.length) mailTotal = mailAllMessages.length; // server has no more for us
    applyMailFilter();
  } catch (error) {
    toast(`Échec du chargement des e-mails suivants : ${String(error)}`, "bad");
    renderMailList();
  }
}

async function openMailMessage(index) {
  const summary = mailMessages[index];
  if (!summary || !summary.guid) return;
  currentMailGuid = summary.guid;
  renderMailList();
  const cached = mailDetailCache.get(summary.guid);
  if (cached) { renderMailReader({ ...summary, ...cached }); return; }
  mailReaderEl.innerHTML = '<div class="empty-state">Chargement du message…</div>';
  try {
    const response = await fetch(`/v1/mail/messages/${encodeURIComponent(summary.guid)}`, { headers: apiHeaders() });
    if (response.status === 401) { showModal(); return; }
    const data = await response.json();
    if (!response.ok || data.ok === false || !data.data) {
      renderMailReader({ ...summary, textBody: "", htmlBody: "" });
      toast(data && data.error && data.error.message ? data.error.message : "Échec de la lecture de l'e-mail, seul l'aperçu est affiché", "warn");
      return;
    }
    mailDetailCache.set(summary.guid, data.data);
    renderMailReader({ ...summary, ...data.data });
  } catch (error) {
    toast(`Échec de la lecture de l'e-mail : ${String(error)}`, "bad");
  }
}

function renderMailError(data) {
  const message = data && data.error && (data.error.message || data.error.code) ? (data.error.message || data.error.code) : "Échec du chargement";
  const hint = /SESSION_MISSING|尚未匯入/.test(String(message))
    ? "Importez d'abord une Session dans « Session & actualisation automatique »."
    : "Si l'erreur persiste, ouvrez « Mail » sur le site iCloud, puis réimportez la Session (le cookie d'autorisation de la messagerie est nécessaire).";
  mailListEl.innerHTML = `<div class="empty-state">${escapeHtml(String(message))}<br><small>${escapeHtml(hint)}</small></div>`;
}

async function initInbox() {
  if (!mailFolderSelect) return;
  if (!aliasRows.length) await refreshAliasTable();
  renderMailAliasOptions();
  const loaded = await loadMailFolders();
  if (loaded) await loadMailMessages();
}

async function openInboxForAlias(hme) {
  mailAliasFilter = String(hme || "");
  if (inboxLoadedOnce) {
    renderMailAliasOptions();
    showView("inbox");
    await loadMailMessages(); // cached folder → instant local filter
  } else {
    showView("inbox"); // initInbox picks up mailAliasFilter
  }
}

function resetMailCache() {
  mailAllMessages = [];
  mailMessages = [];
  mailCacheFolder = null;
  mailCacheAt = null;
  mailTotal = null;
  mailDetailCache.clear();
  currentMailGuid = null;
}

// ---------- inbox polling ----------
// Runs globally after unlock: quietly poll the inbox folder and merge new
// messages on top of the cache, whichever view is active (browsers throttle
// the timer while the tab is hidden; the visibilitychange hook catches up).
// Reading state (open message, detail cache) is always preserved.
function startMailPolling() {
  if (mailPollTimer !== null) return;
  mailPollTimer = window.setInterval(pollMailOnce, MAIL_POLL_MS);
}

function stopMailPolling() {
  if (mailPollTimer !== null) {
    window.clearInterval(mailPollTimer);
    mailPollTimer = null;
  }
}

async function pollMailOnce() {
  if (!mailCacheFolder) return;
  try {
    const response = await fetch(`/v1/mail/messages?folder=${encodeURIComponent(mailCacheFolder)}&limit=100`, { headers: apiHeaders() });
    if (response.status === 401) { stopMailPolling(); showModal(); return; }
    const data = await response.json();
    if (!response.ok || data.ok === false || !data.data) return; // transient; next tick retries
    const known = new Set(mailAllMessages.map((message) => message.guid));
    const fresh = (Array.isArray(data.data.messages) ? data.data.messages : []).filter((message) => !known.has(message.guid));
    const total = Number(data.data.total);
    if (Number.isFinite(total)) mailTotal = total;
    mailCacheAt = new Date();
    if (fresh.length) {
      mailAllMessages = fresh.concat(mailAllMessages);
      applyMailFilter();
      toast(`Nouveaux e-mails reçus : ${fresh.length}`, "ok");
    }
  } catch (error) { /* offline or missing key; next tick retries */ }
}

document.addEventListener("visibilitychange", () => {
  if (!document.hidden) pollMailOnce();
});

// ---------- session actions ----------
async function loadStatus() {
  try {
    const response = await fetch("/v1/session/status", { headers: apiHeaders() });
    if (response.status === 401) { showModal(); return; }
    const data = await response.json();
    if (data && data.data) renderSessionInfo(data.data);
  } catch (error) { /* keep prior status */ }
}

async function refreshSessionAfterImport() {
  // Deliberately NOT runSelectedOperation("refresh"): importing must not
  // hijack the API Builder's selected endpoint or its output pane.
  const data = await request("/v1/session/refresh", { method: "POST", headers: apiHeaders() });
  if (data && data.data) {
    lastSessionRefreshAt = data.data.lastRefreshAt || new Date();
    renderSessionInfo(data.data);
    if (data.data.needsReauth) { toast("La Session doit être réimportée", "bad"); return; }
    if (data.data.sessionValid) toast("Session actualisée, liste synchronisée", "ok");
  }
}

async function submitImportSession() {
  const curlText = ($("importCurl").value || "").trim();
  const resultEl = $("importResult");
  resultEl.hidden = false;
  if (!curlText) { resultEl.textContent = "Collez d'abord le Copy as cURL (bash) ou le HAR JSON de la requête list?clientBuildNumber."; return; }
  resultEl.textContent = "Importation en cours…";
  let data = null;
  try {
    const response = await fetch("/v1/session/import", {
      method: "POST",
      headers: apiHeaders(),
      body: JSON.stringify({ curl_text: curlText })
    });
    if (response.status === 401) {
      showModal();
      resultEl.textContent = "API Key invalide ou déconnexion effectuée ; déverrouillez à nouveau avant d'importer.";
      return;
    }
    data = await response.json();
    if (!response.ok || data.ok === false) {
      // Keep the full server diagnosis where the user can read it calmly;
      // a 3-second toast is not enough for a failed high-stakes ritual.
      show(data, true);
      resultEl.textContent = "Échec de l'importation :\n" + JSON.stringify(data.error || data, null, 2);
      return;
    }
    show(data);
  } catch (error) {
    resultEl.textContent = `Échec de la requête d'importation (problème réseau ou serveur) : ${String(error)}`;
    toast("Échec de la requête d'importation ; vérifiez que le serveur est toujours en cours d'exécution", "bad");
    return;
  }
  resultEl.textContent = JSON.stringify(data.data, null, 2);
  $("importCurl").value = "";
  const importedRegion = data.data && data.data.region === "china" ? "Chine continentale (icloud.com.cn)" : "International (icloud.com)";
  toast(`Session importée (${importedRegion}), actualisation et synchronisation en cours…`, "ok");
  resetMailCache();
  await refreshSessionAfterImport();
  await loadStatus();
  await refreshAliasTable();
  // Re-warm the mail cache with the fresh session right away (background).
  inboxLoadedOnce = true;
  initInbox();
}

// ---------- API Key modal ----------
const apiKeyModal = $("apiKeyModal");
const modalApiKeyInput = $("modalApiKeyInput");
const modalError = $("modalError");
function showModal() {
  apiKeyModal.classList.remove("hidden");
  modalError.style.display = "none";
  modalApiKeyInput.value = "";
  modalApiKeyInput.focus();
}
function hideModal() { apiKeyModal.classList.add("hidden"); }
async function verifyApiKey(key) {
  // "network" must not be conflated with 401: a stopped server is not an
  // invalid key, and telling the user their key is wrong invites overwriting
  // a perfectly good one.
  try {
    const res = await fetch("/v1/session/status", { headers: { "X-API-Key": key } });
    return res.status === 401 ? "unauthorized" : "ok";
  } catch { return "network"; }
}
function showModalError(message) {
  modalError.style.display = "block";
  modalError.textContent = message;
}
async function handleModalSubmit() {
  const key = modalApiKeyInput.value.trim();
  if (!key) { showModalError("Veuillez saisir l'API Key"); return; }
  const result = await verifyApiKey(key);
  if (result === "ok") { setStoredApiKey(key); hideModal(); init(); }
  else if (result === "network") showModalError("Impossible de joindre le serveur ; vérifiez que le service est en cours d'exécution, puis réessayez.");
  else showModalError("API Key invalide");
}

// ---------- wiring ----------
document.querySelectorAll("[data-view]").forEach((el) => el.addEventListener("click", () => showView(el.dataset.view)));
$("logoutBtn").addEventListener("click", () => { localStorage.removeItem(STORAGE_KEY); showModal(); });

aliasFilterInput.addEventListener("input", renderAliases);
$("refreshListBtn").addEventListener("click", refreshAliasTable);
$("exportCsvBtn").addEventListener("click", exportAliasesCsv);
$("refreshMailBtn").addEventListener("click", async () => { await loadMailFolders(); await loadMailMessages(true); });
mailFolderSelect.addEventListener("change", () => loadMailMessages());
mailAliasSelect.addEventListener("change", () => {
  mailAliasFilter = mailAliasSelect.value || "";
  if (mailCacheFolder && mailAllMessages.length) applyMailFilter(); // instant, no refetch
  else loadMailMessages();
});
mailListEl.addEventListener("click", (event) => {
  const moreButton = event.target.closest('[data-action="load-more-mail"]');
  if (moreButton) { loadMoreMailMessages(moreButton); return; }
  const item = event.target.closest("[data-mail-index]");
  if (item) openMailMessage(Number(item.dataset.mailIndex));
});
$("createAliasBtn").addEventListener("click", () => {
  createAliasForm.hidden = !createAliasForm.hidden;
  if (!createAliasForm.hidden) $("createLabel").focus();
});
$("createCancelBtn").addEventListener("click", () => { createAliasForm.hidden = true; });
createAliasForm.addEventListener("submit", submitCreateAlias);
aliasTabs.addEventListener("click", (event) => {
  const button = event.target.closest("[data-alias-tab]");
  if (!button) return;
  const source = button.dataset.aliasTab === "source";
  aliasTabs.querySelectorAll("[data-alias-tab]").forEach((b) => {
    const on = b === button;
    b.classList.toggle("active", on);
    b.setAttribute("aria-selected", on ? "true" : "false");
  });
  tableEl.hidden = source;
  aliasSourceEl.hidden = !source;
});
tableEl.addEventListener("click", async (event) => {
  const copyButton = event.target.closest('[data-action="copy-alias"]');
  const inboxButton = event.target.closest('[data-action="inbox-alias"]');
  const toggleButton = event.target.closest('[data-action="toggle-alias"]');
  const deleteButton = event.target.closest('[data-action="delete-alias"]');
  const button = copyButton || inboxButton || toggleButton || deleteButton;
  if (!button) return;
  const alias = filterAliases(aliasRows)[Number(button.dataset.index)];
  if (!alias) return;
  if (copyButton) { await copyText(alias.hme || "", "Alias copié"); return; }
  if (inboxButton) { await openInboxForAlias(alias.hme || ""); return; }
  if (!alias.anonymousId) return;
  if (toggleButton) {
    const action = toggleButton.dataset.aliasAction || "disable";
    const data = await runAliasAction(alias, action);
    if (data && data.ok !== false) toast(`${action === "disable" ? "Alias désactivé :" : "Alias activé :"} ${alias.hme || alias.anonymousId}`, "ok");
    return;
  }
  if (!window.confirm(`Désactiver et supprimer ${alias.hme || alias.anonymousId} ? Cette action est irréversible.`)) return;
  if (alias.isActive) await runAliasAction(alias, "disable");
  const data = await runAliasAction(alias, "delete");
  if (data && data.ok !== false) toast(`Alias supprimé : ${alias.hme || alias.anonymousId}`, "ok");
});

endpointList.addEventListener("click", (event) => {
  const button = event.target.closest("[data-endpoint]");
  if (button) setSelectedOperation(button.dataset.endpoint);
});
pathParamSelect.addEventListener("change", () => {
  const value = pathParamSelect.value;
  const param = templateParam();
  if (!value || !param) return;
  const template = (operations[currentOperation] || {}).path || "";
  const requestData = readRequestJson(false) || requestTemplate();
  requestData.path = template.replace(`{${param}}`, encodeURIComponent(value));
  requestPreviewEl.value = JSON.stringify(requestData, null, 2);
  syncCurlFromRequestEditor();
  toast(`${param} renseigné dans le path`, "ok");
});
requestPreviewEl.addEventListener("input", syncCurlFromRequestEditor);
$("sendBtn").addEventListener("click", () => runSelectedOperation());

$("refreshSessionBtn").addEventListener("click", () => runSelectedOperation("refresh"));
$("saveAutoRefreshBtn").addEventListener("click", saveAutoRefreshSettings);
$("runAutoRefreshBtn").addEventListener("click", runAutoRefreshNow);
$("importSubmitBtn").addEventListener("click", submitImportSession);

// ---------- theme toggle ----------
const THEME_KEY = "hme-theme";
const themeToggle = $("themeToggle");
function effectiveTheme() {
  const set = document.documentElement.dataset.theme;
  if (set === "light" || set === "dark") return set;
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}
function updateThemeIcon() {
  const dark = effectiveTheme() === "dark";
  themeToggle.querySelector(".ico-sun").hidden = !dark;
  themeToggle.querySelector(".ico-moon").hidden = dark;
}
function toggleTheme() {
  const next = effectiveTheme() === "dark" ? "light" : "dark";
  document.documentElement.dataset.theme = next;
  try { localStorage.setItem(THEME_KEY, next); } catch (e) {}
  updateThemeIcon();
}
themeToggle.addEventListener("click", toggleTheme);
updateThemeIcon();
modalApiKeyInput.addEventListener("keydown", (event) => { if (event.key === "Enter") handleModalSubmit(); });
$("modalSubmitBtn").addEventListener("click", handleModalSubmit);

// ---------- init ----------
function init() {
  setSelectedOperation("list");
  const initialView = (window.location.hash || "").replace("#", "");
  showView(VIEW_TITLES[initialView] ? initialView : "aliases");
  loadAutoRefresh();
  loadStatus();
  // Warm the mail cache in the background even before the inbox is opened,
  // then keep polling for new messages globally.
  if (!inboxLoadedOnce) { inboxLoadedOnce = true; initInbox(); }
  startMailPolling();
}

(async () => {
  const stored = getStoredApiKey();
  const result = stored ? await verifyApiKey(stored) : "unauthorized";
  if (result === "ok") { hideModal(); init(); }
  else {
    showModal();
    if (result === "network") showModalError("Impossible de joindre le serveur ; vérifiez que le service est en cours d'exécution, puis réessayez.");
  }
})();
