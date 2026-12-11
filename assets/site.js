// ygo project page: download links, header state, tabs, screenshot zoom, reveal on scroll.
// Everything here is an enhancement: without it the page reads the same.
(() => {
  const root = document.documentElement;
  const text = root.dataset;

  // Points the download buttons at the latest release's installer; the release page stays the fallback.
  fetch("https://api.github.com/repos/Amot98/ygo-collection-manager/releases/latest")
    .then((response) => (response.ok ? response.json() : Promise.reject(response.status)))
    .then((release) => {
      const installer = release.assets.find((asset) => asset.name.endsWith("-setup.exe"));
      if (installer) for (const link of document.querySelectorAll("[data-download]")) link.href = installer.browser_download_url;
      const version = release.tag_name.replace(/^v/, "");
      for (const el of document.querySelectorAll("[data-version]")) el.textContent = text.versionLabel.replace("{v}", version);
    })
    .catch(() => {});

  // The header gains a background once the page scrolls.
  const nav = document.querySelector(".nav");
  const onScroll = () => nav.classList.toggle("scrolled", window.scrollY > 8);
  onScroll();
  window.addEventListener("scroll", onScroll, { passive: true });

  // Tabs (WAI-ARIA pattern: arrows, Home, End).
  for (const list of document.querySelectorAll("[role=tablist]")) {
    const tabs = [...list.querySelectorAll("[role=tab]")];
    const select = (tab, focus) => {
      for (const other of tabs) {
        const selected = other === tab;
        other.setAttribute("aria-selected", String(selected));
        other.tabIndex = selected ? 0 : -1;
        const panel = document.getElementById(other.getAttribute("aria-controls"));
        panel.hidden = !selected;
        if (selected) {
          panel.classList.remove("enter");
          void panel.offsetWidth;
          panel.classList.add("enter");
        }
      }
      if (focus) tab.focus();
      tab.scrollIntoView({ block: "nearest", inline: "nearest" });
    };
    list.addEventListener("click", (event) => {
      const tab = event.target.closest("[role=tab]");
      if (tab) select(tab, false);
    });
    list.addEventListener("keydown", (event) => {
      const at = tabs.indexOf(document.activeElement);
      const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: tabs.length - 1 }[event.key];
      if (next === undefined || at < 0) return;
      event.preventDefault();
      select(tabs[(next + tabs.length) % tabs.length], true);
    });
  }

  // A screenshot opens full size.
  const dialog = document.querySelector(".lightbox");
  const big = dialog.querySelector("img");
  for (const button of document.querySelectorAll(".zoom")) {
    button.addEventListener("click", () => {
      const img = button.querySelector("img");
      big.src = img.currentSrc || img.src;
      big.alt = img.alt;
      dialog.showModal();
    });
  }
  dialog.querySelector("button").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", (event) => {
    if (event.target === dialog) dialog.close();
  });

  // Sections fade in as they come into view.
  if ("IntersectionObserver" in window) {
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          entry.target.classList.add("in");
          observer.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -10% 0px", threshold: 0.08 },
    );
    for (const el of document.querySelectorAll(".reveal")) observer.observe(el);
  } else {
    for (const el of document.querySelectorAll(".reveal")) el.classList.add("in");
  }
})();
