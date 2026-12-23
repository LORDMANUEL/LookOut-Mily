"use strict";

const t = (window.LookOutI18n && window.LookOutI18n.t) || ((key, substitutions) => browser.i18n.getMessage(key, substitutions) || key);

const MIME_ICONS = {
  "application/pdf": "📄",
  "application/msword": "📝",
  "application/vnd.ms-excel": "📊",
  "application/vnd.ms-powerpoint": "📊",
  "application/vnd.openxmlformats": "📝",
  "application/zip": "🗜",
  "application/x-zip-compressed": "🗜",
  "application/ms-tnef": "📦",
  "text/plain": "📃",
  "text/html": "🌐",
  "text/calendar": "📅",
  "text/x-vcard": "👤",
  "application/rtf": "📝",
  "image/": "🖼",
  "audio/": "🔊",
  "video/": "🎬",
};

function getIcon(contentType) {
  if (!contentType) {
    return "📎";
  }
  for (const [prefix, icon] of Object.entries(MIME_ICONS)) {
    if (contentType.startsWith(prefix)) {
      return icon;
    }
  }
  return "📎";
}

function formatSize(bytes) {
  if (bytes == null) return "";
  if (bytes === 0) return "0 B";
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

async function getTabId() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  if (!tabs.length) {
    throw new Error("Sin pestaña activa");
  }
  return tabs[0].id;
}

async function fileToDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

function setButtonState(button, text, className, disabled = true) {
  button.textContent = text;
  if (className) {
    button.classList.add(className);
  }
  button.disabled = disabled;
}

function bindAsyncAction(button, work, labels) {
  button.addEventListener("click", async () => {
    const previous = button.textContent;
    button.disabled = true;
    button.textContent = labels.pending;

    try {
      await work();
      setButtonState(button, labels.done, "done");
    } catch (err) {
      console.error("[LookOut popup] Error:", err);
      button.textContent = labels.error || `✖ ${previous}`;
      button.classList.add("err");
      button.disabled = false;
    }
  });
}

function createActionButton(className, text, title) {
  const button = document.createElement("button");
  button.className = className;
  button.textContent = text;
  button.title = title;
  return button;
}

function makeFileItem({ name, contentType, size, isTnef, isSaved, onOpen, onSave }) {
  const li = document.createElement("li");

  const icon = document.createElement("span");
  icon.className = "file-icon";
  icon.textContent = getIcon(contentType);

  const info = document.createElement("div");
  info.className = "file-info";

  const nameEl = document.createElement("div");
  nameEl.className = "file-name";
  nameEl.title = name;
  nameEl.textContent = name;

  if (isTnef) {
    const badge = document.createElement("span");
    badge.className = "badge-tnef";
    badge.textContent = t("popupBadgeTnef");
    nameEl.appendChild(badge);
  }

  const meta = document.createElement("div");
  meta.className = "file-meta";
  meta.textContent = [formatSize(size), contentType || t("popupFileUnknown")].filter(Boolean).join(" · ");

  info.appendChild(nameEl);
  info.appendChild(meta);

  li.appendChild(icon);
  li.appendChild(info);

  if (onOpen) {
    const openBtn = createActionButton("btn-open", t("popupButtonOpen"), `${t("popupButtonOpenTitle")} ${name}`);
    bindAsyncAction(openBtn, onOpen, {
      pending: t("popupPendingShort"),
      done: t("popupDoneOpen"),
      error: t("popupErrorShort"),
    });
    li.appendChild(openBtn);
  }

  const saveBtn = createActionButton("btn-dl", isSaved ? t("popupButtonSaved") : t("popupButtonSave"), `${t("popupButtonSaveTitle")} ${name}`);
  if (isSaved) {
    saveBtn.classList.add("done");
    saveBtn.disabled = true;
  } else if (onSave) {
    bindAsyncAction(saveBtn, onSave, {
      pending: t("popupPendingShort"),
      done: t("popupDoneSave"),
      error: t("popupErrorShort"),
    });
  }
  li.appendChild(saveBtn);

  return li;
}

async function init() {
  if (window.LookOutI18n && window.LookOutI18n.localizeDocument) {
    window.LookOutI18n.localizeDocument();
  }

  const statusEl = document.getElementById("status");
  const extractedSec = document.getElementById("extracted-section");
  const originalSec = document.getElementById("original-section");
  const extractedList = document.getElementById("extracted-list");
  const originalList = document.getElementById("original-list");
  const btnAll = document.getElementById("btn-save-all");
  const divider = document.getElementById("divider");
  const optsLink = document.getElementById("opts-link");

  optsLink.addEventListener("click", event => {
    event.preventDefault();
    browser.runtime.openOptionsPage();
  });

  let tabId;
  try {
    tabId = await getTabId();
  } catch (err) {
    statusEl.textContent = t("popupStatusNoTab");
    statusEl.className = "lm-status error";
    return;
  }

  let state;
  try {
    state = await browser.runtime.sendMessage({ action: "getState", tabId });
  } catch (err) {
    statusEl.textContent = t("popupStatusCommError", [err.message]);
    statusEl.className = "lm-status error";
    return;
  }

  if (!state || !state.hasTnef) {
    statusEl.textContent = t("popupStatusNoTnef");
    statusEl.className = "lm-status empty";
    return;
  }

  statusEl.hidden = false;
  statusEl.className = state.integrityWarning ? "lm-status warning" : "lm-status success";
  statusEl.textContent = state.integrityWarning
    ? (state.extracted.length ? t("popupPartialRecovery", [String(state.extracted.length)]) : t("popupIntegrityWarning"))
    : t("popupRecoveredCount", [String(state.extracted.length)]);

  if (state.extracted && state.extracted.length > 0) {
    extractedSec.hidden = false;

    bindAsyncAction(btnAll, async () => {
      const result = await browser.runtime.sendMessage({ action: "saveAll", tabId });
      if (!result || !result.ok) {
        throw new Error(result && result.error || t("errorSaveFailed"));
      }

      extractedList.querySelectorAll(".btn-dl").forEach(button => {
        button.textContent = t("popupDoneSave");
        button.classList.add("done");
        button.disabled = true;
      });
    }, {
      pending: t("popupSaveAllPending"),
      done: t("popupSaveAllDone"),
      error: t("popupErrorShort"),
    });

    state.extracted.forEach((file, index) => {
      const key = `${file.name}_${file.size}`;
      const alreadySaved = state.savedRegistry && state.savedRegistry[key];
      const item = makeFileItem({
        name: file.name,
        contentType: file.contentType,
        size: file.size,
        isSaved: alreadySaved,
        onOpen: () => browser.runtime.sendMessage({ action: "openPreview", tabId, index })
          .then(result => {
            if (!result || !result.ok) {
              throw new Error(result && result.error || t("errorOpenFailed"));
            }
          }),
        onSave: () => browser.runtime.sendMessage({ action: "saveFile", tabId, index })
          .then(result => {
            if (!result || !result.ok) {
              throw new Error(result && result.error || t("errorSaveFailed"));
            }
          }),
      });
      extractedList.appendChild(item);
    });
  }

  if (state.original && state.original.length > 0) {
    divider.hidden = false;
    originalSec.hidden = false;

    for (const [index, orig] of state.original.entries()) {
      const key = `${orig.name}_${orig.size}`;
      const alreadySaved = state.savedRegistry && state.savedRegistry[key];

      const item = makeFileItem({
        name: orig.name,
        contentType: orig.contentType,
        size: orig.size,
        isTnef: orig.isTnef,
        isSaved: alreadySaved,
        onSave: async () => {
          const displayedMsg = await messenger.messageDisplay.getDisplayedMessage(tabId);
          if (!displayedMsg) {
            throw new Error(t("errorNoActiveMessage"));
          }

          const file = await messenger.messages.getAttachmentFile(displayedMsg.id, orig.partName);
          const dataUrl = await fileToDataUrl(file);
          const result = await browser.runtime.sendMessage({
            action: "saveOriginal",
            tabId,
            index,
            dataUrl,
          });

          if (!result || !result.ok) {
            throw new Error(result && result.error || t("errorSaveOriginalFailed"));
          }
        },
      });

      originalList.appendChild(item);
    }
  }
}

document.addEventListener("DOMContentLoaded", init);
