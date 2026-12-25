/* hlix.ai Open-Source Blood Stack — Shared Interactive UX */
(function () {
  // Install tabs
  document.querySelectorAll("[data-install-tabs]").forEach((wrap) => {
    const tabs = wrap.querySelectorAll(".install-tab");
    const cmdText = wrap.querySelector("[data-install-cmd]");
    const copyBtn = wrap.querySelector("[data-copy-install]");
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        tabs.forEach((t) => t.classList.remove("active"));
        tab.classList.add("active");
        const cmd = tab.getAttribute("data-cmd") || "";
        if (cmdText) cmdText.textContent = cmd;
        if (copyBtn) copyBtn.setAttribute("data-copy-text", cmd);
      });
    });
  });

  // Code tabs
  document.querySelectorAll("[data-code-shell]").forEach((shell) => {
    const tabs = shell.querySelectorAll(".code-tab");
    const panes = shell.querySelectorAll(".code-pane");
    const copyBtn = shell.querySelector("[data-copy-code]");
    tabs.forEach((tab) => {
      tab.addEventListener("click", () => {
        const id = tab.getAttribute("data-tab");
        tabs.forEach((t) => t.classList.toggle("active", t === tab));
        panes.forEach((p) => p.classList.toggle("active", p.getAttribute("data-pane") === id));
        const activePane = shell.querySelector('.code-pane[data-pane="' + id + '"] pre');
        if (copyBtn && activePane) {
          copyBtn.setAttribute("data-copy-text", activePane.textContent || "");
        }
      });
    });
    const firstPane = shell.querySelector(".code-pane.active pre");
    if (copyBtn && firstPane) {
      copyBtn.setAttribute("data-copy-text", firstPane.textContent || "");
    }
  });

  // Copy buttons
  document.querySelectorAll("[data-copy-text]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const text = btn.getAttribute("data-copy-text") || "";
      try {
        await navigator.clipboard.writeText(text);
        const orig = btn.innerHTML;
        btn.classList.add("copied");
        btn.textContent = "Copied ✓";
        setTimeout(() => {
          btn.classList.remove("copied");
          btn.innerHTML = orig;
        }, 1600);
      } catch {
        // Fallback
        const ta = document.createElement("textarea");
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
    });
  });

  // Animated horizontal benchmark bars
  const bars = document.querySelectorAll(".bar-fill[data-width]");
  if ("IntersectionObserver" in window && bars.length) {
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            const el = entry.target;
            el.style.width = el.getAttribute("data-width") || "0%";
            obs.unobserve(el);
          }
        });
      },
      { threshold: 0.15 }
    );
    bars.forEach((b) => obs.observe(b));
  } else {
    bars.forEach((b) => {
      b.style.width = b.getAttribute("data-width") || "0%";
    });
  }
})();
