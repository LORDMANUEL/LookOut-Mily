"use strict";

async function milyGetFullCompat(messageId, decrypt = true) {
  let major = 128;
  try {
    if (typeof browser.runtime.getBrowserInfo === "function") {
      major = parseInt((await browser.runtime.getBrowserInfo()).version, 10) || 128;
    }
  } catch (_) {}
  const opts = { decrypt };
  if (major >= 140) {
    opts.decodeContent = false;
    opts.decodeHeaders = false;
  }
  return messenger.messages.getFull(messageId, opts);
}


const tabState = new Map();
const processingMessageIds = new Set();
const processingFingerprints = new Set(); // One import per source, even across several tabs.
const processingTabIds = new Set();
const suppressedDisplayByTab = new Map();

const DEDUP_KEY = "savedFileRegistry";
const CONVERTED_KEY = "convertedMessageRegistry";
const LOG_KEY = "diagnosticLogEntries";
const MAX_REGISTRY = 5000;
const LOG_LIMIT = 400;
const BODY_PART_RE = /^body_part_\d+\.(txt|html|rtf)$/i;
const EMBEDDED_MESSAGE_RE = /\.(eml|msg)$/i;
const HEADER_BLACKLIST = new Set([
  "content-type",
  "content-transfer-encoding",
  "content-disposition",
  "content-length",
  "mime-version",
  "x-lookout-converted",
  "x-lookout-original-message-id",
]);
let logWriteQueue = Promise.resolve();
let convertedWriteQueue = Promise.resolve();

function t(messageName, substitutions) {
  try {
    return browser.i18n.getMessage(messageName, substitutions) || messageName;
  } catch (_) {
    return messageName;
  }
}

function serializeError(error) {
  if (!error) {
    return null;
  }
  return {
    name: error.name || "Error",
    message: error.message || String(error),
    stack: error.stack || "",
  };
}

function sanitizeLogValue(value, depth = 0) {
  if (depth > 4) {
    return "[Depth limit]";
  }
  if (value === null || value === undefined) {
    return value;
  }
  if (value instanceof Error) {
    return serializeError(value);
  }
  if (typeof value === "string") {
    return value.length > 600 ? `${value.slice(0, 600)}...` : value;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (Array.isArray(value)) {
    return value.slice(0, 20).map(entry => sanitizeLogValue(entry, depth + 1));
  }
  if (typeof value === "object") {
    const output = {};
    for (const [key, entry] of Object.entries(value).slice(0, 20)) {
      output[key] = sanitizeLogValue(entry, depth + 1);
    }
    return output;
  }
  return String(value);
}

function describeTab(tab) {
  if (!tab) {
    return null;
  }
  return sanitizeLogValue({
    id: tab.id,
    windowId: tab.windowId,
    type: tab.type,
    active: tab.active,
    mailTab: tab.mailTab,
  });
}

function describeMessage(messageHeader) {
  if (!messageHeader) {
    return null;
  }
  return sanitizeLogValue({
    id: messageHeader.id,
    hasFolder: !!messageHeader.folder, // Avoid storing subjects, senders and folder names in new diagnostic records.
  });
}

function enqueueLog(level, event, details = {}) {
  const consoleMethod = level === "error" ? "error" : level === "warn" ? "warn" : "log";
  console[consoleMethod](`[Milydat] ${event}`, details);

  logWriteQueue = logWriteQueue.then(async () => {
    try {
      const data = await browser.storage.local.get({
        [LOG_KEY]: [],
        enableLogs: true,
      });
      if (!data.enableLogs) {
        return;
      }

      const entries = Array.isArray(data[LOG_KEY]) ? data[LOG_KEY] : [];
      entries.push({
        at: new Date().toISOString(),
        level,
        event,
        details: sanitizeLogValue(details),
      });

      if (entries.length > LOG_LIMIT) {
        entries.splice(0, entries.length - LOG_LIMIT);
      }

      await browser.storage.local.set({ [LOG_KEY]: entries });
    } catch (error) {
      console.error("[Milydat] No se pudo guardar log:", error);
    }
  });

  return logWriteQueue;
}

function logInfo(event, details) {
  return enqueueLog("info", event, details);
}

function logWarn(event, details) {
  return enqueueLog("warn", event, details);
}

function logError(event, details) {
  return enqueueLog("error", event, details);
}

function suppressNextDisplay(tabId, reason, ttlMs = 2500) {
  if (!Number.isInteger(tabId)) {
    return;
  }
  suppressedDisplayByTab.set(tabId, {
    reason,
    expiresAt: Date.now() + ttlMs,
  });
}

function consumeSuppressedDisplay(tabId) {
  const entry = suppressedDisplayByTab.get(tabId);
  if (!entry) {
    return null;
  }
  if (entry.expiresAt < Date.now()) {
    suppressedDisplayByTab.delete(tabId);
    return null;
  }
  suppressedDisplayByTab.delete(tabId);
  return entry.reason;
}

async function getLogEntries() {
  const data = await browser.storage.local.get(LOG_KEY);
  return Array.isArray(data[LOG_KEY]) ? data[LOG_KEY] : [];
}

async function getLogSummary() {
  const entries = await getLogEntries();
  return {
    count: entries.length,
    latest: entries.length > 0 ? entries[entries.length - 1] : null,
  };
}

async function clearLogs() {
  await browser.storage.local.set({ [LOG_KEY]: [] });
}

async function exportLogsToDisk() {
  const entries = await getLogEntries();
  const payload = {
    exportedAt: new Date().toISOString(),
    addon: "LookOut-Mily",
    version: browser.runtime.getManifest().version,
    entries,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
  const blobUrl = URL.createObjectURL(blob);
  const stamp = new Date().toISOString().replace(/[:]/g, "-");

  try {
    await browser.downloads.download({
      url: blobUrl,
      filename: `LookOut-Mily/logs/lookout-mily-logs-${stamp}.json`,
      saveAs: false,
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  }
}

async function getRegistry() {
  const data = await browser.storage.local.get(DEDUP_KEY);
  return data[DEDUP_KEY] || {};
}

async function getConvertedRegistry() {
  const data = await browser.storage.local.get(CONVERTED_KEY);
  return data[CONVERTED_KEY] || {};
}

function regKey(msgId, name, size) {
  return `${msgId}_${name}_${size}`;
}

async function isSaved(msgId, name, size) {
  const reg = await getRegistry();
  return !!reg[regKey(msgId, name, size)];
}

async function markSaved(msgId, name, size) {
  const data = await browser.storage.local.get(DEDUP_KEY);
  const reg = data[DEDUP_KEY] || {};
  reg[regKey(msgId, name, size)] = {
    messageId: msgId,
    fileName: name,
    fileSize: size,
    savedAt: Date.now(),
  };

  const keys = Object.keys(reg);
  if (keys.length > MAX_REGISTRY) {
    keys.sort((a, b) => reg[a].savedAt - reg[b].savedAt);
    keys.slice(0, keys.length - MAX_REGISTRY).forEach(key => delete reg[key]);
  }

  await browser.storage.local.set({ [DEDUP_KEY]: reg });
}

function normalizeMessageId(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

function getMessageFingerprint(messageHeader, headers = null) {
  const headerMessageId = normalizeMessageId(
    (messageHeader && messageHeader.headerMessageId) || getHeaderValue(headers, "message-id")
  );
  if (headerMessageId) {
    return `mid:${headerMessageId.toLowerCase()}`;
  }

  const folderPath = messageHeader && messageHeader.folder
    ? (messageHeader.folder.path || messageHeader.folder.name || "")
    : "";
  const rawDate = messageHeader && messageHeader.date instanceof Date
    ? messageHeader.date.getTime()
    : Number(messageHeader && messageHeader.date);
  const safeDate = Number.isFinite(rawDate) ? rawDate : 0;
  const author = String((messageHeader && messageHeader.author) || "").trim().toLowerCase();
  const subject = String((messageHeader && messageHeader.subject) || "").trim().toLowerCase();
  if (!folderPath && !safeDate && !author && !subject) {
    return "";
  }
  return `fallback:${folderPath}|${safeDate}|${author}|${subject}`;
}

async function wasMessageConverted(messageHeader, headers = null) {
  const key = getMessageFingerprint(messageHeader, headers);
  if (!key) {
    return false;
  }
  const reg = await getConvertedRegistry();
  return !!reg[key];
}

async function markMessageConverted(messageHeader, importedMessage = null, fingerprint = null) {
  const key = fingerprint || getMessageFingerprint(messageHeader);
  if (!key) return;
  // Serialize registry writes so simultaneous conversions of different mail
  // cannot overwrite one another's persistent de-duplication records.
  const update = convertedWriteQueue.catch(() => {}).then(async () => {
    const data = await browser.storage.local.get(CONVERTED_KEY);
    const reg = data[CONVERTED_KEY] || {};
    reg[key] = {
      sourceId: messageHeader.id,
      sourceHeaderMessageId: normalizeMessageId(messageHeader.headerMessageId),
      convertedId: importedMessage ? importedMessage.id : null,
      convertedAt: Date.now(),
    };
    const keys = Object.keys(reg);
    if (keys.length > MAX_REGISTRY) {
      keys.sort((a,b) => reg[a].convertedAt - reg[b].convertedAt);
      keys.slice(0,keys.length-MAX_REGISTRY).forEach(entryKey => delete reg[entryKey]);
    }
    await browser.storage.local.set({ [CONVERTED_KEY]: reg });
  });
  convertedWriteQueue = update;
  return update;
}

async function getSavedForTab(tabId) {
  const state = tabState.get(tabId);
  if (!state || !state.extracted || !state.messageId) {
    return {};
  }

  const reg = await getRegistry();
  const result = {};
  for (const file of state.extracted) {
    result[`${file.name}_${file.size}`] = !!reg[regKey(state.messageId, file.name, file.size)];
  }
  return result;
}

async function getSettings() {
  const defaults = {
    autoConvert: true,
    autoSave: false,
    showNotif: true,
    saveSubfolder: "",
    replaceOriginal: false,
    enableLogs: true,
  };

  try {
    const stored = await browser.storage.local.get(defaults);
    return { ...defaults, ...stored };
  } catch (_) {
    return defaults;
  }
}

function toBytesFromBase64(dataBase64) {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function chunkString(value, size) {
  const chunks = [];
  for (let i = 0; i < value.length; i += size) {
    chunks.push(value.slice(i, i + size));
  }
  return chunks.join("\r\n");
}

function findHeaderKey(headers, targetName) {
  const lower = targetName.toLowerCase();
  return Object.keys(headers || {}).find(name => name.toLowerCase() === lower) || null;
}

function getHeaderValues(headers, name) {
  const key = findHeaderKey(headers, name);
  if (!key) {
    return [];
  }
  const values = headers[key];
  return Array.isArray(values) ? values : [values];
}

function getHeaderValue(headers, name) {
  return getHeaderValues(headers, name)[0] || "";
}

function setHeader(headers, name, value) {
  const key = findHeaderKey(headers, name) || name;
  headers[key] = [value];
}

function removeHeader(headers, name) {
  const key = findHeaderKey(headers, name);
  if (key) {
    delete headers[key];
  }
}

function capitalizeHeaderName(name) {
  return name
    .split("-")
    .map(part => part ? part[0].toUpperCase() + part.slice(1) : part)
    .join("-");
}

function headersToString(headers) {
  const lines = [];
  for (const [name, values] of Object.entries(headers || {})) {
    for (const value of values) {
      lines.push(`${capitalizeHeaderName(name)}: ${value}`);
    }
  }
  return lines.join("\r\n");
}

function cloneHeadersDictionary(headers) {
  const clone = {};
  for (const [name, values] of Object.entries(headers || {})) {
    clone[name] = Array.isArray(values) ? [...values] : [values];
  }
  return clone;
}

function getHeadersFromFullMessage(fullMessage) {
  return cloneHeadersDictionary(fullMessage && (fullMessage.rawHeaders || fullMessage.headers) || {});
}

async function readMessageHeaders(messageId) {
  const fullMessage = await milyGetFullCompat(messageId, true);
  return getHeadersFromFullMessage(fullMessage);
}

function isTnefAttachment(attachment) {
  return /^application\/ms-tnef/i.test(attachment.contentType || "") ||
    ((attachment.name || "").toLowerCase() === "winmail.dat");
}

function isTnefMessagePart(part) {
  const contentType = (part && part.contentType) || "";
  const fileName = (part && part.name) || "";
  return /^application\/ms-tnef/i.test(contentType) || fileName.toLowerCase() === "winmail.dat";
}

function isBodyCandidate(file) {
  return BODY_PART_RE.test(file.name || "");
}

function isEmbeddedMessageCandidate(file) {
  const name = file && file.name ? file.name : "";
  const contentType = file && file.contentType ? file.contentType : "";
  return EMBEDDED_MESSAGE_RE.test(name) || /^message\/rfc822/i.test(contentType);
}

function buildConvertedMessageId(originalHeaderMessageId) {
  const domainMatch = /@([^>]+)>?$/.exec(originalHeaderMessageId || "");
  const domain = domainMatch ? domainMatch[1].trim() : "milydat.local";
  return `<milydat-${Date.now()}-${Math.random().toString(16).slice(2)}@${domain}>`;
}

function getPreviewUrl(tabId, index) {
  return browser.runtime.getURL(`preview/preview.html?tabId=${encodeURIComponent(tabId)}&index=${encodeURIComponent(index)}`);
}

function generateBoundary(prefix) {
  return `${prefix}-${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}`;
}

function encodeFilenameParameter(name) {
  const fallback = (name || "archivo")
    .replace(/["\\]/g, "_")
    .replace(/[^\x20-\x7E]/g, "_");
  const encoded = encodeURIComponent(name || "archivo");
  return { fallback, encoded };
}

function parseCharset(contentType) {
  const match = /charset="?([^";]+)"?/i.exec(contentType || "");
  return match ? match[1].trim() : "utf-8";
}

function decodeBytesToText(bytes, contentType, charsetOverride) {
  const charset = charsetOverride || parseCharset(contentType);
  const candidates = [];
  if (charset) {
    candidates.push(charset);
  }
  if (!candidates.includes("utf-8")) {
    candidates.push("utf-8");
  }
  if (!candidates.includes("gb18030")) {
    candidates.push("gb18030");
  }
  if (!candidates.includes("windows-1252")) {
    candidates.push("windows-1252");
  }

  for (const candidate of candidates) {
    try {
      return new TextDecoder(candidate, { fatal: false }).decode(bytes);
    } catch (_) {}
  }

  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return binary;
}

function base64ToText(dataBase64, contentType) {
  const bytes = toBytesFromBase64(dataBase64);
  return decodeBytesToText(bytes, contentType);
}

function bytesToAscii(bytes) {
  let output = "";
  for (const byte of bytes) {
    output += String.fromCharCode(byte);
  }
  return output;
}

function splitRawMessageBytes(bytes) {
  for (let i = 0; i <= bytes.length - 4; i++) {
    if (bytes[i] === 13 && bytes[i + 1] === 10 && bytes[i + 2] === 13 && bytes[i + 3] === 10) {
      return {
        headerBytes: bytes.slice(0, i),
        bodyBytes: bytes.slice(i + 4),
      };
    }
  }

  for (let i = 0; i <= bytes.length - 2; i++) {
    if (bytes[i] === 10 && bytes[i + 1] === 10) {
      return {
        headerBytes: bytes.slice(0, i),
        bodyBytes: bytes.slice(i + 2),
      };
    }
  }

  return { headerBytes: new Uint8Array(), bodyBytes: bytes };
}

function concatUint8Arrays(arrays) {
  const totalLength = arrays.reduce((sum, array) => sum + array.length, 0);
  const merged = new Uint8Array(totalLength);
  let offset = 0;
  for (const array of arrays) {
    merged.set(array, offset);
    offset += array.length;
  }
  return merged;
}

function parseHeaderBlock(headerBlock) {
  const headers = {};
  const lines = (headerBlock || "").split("\r\n");
  let currentName = null;

  for (const line of lines) {
    if (!line) {
      continue;
    }

    if ((line.startsWith(" ") || line.startsWith("\t")) && currentName) {
      const values = headers[currentName];
      values[values.length - 1] += `\r\n${line}`;
      continue;
    }

    const colon = line.indexOf(":");
    if (colon <= 0) {
      continue;
    }

    currentName = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (!headers[currentName]) {
      headers[currentName] = [];
    }
    headers[currentName].push(value);
  }

  return headers;
}

function decodeQuotedPrintableToBytes(input) {
  const normalized = input
    .replace(/=\r\n/g, "")
    .replace(/=\n/g, "");
  const bytes = [];

  for (let i = 0; i < normalized.length; i++) {
    const ch = normalized[i];
    if (ch === "=" && i + 2 < normalized.length) {
      const hex = normalized.slice(i + 1, i + 3);
      if (/^[0-9A-Fa-f]{2}$/.test(hex)) {
        bytes.push(parseInt(hex, 16));
        i += 2;
        continue;
      }
    }
    bytes.push(normalized.charCodeAt(i) & 0xFF);
  }

  return new Uint8Array(bytes);
}

function decodeTransferBytes(bodyBytes, transferEncoding) {
  const encoding = (transferEncoding || "").toLowerCase();
  if (encoding === "base64") {
    const ascii = bytesToAscii(bodyBytes).replace(/\s+/g, "");
    return toBytesFromBase64(ascii);
  }
  if (encoding === "quoted-printable") {
    return decodeQuotedPrintableToBytes(bytesToAscii(bodyBytes));
  }
  return bodyBytes;
}

function normalizeTextContentType(contentType) {
  const baseType = (contentType || "text/plain").split(";")[0].trim().toLowerCase();
  if (baseType === "text/html") {
    return "text/html; charset=utf-8";
  }
  return "text/plain; charset=utf-8";
}

function extractEmbeddedRawMessage(tnefEntries) {
  for (const entry of tnefEntries || []) {
    for (const file of entry.extracted || []) {
      if (!isEmbeddedMessageCandidate(file)) {
        continue;
      }

      const rawBytes = toBytesFromBase64(file.dataBase64);
      const { headerBytes, bodyBytes } = splitRawMessageBytes(rawBytes);
      const headerBlock = bytesToAscii(headerBytes).replace(/\r?\n/g, "\r\n");
      const headers = parseHeaderBlock(headerBlock);
      const contentType = getHeaderValue(headers, "content-type") || "text/plain; charset=utf-8";
      const baseType = contentType.split(";")[0].trim().toLowerCase();
      const extraAttachmentCount = (entry.extracted || []).filter(candidate =>
        candidate !== file &&
        !isBodyCandidate(candidate) &&
        !isEmbeddedMessageCandidate(candidate)
      ).length;

      return {
        file,
        headers,
        contentType,
        baseType,
        rawBytes,
        headerBytes,
        bodyBytes,
        preferDirectImport: /^multipart\//i.test(baseType) || extraAttachmentCount === 0,
      };
    }
  }

  return null;
}

function extractEmbeddedMessageBody(tnefEntries) {
  const embedded = extractEmbeddedRawMessage(tnefEntries);
  if (!embedded) {
    return null;
  }

  if (/^multipart\//i.test(embedded.baseType)) {
    return null;
  }
  if (!/^text\//i.test(embedded.baseType) && embedded.baseType !== "message/rfc822") {
    return null;
  }

  const transferEncoding = getHeaderValue(embedded.headers, "content-transfer-encoding") || "8bit";
  const decodedBytes = decodeTransferBytes(embedded.bodyBytes, transferEncoding);
  return {
    file: embedded.file,
    contentType: normalizeTextContentType(embedded.contentType),
    text: decodeBytesToText(decodedBytes, embedded.contentType),
  };
}

function dedupeBodies(bodies) {
  const seen = new Set();
  const output = [];
  for (const body of bodies) {
    const key = `${body.contentType}\u0000${body.text}`;
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    output.push(body);
  }
  return output;
}

function extractTnefBodies(tnefEntries) {
  const bodies = [];
  for (const entry of tnefEntries || []) {
    for (const file of entry.extracted || []) {
      if (!isBodyCandidate(file)) {
        continue;
      }

      if (/\.html$/i.test(file.name || "")) {
        bodies.push({
          contentType: "text/html; charset=utf-8",
          text: base64ToText(file.dataBase64, "text/html; charset=utf-8"),
          priority: 0,
        });
      } else if (/\.txt$/i.test(file.name || "")) {
        bodies.push({
          contentType: "text/plain; charset=utf-8",
          text: base64ToText(file.dataBase64, "text/plain; charset=utf-8"),
          priority: 1,
        });
      } else if (/\.rtf$/i.test(file.name || "")) {
        bodies.push({
          contentType: "text/plain; charset=utf-8",
          text: base64ToText(file.dataBase64, "text/plain; charset=utf-8"),
          priority: 2,
        });
      }
    }
  }

  return dedupeBodies(
    bodies
      .sort((a, b) => a.priority - b.priority)
      .map(({ contentType, text }) => ({ contentType, text }))
      .filter(body => body.text !== undefined && body.text !== null)
  );
}

async function getInlineBodies(messageId) {
  try {
    const inlineParts = await messenger.messages.listInlineTextParts(messageId);
    return dedupeBodies(
      inlineParts
        .filter(part => {
          const text = part && (typeof part.content === "string" ? part.content : part.body);
          return typeof text === "string" && text.length > 0;
        })
        .map(part => ({
          contentType: `${(part.contentType || "text/plain").split(";")[0].trim()}; charset=utf-8`,
          text: typeof part.content === "string" ? part.content : part.body,
        }))
    );
  } catch (err) {
    console.warn("[Milydat] No se pudieron leer partes inline del mensaje:", err);
    return [];
  }
}

function mergeBodies(preferredBodies, fallbackBodies) {
  if (!preferredBodies.length) {
    return fallbackBodies;
  }

  const result = [...preferredBodies];
  const presentTypes = new Set(preferredBodies.map(body => body.contentType.split(";")[0].trim().toLowerCase()));
  for (const body of fallbackBodies) {
    const baseType = body.contentType.split(";")[0].trim().toLowerCase();
    if (!presentTypes.has(baseType)) {
      result.push(body);
      presentTypes.add(baseType);
    }
  }
  return dedupeBodies(result);
}

function buildRootHeaders(originalHeaders, messageHeader) {
  const headers = {};

  for (const [name, values] of Object.entries(originalHeaders || {})) {
    if (HEADER_BLACKLIST.has(name.toLowerCase())) {
      continue;
    }
    headers[name] = Array.isArray(values) ? [...values] : [values];
  }

  setHeader(headers, "message-id", buildConvertedMessageId(messageHeader.headerMessageId));
  setHeader(headers, "mime-version", "1.0");
  setHeader(headers, "x-lookout-converted", "yes");
  if (messageHeader.headerMessageId) {
    setHeader(headers, "x-lookout-original-message-id", messageHeader.headerMessageId);
  }

  return headers;
}

function buildDirectImportHeaders(sourceHeaders, messageHeader) {
  const headers = {};

  for (const [name, values] of Object.entries(sourceHeaders || {})) {
    if (HEADER_BLACKLIST.has(name.toLowerCase())) {
      continue;
    }
    headers[name] = Array.isArray(values) ? [...values] : [values];
  }

  setHeader(headers, "message-id", buildConvertedMessageId(messageHeader.headerMessageId));
  setHeader(headers, "mime-version", getHeaderValue(sourceHeaders, "mime-version") || "1.0");
  setHeader(headers, "x-lookout-converted", "yes");
  if (messageHeader.headerMessageId) {
    setHeader(headers, "x-lookout-original-message-id", messageHeader.headerMessageId);
  }

  return headers;
}

function setRawHeader(headers, name, value) {
  headers[name.toLowerCase()] = [value];
}

function getRawHeaderValue(headers, name) {
  const key = Object.keys(headers || {}).find(candidate => candidate.toLowerCase() === name.toLowerCase());
  if (!key) {
    return "";
  }
  const values = headers[key];
  return Array.isArray(values) ? values[0] || "" : values || "";
}

function replaceBoundaryInHeader(contentType, boundary) {
  const base = (contentType || "multipart/mixed").split(";")[0].trim();
  return `${base}; boundary="${boundary}"`;
}

function buildAddedAttachmentPart(file) {
  const { fallback, encoded } = encodeFilenameParameter(file.name);
  const headers = {};
  setRawHeader(headers, "content-type", `${file.contentType || "application/octet-stream"}; name="${fallback}"; name*=UTF-8''${encoded}`);
  setRawHeader(headers, "content-transfer-encoding", "base64");
  setRawHeader(headers, "content-disposition", `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`);

  return {
    contentType: file.contentType || "application/octet-stream",
    name: file.name || "adjunto",
    rawHeaders: headers,
    rawBody: chunkString(file.dataBase64, 76),
  };
}

function clonePartWithoutTnef(part) {
  if (!part) {
    return null;
  }
  if (isTnefMessagePart(part)) {
    return null;
  }

  const cloned = {
    contentType: part.contentType,
    name: part.name,
    partName: part.partName,
    rawHeaders: cloneHeadersDictionary(part.rawHeaders || {}),
  };

  if (Array.isArray(part.parts) && part.parts.length > 0) {
    const children = part.parts
      .map(child => clonePartWithoutTnef(child))
      .filter(Boolean);

    cloned.parts = children;

    const currentType = getRawHeaderValue(cloned.rawHeaders, "content-type") || part.contentType || "multipart/mixed";
    if (children.length === 0) {
      delete cloned.parts;
      cloned.rawBody = part.rawBody || "";
    } else if (!/boundary=/i.test(currentType)) {
      setRawHeader(cloned.rawHeaders, "content-type", replaceBoundaryInHeader(currentType, generateBoundary("mily-nested")));
    }
  } else {
    cloned.rawBody = part.rawBody || "";
  }

  return cloned;
}

function buildRootMimePart(fullMessage, messageHeader, attachmentsToAdd) {
  const originalRoot = clonePartWithoutTnef(fullMessage);
  const headers = buildDirectImportHeaders(fullMessage.rawHeaders || {}, messageHeader);

  if (!originalRoot) {
    return null;
  }

  if (!attachmentsToAdd.length) {
    originalRoot.rawHeaders = headers;
    return originalRoot;
  }

  const rootContentType = (fullMessage.contentType || "").toLowerCase();
  if (/^multipart\/mixed/.test(rootContentType) && Array.isArray(originalRoot.parts)) {
    originalRoot.rawHeaders = headers;
    setRawHeader(originalRoot.rawHeaders, "content-type", replaceBoundaryInHeader(getRawHeaderValue(originalRoot.rawHeaders, "content-type") || "multipart/mixed", generateBoundary("mily-root")));
    originalRoot.parts = [...originalRoot.parts, ...attachmentsToAdd.map(buildAddedAttachmentPart)];
    delete originalRoot.rawBody;
    return originalRoot;
  }

  const boundary = generateBoundary("mily-root");
  setRawHeader(headers, "content-type", `multipart/mixed; boundary="${boundary}"`);

  return {
    contentType: "multipart/mixed",
    rawHeaders: headers,
    parts: [originalRoot, ...attachmentsToAdd.map(buildAddedAttachmentPart)],
  };
}

function buildTextEntity(body) {
  const contentType = body.contentType || "text/plain; charset=utf-8";
  const base64 = bytesToBase64(new TextEncoder().encode(body.text || ""));
  const headers = {
    "content-type": [contentType],
    "content-transfer-encoding": ["base64"],
  };

  return `${headersToString(headers)}\r\n\r\n${chunkString(base64, 76)}`;
}

function buildAttachmentEntity(file) {
  const mimeType = file.contentType || "application/octet-stream";
  const disposition = file.contentDisposition || "attachment";
  const { fallback, encoded } = encodeFilenameParameter(file.name);
  const headers = {
    "content-type": [`${mimeType}; name="${fallback}"; name*=UTF-8''${encoded}`],
    "content-transfer-encoding": ["base64"],
    "content-disposition": [`${disposition}; filename="${fallback}"; filename*=UTF-8''${encoded}`],
  };

  if (file.contentId) {
    headers["content-id"] = [file.contentId.startsWith("<") ? file.contentId : `<${file.contentId}>`];
  }

  return `${headersToString(headers)}\r\n\r\n${chunkString(file.dataBase64, 76)}`;
}

function buildMultipartBody(boundary, parts) {
  return `${parts.map(part => `--${boundary}\r\n${part}\r\n`).join("")}--${boundary}--\r\n`;
}

async function buildPreservedAttachments(messageId, attachments, options = {}) {
  const preserved = [];

  for (const attachment of attachments) {
    if (isTnefAttachment(attachment) && !options.includeTnef) {
      continue;
    }

    try {
      const file = await messenger.messages.getAttachmentFile(messageId, attachment.partName);
      const bytes = new Uint8Array(await file.arrayBuffer());
      preserved.push({
        name: attachment.name || file.name || "adjunto",
        contentType: file.type || attachment.contentType || "application/octet-stream",
        contentDisposition: attachment.contentDisposition || "attachment",
        contentId: attachment.contentId || null,
        dataBase64: bytesToBase64(bytes),
        size: attachment.size || bytes.length,
      });
    } catch (err) {
      if (options.strict) throw err;
      console.error(`[Milydat] No se pudo conservar el adjunto "${attachment.name}":`, err);
    }
  }

  return preserved;
}

function getExtractedAttachments(tnefEntries, embeddedMessage) {
  const attachments = [];
  for (const entry of tnefEntries || []) {
    for (const file of entry.extracted || []) {
      if (isBodyCandidate(file)) {
        continue;
      }
      if (embeddedMessage && embeddedMessage.file === file) {
        continue;
      }
      attachments.push({
        name: file.name || "adjunto",
        contentType: file.contentType || "application/octet-stream",
        contentDisposition: "attachment",
        contentId: null,
        dataBase64: file.dataBase64,
        size: file.size || 0,
      });
    }
  }
  return attachments;
}

async function buildConvertedMessage(messageHeader, originalHeaders, bodyParts, attachments) {
  const headers = buildRootHeaders(originalHeaders, messageHeader);
  const effectiveBodies = bodyParts.length > 0 ? bodyParts : [{
    contentType: "text/plain; charset=utf-8",
    text: "",
  }];

  const bodyEntities = effectiveBodies.map(buildTextEntity);
  const attachmentEntities = attachments.map(buildAttachmentEntity);

  removeHeader(headers, "content-transfer-encoding");
  removeHeader(headers, "content-disposition");

  if (attachmentEntities.length === 0 && bodyEntities.length === 1) {
    setHeader(headers, "content-type", effectiveBodies[0].contentType);
    setHeader(headers, "content-transfer-encoding", "base64");
    return `${headersToString(headers)}\r\n\r\n${chunkString(bytesToBase64(new TextEncoder().encode(effectiveBodies[0].text || "")), 76)}`;
  }

  const parts = [];

  if (bodyEntities.length === 1) {
    parts.push(bodyEntities[0]);
  } else {
    const altBoundary = generateBoundary("mily-alt");
    const altHeaders = {
      "content-type": [`multipart/alternative; boundary="${altBoundary}"`],
    };
    parts.push(`${headersToString(altHeaders)}\r\n\r\n${buildMultipartBody(altBoundary, bodyEntities)}`);
  }

  parts.push(...attachmentEntities);

  const mixedBoundary = generateBoundary("mily-mixed");
  setHeader(headers, "content-type", `multipart/mixed; boundary="${mixedBoundary}"`);

  return `${headersToString(headers)}\r\n\r\n${buildMultipartBody(mixedBoundary, parts)}`;
}

function buildDirectImportMessageBytes(messageHeader, embeddedRawMessage) {
  const headers = buildDirectImportHeaders(embeddedRawMessage.headers, messageHeader);
  const headerBytes = new TextEncoder().encode(`${headersToString(headers)}\r\n\r\n`);
  return concatUint8Arrays([headerBytes, embeddedRawMessage.bodyBytes]);
}

async function performCompleteConversion(messageHeader, allAttachments, allowPartial = false) {
  if (!messageHeader || messageHeader.external || !messageHeader.folder) {
    throw new Error(t("errorFolderNotWritable"));
  }

  const fullMessageRaw = await milyGetFullCompat(messageHeader.id, true);
  const originalHeaders = getHeadersFromFullMessage(fullMessageRaw);
  const tnefAttachments = allAttachments.filter(isTnefAttachment);
  const tnefEntries = [];
  const extracted = [];
  let partial = false;

  for (const attachment of tnefAttachments) {
    const file = await messenger.messages.getAttachmentFile(messageHeader.id, attachment.partName);
    const buffer = await file.arrayBuffer();
    const bytes = new Uint8Array(buffer);
    let decoded = decodeTNEF(bytes);
    if (!decoded.length) {
      if (!allowPartial) throw new Error("Conversión incompleta: contenedor TNEF inválido o sin datos recuperables; original conservado");
      partial = true;
      decoded = recoverCompleteTNEFPrefix(bytes);
    }
    extracted.push(...decoded);
    tnefEntries.push({
      partName: attachment.partName,
      name: attachment.name,
      extracted: decoded,
    });
  }

  const extractedAttachmentsOnly = getExtractedAttachments(tnefEntries, null);
  if (partial) {
    // A partial copy is clearly marked, retains the original containers and
    // every other attachment, and never masquerades as a complete conversion.
    const label = extractedAttachmentsOnly.length ? "[TNEF parcial]" : "[TNEF no convertido]";
    setHeader(originalHeaders, "subject", label + " " + (getHeaderValue(originalHeaders, "subject") || messageHeader.subject || ""));
    setHeader(originalHeaders, "x-lookout-partial", "yes");
    // The message body is untouched by the diagnostic. The subject marks
    // the copy, and Thunderbird's notification can provide the details.
    const inline = await getInlineBodies(messageHeader.id);
    const parts = inline.length ? inline : [{ contentType: "text/plain; charset=utf-8", text: "" }];
    const originals = await buildPreservedAttachments(messageHeader.id, allAttachments, { includeTnef: true, strict: true });
    const convertedRaw = await buildConvertedMessage(messageHeader, originalHeaders, parts, [...originals, ...extractedAttachmentsOnly]);
    return { convertedBytes: new TextEncoder().encode(convertedRaw), extracted, tnefEntries, partial: true };
  }
  const rootMimePart = buildRootMimePart(fullMessageRaw, messageHeader, extractedAttachmentsOnly);
  if (rootMimePart) {
    try {
      const rawMime = await messenger.messages.getRaw(rootMimePart);
      return {
        convertedBytes: new TextEncoder().encode(rawMime),
        extracted,
        tnefEntries,
      };
    } catch (err) {
      console.warn("[Milydat] No se pudo generar MIME preservando el cuerpo original, se usa fallback conservador:", err);
    }
  }

  const inlineBodies = await getInlineBodies(messageHeader.id);
  const mergedBodies = inlineBodies.length > 0
    ? inlineBodies
    : [{
        contentType: "text/plain; charset=utf-8",
        text: "",
      }];

  const preservedAttachments = await buildPreservedAttachments(messageHeader.id, allAttachments);
  const extractedAttachments = extractedAttachmentsOnly;
  const convertedRaw = await buildConvertedMessage(
    messageHeader,
    originalHeaders,
    mergedBodies,
    [...preservedAttachments, ...extractedAttachments]
  );

  return {
    convertedBytes: new TextEncoder().encode(convertedRaw),
    extracted,
    tnefEntries,
  };
}

async function downloadFile(file, subfolder) {
  const bytes = toBytesFromBase64(file.dataBase64);
  const blob = new Blob([bytes], { type: file.contentType || "application/octet-stream" });
  const blobUrl = URL.createObjectURL(blob);

  const safeName = file.name.replace(/[/\\?%*:|"<>]/g, "_");
  const filename = subfolder ? `${subfolder}/${safeName}` : safeName;

  try {
    await browser.downloads.download({
      url: blobUrl,
      filename,
      saveAs: false,
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
  }
}

async function saveAllToDisk(tabId) {
  const state = tabState.get(tabId);
  if (!state || state.extracted.length === 0) {
    return { saved: 0, skipped: 0 };
  }

  const { saveSubfolder, showNotif } = await getSettings();
  let saved = 0;
  let skipped = 0;

  for (const file of state.extracted) {
    if (state.messageId && await isSaved(state.messageId, file.name, file.size)) {
      skipped++;
      continue;
    }

    try {
      await downloadFile(file, saveSubfolder);
      if (state.messageId) {
        await markSaved(state.messageId, file.name, file.size);
      }
      saved++;
    } catch (err) {
      console.error(`[Milydat] Error guardando "${file.name}":`, err);
    }
  }

  if (showNotif && saved > 0) {
    try {
      browser.notifications.create(`milydat-saved-${tabId}`, {
        type: "basic",
        iconUrl: browser.runtime.getURL("icons/milydat.svg"),
        title: t("notifSavedTitle"),
        message: skipped > 0
          ? t("notifSavedSome", [String(saved), String(skipped)])
          : saved === 1
            ? t("notifSavedSingle", [state.extracted[0].name])
            : t("notifSavedMany", [String(saved)]),
      });
    } catch (_) {}
  }

  return { saved, skipped };
}

async function openPreview(tabId, index) {
  await browser.tabs.create({
    url: getPreviewUrl(tabId, index),
    active: true,
  });
}

async function replaceMessageWithConvertedCopy(tab, messageHeader, allAttachments, settings, fingerprint = null) {
  // The decrypted MIME tree cannot be safely repackaged as the original
  // signed/encrypted message. Fail closed; keep encrypted/signed mail intact.
  const opaque = await milyGetFullCompat(messageHeader.id, false);
  const isProtected = (part, depth = 0) => {
    if (!part || depth > 24) return false;
    const mime = String(part.contentType || "").toLowerCase();
    if (/(?:multipart\/(?:signed|encrypted)|application\/(?:x-)?pkcs7-(?:mime|signature)|application\/pgp-encrypted)/i.test(mime))
      return true;
    return Array.isArray(part.parts) && part.parts.some(p => isProtected(p, depth + 1));
  };
  if (isProtected(opaque)) {
    await logWarn("replace-protected-message-preserved", {messageId: messageHeader.id});
    throw new Error("Mensaje firmado o cifrado: se conserva el original. Descifre primero en Thunderbird.");
  }
  await logInfo("replace-start", {
    tab: describeTab(tab),
    message: describeMessage(messageHeader),
    attachmentCount: allAttachments.length,
  });

  const { convertedBytes, extracted, tnefEntries, partial } = await performCompleteConversion(messageHeader, allAttachments, true);
  if ((!partial && extracted.length === 0) || !convertedBytes.length) {
    throw new Error("Conversión incompleta: ningún archivo TNEF recuperado; original conservado");
  }
  const convertedFile = new File([convertedBytes], `lookout-mily-${messageHeader.id}.eml`, {
    type: "message/rfc822",
  });

  const imported = await messenger.messages.import(convertedFile, messageHeader.folder, {
    flagged: !!messageHeader.flagged,
    new: !!messageHeader.new,
    read: !!messageHeader.read,
    tags: Array.isArray(messageHeader.tags) ? messageHeader.tags : [],
  });

  await markMessageConverted(messageHeader, imported, fingerprint);
  await logInfo("replace-imported", {
    sourceMessageId: messageHeader.id,
    importedMessageId: imported.id,
    extractedCount: extracted.length,
    partial: !!partial,
  });

  let reusedCurrentTab = false;
  if (tab && Number.isInteger(tab.id)) {
    try {
      suppressNextDisplay(tab.id, "imported-message-selected-in-current-mail-tab");
      await messenger.mailTabs.setSelectedMessages(tab.id, [imported.id]);
      reusedCurrentTab = true;
      await logInfo("replace-reused-current-tab", {
        sourceTabId: tab.id,
        importedMessageId: imported.id,
      });
    } catch (error) {
      suppressedDisplayByTab.delete(tab.id);
      await logInfo("replace-current-tab-not-reusable", {
        tab: describeTab(tab),
        importedMessageId: imported.id,
        error: serializeError(error),
      });
    }
  }

  if (!reusedCurrentTab) {
    const openProperties = {
      messageId: imported.id,
      location: "tab",
      active: true,
    };
    if (tab && Number.isInteger(tab.windowId)) {
      openProperties.windowId = tab.windowId;
    }

    const openedTab = await messenger.messageDisplay.open(openProperties);
    await logInfo("replace-opened-new-tab", {
      sourceTabId: tab && Number.isInteger(tab.id) ? tab.id : null,
      importedMessageId: imported.id,
      openedTab: describeTab(openedTab),
    });
  }

  // Keep the original in the folder even after a successful import.
  // This avoids destructive behavior with proprietary Outlook metadata.
  await logInfo("replace-preserved-original", {
    sourceMessageId: messageHeader.id,
    importedMessageId: imported.id,
    reusedCurrentTab,
  });

  if (settings.showNotif) {
    try {
      browser.notifications.create(`milydat-replaced-${tab.id}`, {
        type: "basic",
        iconUrl: browser.runtime.getURL("icons/milydat.svg"),
        title: partial ? "LookOut-Mily: TNEF parcial" : t("notifReplacedTitle"),
        message: partial ? (extracted.length ? `TNEF dañado: ${extracted.length} archivo(s) íntegro(s) recuperados. Original conservado.` : "No se pudo convertir el TNEF. Original conservado.") : t("notifReplacedMessage"),
      });
    } catch (_) {}
  }

  return { extracted, tnefEntries, imported, partial: !!partial };
}

browser.tabs.onRemoved.addListener(tabId => {
  tabState.delete(tabId);
  suppressedDisplayByTab.delete(tabId);
  processingTabIds.delete(tabId);
});

messenger.messageDisplay.onMessageDisplayed.addListener(async (tab, message) => {
  tabState.delete(tab.id);
  if (!message) {
    return;
  }

  const suppressedReason = consumeSuppressedDisplay(tab.id);
  if (suppressedReason) {
    logInfo("display-suppressed", {
      reason: suppressedReason,
      tab: describeTab(tab),
      message: describeMessage(message),
    });
    return;
  }

  if (processingTabIds.has(tab.id)) {
    logInfo("display-skip-processing-tab", {
      tab: describeTab(tab),
      message: describeMessage(message),
    });
    return;
  }

  if (processingMessageIds.has(message.id)) {
    logInfo("display-skip-processing-message", {
      tab: describeTab(tab),
      message: describeMessage(message),
    });
    return;
  }

  processingTabIds.add(tab.id);
  processingMessageIds.add(message.id);
  let lockedFingerprint = null;

  try {
    const settings = await getSettings();
    await logInfo("display-start", {
      tab: describeTab(tab),
      message: describeMessage(message),
      replaceOriginal: settings.replaceOriginal,
      autoConvert: settings.autoConvert,
    });

    if (!settings.autoConvert) {
      await logInfo("display-skip-autoConvert-disabled", {
        tab: describeTab(tab),
        message: describeMessage(message),
      });
      return;
    }

    const messageHeader = message.folder ? message : await messenger.messages.get(message.id);
    const currentHeaders = await readMessageHeaders(messageHeader.id);
    if (getHeaderValue(currentHeaders, "x-lookout-converted")) {
      await logInfo("display-skip-already-converted-header", {
        tab: describeTab(tab),
        message: describeMessage(messageHeader),
      });
      return;
    }
    // Acquire a stable source lock before awaiting storage. Gecko can expose
    // different internal message IDs for the same RFC Message-ID in two tabs.
    const fingerprint = getMessageFingerprint(messageHeader, currentHeaders);
    if (fingerprint) {
      if (processingFingerprints.has(fingerprint)) return;
      processingFingerprints.add(fingerprint);
      lockedFingerprint = fingerprint;
    }
    if (await wasMessageConverted(messageHeader, currentHeaders)) {
      await logInfo("display-skip-converted-registry", {
        tab: describeTab(tab),
        message: describeMessage(messageHeader),
      });
      return;
    }

    let allAttachments;
    try {
      allAttachments = await messenger.messages.listAttachments(messageHeader.id);
    } catch (err) {
      console.error("[Milydat] No se pudieron listar adjuntos:", err);
      await logError("display-list-attachments-failed", {
        tab: describeTab(tab),
        message: describeMessage(messageHeader),
        error: serializeError(err),
      });
      return;
    }

    const tnefAttachments = allAttachments.filter(isTnefAttachment);
    if (tnefAttachments.length === 0) {
      await logInfo("display-skip-no-tnef", {
        tab: describeTab(tab),
        message: describeMessage(messageHeader),
        attachmentCount: allAttachments.length,
      });
      return;
    }

    try {
      if (settings.replaceOriginal) {
        await replaceMessageWithConvertedCopy(tab, messageHeader, allAttachments, settings, lockedFingerprint);
        return;
      }
    } catch (err) {
      console.error("[Milydat] No se pudo completar la conversion total:", err);
      await logError("replace-failed", {
        tab: describeTab(tab),
        message: describeMessage(messageHeader),
        error: serializeError(err),
      });
      if (settings.showNotif) {
        try {
          browser.notifications.create(`milydat-replace-failed-${tab.id}`, {
            type: "basic",
            iconUrl: browser.runtime.getURL("icons/milydat.svg"),
            title: t("notifPartialTitle"),
            message: t("notifPartialMessage"),
          });
        } catch (_) {}
      }
    }

    const original = allAttachments.map(att => ({
      name: att.name || "adjunto",
      contentType: att.contentType || "application/octet-stream",
      partName: att.partName,
      size: att.size || 0,
      isTnef: tnefAttachments.includes(att),
    }));

    const extracted = [];
    let integrityWarning = false;
    for (const attachment of tnefAttachments) {
      try {
        const file = await messenger.messages.getAttachmentFile(messageHeader.id, attachment.partName);
        const buffer = await file.arrayBuffer();
        const bytes = new Uint8Array(buffer);
        const decoded = decodeTNEF(bytes);
        if (!decoded.length) {
          integrityWarning = true;
          // Partial recovery is offered only for manual downloads; never auto-save.
          extracted.push(...recoverCompleteTNEFPrefix(bytes));
        } else {
          extracted.push(...decoded);
        }
      } catch (err) {
        integrityWarning = true;
        console.error(`[Milydat] Error decodificando "${attachment.name}":`, err);
        await logWarn("manual-decode-entry-failed", {
          tab: describeTab(tab),
          message: describeMessage(messageHeader),
          attachmentName: attachment.name,
          partName: attachment.partName,
          error: serializeError(err),
        });
      }
    }

    if (extracted.length === 0) {
      await logWarn("manual-decode-empty-result", {
        tab: describeTab(tab),
        message: describeMessage(messageHeader),
      });
    }

    tabState.set(tab.id, {
      messageId: messageHeader.id,
      original,
      extracted,
      integrityWarning,
    });
    if (extracted.length === 0) return;

    if (!settings.autoSave && settings.showNotif) {
      try {
        browser.notifications.create(`milydat-converted-${tab.id}`, {
          type: "basic",
          iconUrl: browser.runtime.getURL("icons/milydat.svg"),
          title: t("notifReadyTitle"),
          message: extracted.length === 1
            ? t("notifReadySingle", [extracted[0].name])
            : t("notifReadyMany", [String(extracted.length)]),
        });
      } catch (_) {}
    }

    if (settings.autoSave && !integrityWarning) {
      await saveAllToDisk(tab.id);
    }
  } catch (err) {
    await logError("display-handler-unhandled-error", {
      tab: describeTab(tab),
      message: describeMessage(message),
      error: serializeError(err),
    });
  } finally {
    if (lockedFingerprint) processingFingerprints.delete(lockedFingerprint);
    processingMessageIds.delete(message.id);
    processingTabIds.delete(tab.id);
  }
});

browser.runtime.onMessage.addListener((msg, sender) => {
  switch (msg.action) {
    case "getState": {
      const state = tabState.get(msg.tabId);
      if (!state) {
        return Promise.resolve({ hasTnef: false, original: [], extracted: [], savedRegistry: {} });
      }

      return getSavedForTab(msg.tabId).then(savedRegistry => ({
        hasTnef: true,
        original: state.original,
        extracted: state.extracted,
        savedRegistry,
        integrityWarning: !!state.integrityWarning,
      }));
    }

    case "getFiles": {
      const state = tabState.get(msg.tabId);
      return Promise.resolve({ files: state ? state.extracted : [] });
    }

    case "hasTnef":
      return Promise.resolve({ hasTnef: tabState.has(msg.tabId) });

    case "getExtractedFile": {
      const tabId = msg.tabId != null ? Number(msg.tabId) : (sender.tab ? sender.tab.id : null);
      const index = msg.index;
      const state = tabId != null ? tabState.get(tabId) : null;
      const file = state && state.extracted[index];
      if (!file) {
        return Promise.resolve({ ok: false, error: "Archivo no encontrado" });
      }
      return Promise.resolve({ ok: true, file });
    }

    case "saveFile": {
      const tabId = msg.tabId != null ? msg.tabId : (sender.tab ? sender.tab.id : null);
      const index = msg.index !== undefined ? msg.index : msg.fileIndex;
      const state = tabId != null ? tabState.get(tabId) : null;
      const file = state && state.extracted[index];

      if (!file) {
        return Promise.resolve({ ok: false, error: "Indice invalido" });
      }

      return getSettings()
        .then(settings => downloadFile(file, settings.saveSubfolder))
        .then(() => {
          if (state.messageId) {
            return markSaved(state.messageId, file.name, file.size).then(() => ({ ok: true }));
          }
          return { ok: true };
        })
        .catch(err => ({ ok: false, error: err.message }));
    }

    case "saveAll":
      return saveAllToDisk(msg.tabId)
        .then(result => ({ ok: true, saved: result.saved, skipped: result.skipped }))
        .catch(err => ({ ok: false, error: err.message }));

    case "getLogSummary":
      return getLogSummary()
        .then(result => ({ ok: true, ...result }))
        .catch(err => ({ ok: false, error: err.message }));

    case "exportLogs":
      return exportLogsToDisk()
        .then(() => ({ ok: true }))
        .catch(err => ({ ok: false, error: err.message }));

    case "clearLogs":
      return clearLogs()
        .then(() => ({ ok: true }))
        .catch(err => ({ ok: false, error: err.message }));

    case "openPreview": {
      const tabId = msg.tabId != null ? msg.tabId : (sender.tab ? sender.tab.id : null);
      const index = msg.index !== undefined ? msg.index : msg.fileIndex;
      const state = tabId != null ? tabState.get(tabId) : null;
      const file = state && state.extracted[index];

      if (!file) {
        return Promise.resolve({ ok: false, error: t("errorInvalidIndex") });
      }

      return openPreview(tabId, index)
        .then(() => ({ ok: true }))
        .catch(err => ({ ok: false, error: err.message }));
    }

    case "saveOriginal": {
      const state = tabState.get(msg.tabId);
      const orig = state && state.original[msg.index];
      if (!orig) {
        return Promise.resolve({ ok: false, error: t("errorAttachmentNotFound") });
      }

      return getSettings().then(async settings => {
        const safeName = orig.name.replace(/[/\\?%*:|"<>]/g, "_");
        const filename = settings.saveSubfolder ? `${settings.saveSubfolder}/${safeName}` : safeName;
        try {
          await browser.downloads.download({ url: msg.dataUrl, filename, saveAs: false });
          return { ok: true };
        } catch (err) {
          return { ok: false, error: err.message };
        }
      });
    }

    default:
      return undefined;
  }
});

logInfo("background-start", {
  version: browser.runtime.getManifest().version,
});
