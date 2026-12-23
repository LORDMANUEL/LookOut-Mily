"use strict";

const t = (window.LookOutI18n && window.LookOutI18n.t) || ((key, substitutions) => browser.i18n.getMessage(key, substitutions) || key);

const DEFAULTS = {
  autoConvert:   true,
  autoSave:      false,
  showNotif:     true,
  saveSubfolder: "",
  replaceOriginal: false,
  enableLogs: true,
};

async function load() {
  const s = await browser.storage.local.get(DEFAULTS);
  document.getElementById("autoConvert").checked   = !!s.autoConvert;
  document.getElementById("autoSave").checked      = !!s.autoSave;
  document.getElementById("showNotif").checked     = !!s.showNotif;
  document.getElementById("saveSubfolder").value   = s.saveSubfolder || "";
  document.getElementById("replaceOriginal").checked = !!s.replaceOriginal;
  document.getElementById("enableLogs").checked = s.enableLogs !== false;
}

async function refreshLogStatus() {
  const status = document.getElementById("logs-status");
  status.textContent = t("optionsLogsLoading");

  try {
    const result = await browser.runtime.sendMessage({ action: "getLogSummary" });
    if (!result || !result.ok) {
      throw new Error(result && result.error || "No se pudo consultar el estado");
    }

    if (!result.count) {
      status.textContent = t("optionsLogsEmpty");
      return;
    }

    status.textContent = result.latest
      ? t("optionsLogsSummaryLatest", [String(result.count), result.latest.event, result.latest.at])
      : t("optionsLogsSummary", [String(result.count)]);
  } catch (error) {
    status.textContent = t("optionsLogsReadError", [error.message]);
  }
}

document.addEventListener("DOMContentLoaded", async () => {
  if (window.LookOutI18n && window.LookOutI18n.localizeDocument) {
    window.LookOutI18n.localizeDocument();
  }

  await load();
  const feedback = document.getElementById("saved-msg");
  const save = document.getElementById("btn-save");
  save.disabled = true;
  for (const input of document.querySelectorAll(".lm-content input")) {
    input.addEventListener("input", () => {
      save.disabled = false;
      feedback.textContent = t("optionsUnsaved");
      feedback.dataset.state = "dirty";
    });
  }
  feedback.textContent = t("optionsSaved");
  await refreshLogStatus();

  document.getElementById("btn-save").addEventListener("click", async () => {
    const settings = {
      autoConvert:   document.getElementById("autoConvert").checked,
      autoSave:      document.getElementById("autoSave").checked,
      showNotif:     document.getElementById("showNotif").checked,
      saveSubfolder: document.getElementById("saveSubfolder").value.trim(),
      replaceOriginal: document.getElementById("replaceOriginal").checked,
      enableLogs: document.getElementById("enableLogs").checked,
    };
    save.disabled = true;
    try {
      await browser.storage.local.set(settings);
      feedback.textContent = t("optionsSaved");
      feedback.dataset.state = "saved";
    } catch (error) {
      save.disabled = false;
      feedback.textContent = t("optionsSaveFailed");
      feedback.dataset.state = "dirty";
      return;
    }

    await refreshLogStatus();
  });

  document.getElementById("btn-export-logs").addEventListener("click", async () => {
    try {
      const result = await browser.runtime.sendMessage({ action: "exportLogs" });
      if (!result || !result.ok) {
        throw new Error(result && result.error || t("optionsExportLogsErrorGeneric"));
      }
      document.getElementById("logs-status").textContent = t("optionsExportLogsSuccess");
      await refreshLogStatus();
    } catch (error) {
      document.getElementById("logs-status").textContent = t("optionsExportLogsError", [error.message]);
    }
  });

  document.getElementById("btn-clear-logs").addEventListener("click", async () => {
    try {
      const result = await browser.runtime.sendMessage({ action: "clearLogs" });
      if (!result || !result.ok) {
        throw new Error(result && result.error || t("optionsClearLogsErrorGeneric"));
      }
      document.getElementById("logs-status").textContent = t("optionsClearLogsSuccess");
      await refreshLogStatus();
    } catch (error) {
      document.getElementById("logs-status").textContent = t("optionsClearLogsError", [error.message]);
    }
  });
});
