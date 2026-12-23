"use strict";

const t = (window.LookOutI18n && window.LookOutI18n.t) || ((key, substitutions) => browser.i18n.getMessage(key, substitutions) || key);

function formatSize(bytes) {
  if (!bytes) {
    return "";
  }
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function base64ToBytes(dataBase64) {
  const binary = atob(dataBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToText(bytes) {
  try {
    return new TextDecoder("utf-8", { fatal: false }).decode(bytes);
  } catch (_) {
    let text = "";
    for (const byte of bytes) {
      text += String.fromCharCode(byte);
    }
    return text;
  }
}

function renderMessage(message) {
  const panel = document.getElementById("panel");
  const wrapper = document.createElement("div");
  wrapper.className = "center";
  wrapper.textContent = message;
  panel.replaceChildren(wrapper);
}

function renderPreview(file) {
  const panel = document.getElementById("panel");
  const bytes = base64ToBytes(file.dataBase64);
  const blob = new Blob([bytes], { type: file.contentType || "application/octet-stream" });
  const blobUrl = URL.createObjectURL(blob);

  window.addEventListener("beforeunload", () => {
    URL.revokeObjectURL(blobUrl);
  }, { once: true });

  if ((file.contentType || "").startsWith("image/")) {
    const img = document.createElement("img");
    img.src = blobUrl;
    img.alt = file.name;
    panel.replaceChildren(img);
    return;
  }

  if (file.contentType === "application/pdf") {
    const object = document.createElement("object");
    object.data = blobUrl;
    object.type = "application/pdf";
    panel.replaceChildren(object);
    return;
  }

  if (file.contentType === "text/html") {
    const frame = document.createElement("iframe");
    frame.src = blobUrl;
    frame.setAttribute("sandbox", "");
    panel.replaceChildren(frame);
    return;
  }

  if (
    (file.contentType || "").startsWith("text/") ||
    file.contentType === "application/rtf" ||
    file.contentType === "message/rfc822"
  ) {
    const pre = document.createElement("pre");
    pre.className = "text-preview";
    pre.textContent = bytesToText(bytes);
    panel.replaceChildren(pre);
    return;
  }

  renderMessage(t("previewNoPreview"));
}

async function init() {
  if (window.LookOutI18n && window.LookOutI18n.localizeDocument) {
    window.LookOutI18n.localizeDocument();
  }

  const params = new URLSearchParams(window.location.search);
  const tabId = Number(params.get("tabId"));
  const index = Number(params.get("index"));

  document.getElementById("btn-close").addEventListener("click", () => window.close());
  document.getElementById("btn-download").addEventListener("click", async () => {
    const result = await browser.runtime.sendMessage({ action: "saveFile", tabId, index });
    if (!result || !result.ok) {
      renderMessage(result && result.error ? result.error : t("previewSaveError"));
    }
  });

  if (!Number.isInteger(tabId) || !Number.isInteger(index)) {
    renderMessage(t("previewInvalidTarget"));
    return;
  }

  const response = await browser.runtime.sendMessage({ action: "getExtractedFile", tabId, index });
  if (!response || !response.ok || !response.file) {
    renderMessage(response && response.error ? response.error : t("previewNoLongerAvailable"));
    return;
  }

  const file = response.file;
  document.getElementById("file-name").textContent = file.name;
  document.getElementById("file-meta").textContent = [formatSize(file.size), file.contentType || t("previewFileUnknown")].filter(Boolean).join(" · ");
  renderPreview(file);
}

document.addEventListener("DOMContentLoaded", init);
