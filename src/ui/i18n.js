// Applies the current language to the child's tab: text direction and the fixed labels.
// (The Test tab stays English on purpose: it is for developers.)

import { events } from "../events.js";
import { getLanguage, t } from "../language.js";

export function initLanguage() {
  function apply() {
    const language = getLanguage();
    const child = document.getElementById("panel-child");
    child.lang = language.lang;
    child.dir = language.dir;
    document.getElementById("tab-child").textContent = t("tabChild");
    for (const element of child.querySelectorAll("[data-i18n]")) {
      element.textContent = t(element.dataset.i18n);
    }
    for (const element of child.querySelectorAll("[data-i18n-aria]")) {
      element.setAttribute("aria-label", t(element.dataset.i18nAria));
    }
  }
  events.on("language", apply);
  apply();
}
