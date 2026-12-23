"use strict";

(function (global) {
  function t(messageName, substitutions) {
    try {
      return browser.i18n.getMessage(messageName, substitutions) || messageName;
    } catch (_) {
      return messageName;
    }
  }

  function localizeDocument(root = document) {
    const titleKey = document.documentElement.getAttribute("data-i18n-document-title");
    if (titleKey) {
      document.title = t(titleKey);
    }

    root.querySelectorAll("[data-i18n]").forEach(node => {
      node.textContent = t(node.getAttribute("data-i18n"));
    });

    root.querySelectorAll("[data-i18n-placeholder]").forEach(node => {
      node.setAttribute("placeholder", t(node.getAttribute("data-i18n-placeholder")));
    });

    root.querySelectorAll("[data-i18n-title]").forEach(node => {
      node.setAttribute("title", t(node.getAttribute("data-i18n-title")));
    });
  }

  global.LookOutI18n = { t, localizeDocument };
})(this);
