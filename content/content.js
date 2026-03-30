(() => {
  let active = false;
  let overlays = [];
  let topbar = null;
  let currentMode = null; // "clipboard", "download" veya "fullpage"
  let excludedFields = new Set(); // kullanıcının çıkardığı alanlar

  // ===== Mesaj dinleyici =====
  chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
    if (msg.type === "CAPTURE_CLIPBOARD") {
      startCapture("clipboard");
      sendResponse({ ok: true });
    }
    if (msg.type === "CAPTURE_DOWNLOAD") {
      startCapture("download");
      sendResponse({ ok: true });
    }
    if (msg.type === "CAPTURE_FULLPAGE") {
      startCapture("fullpage");
      sendResponse({ ok: true });
    }
    if (msg.type === "IS_ACTIVE") {
      sendResponse({ active });
    }
  });

  // ===== Capture başlat =====
  function startCapture(mode) {
    if (active) deactivate();
    active = true;
    currentMode = mode;
    excludedFields.clear();
    document.body.classList.add("pc-capture-active");

    if (mode === "fullpage") {
      scanTextBlocks();
    } else {
      scanAndOverlay();
    }
    createTopbar();
  }

  function deactivate() {
    active = false;
    currentMode = null;
    excludedFields.clear();
    document.body.classList.remove("pc-capture-active");
    removeOverlays();
    removeTopbar();
  }

  // ===== Sayfadaki tüm metin bloklarını bul (fullpage modu) =====
  function findTextBlocks() {
    const blocks = [];
    const blockTags = new Set([
      "P", "H1", "H2", "H3", "H4", "H5", "H6",
      "LI", "TD", "TH", "BLOCKQUOTE", "PRE", "CAPTION", "FIGCAPTION",
      "DT", "DD", "LABEL", "LEGEND",
      "A", "SPAN", "STRONG", "EM", "B", "I", "SMALL", "BUTTON",
      "SUMMARY", "DETAILS",
    ]);

    const skipTags = new Set(["SCRIPT", "STYLE", "NOSCRIPT", "SVG", "IFRAME", "TEMPLATE"]);

    function walk(node) {
      if (node.nodeType === Node.ELEMENT_NODE) {
        if (skipTags.has(node.tagName)) return;
        // PanelCopier'in kendi elementlerini atla
        if (node.classList && (
          node.classList.contains("pc-topbar") ||
          node.classList.contains("pc-toast") ||
          node.classList.contains("pc-field-overlay")
        )) return;

        const style = window.getComputedStyle(node);
        if (style.display === "none" || style.visibility === "hidden") return;

        if (blockTags.has(node.tagName)) {
          const text = node.innerText || node.textContent || "";
          const trimmed = text.trim();
          if (trimmed.length > 0) {
            const rect = node.getBoundingClientRect();
            if (rect.width > 0 && rect.height > 0) {
              blocks.push({ element: node, text: trimmed, tag: node.tagName });
              return; // Alt elementlere girme, zaten içeriği aldık
            }
          }
        }

        // Block tag değilse çocuklarına bak
        for (const child of node.children) {
          walk(child);
        }
      }
    }

    walk(document.body);

    // Tekrar eden metinleri filtrele (parent-child duplicates)
    const seen = new Set();
    return blocks.filter((b) => {
      const key = b.text.slice(0, 100);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }

  function getBlockLabel(block) {
    const tagLabels = {
      H1: "Başlık 1", H2: "Başlık 2", H3: "Başlık 3",
      H4: "Başlık 4", H5: "Başlık 5", H6: "Başlık 6",
      P: "Paragraf", LI: "Liste", A: "Bağlantı",
      BUTTON: "Buton", LABEL: "Etiket", SPAN: "Metin",
      TD: "Tablo Hücresi", TH: "Tablo Başlığı",
      BLOCKQUOTE: "Alıntı", PRE: "Kod", CAPTION: "Açıklama",
      STRONG: "Kalın", EM: "Vurgu", B: "Kalın", I: "İtalik",
      SMALL: "Küçük", DT: "Tanım", DD: "Açıklama",
      SUMMARY: "Özet", FIGCAPTION: "Figür Açıklama", LEGEND: "Açıklama",
    };
    const prefix = tagLabels[block.tag] || "Metin";
    const preview = block.text.slice(0, 25);
    return `${prefix}: ${preview}${block.text.length > 25 ? "..." : ""}`;
  }

  function scanTextBlocks() {
    removeOverlays();
    const blocks = findTextBlocks();

    blocks.forEach((block, index) => {
      const rect = block.element.getBoundingClientRect();

      const overlay = document.createElement("div");
      overlay.className = "pc-field-overlay pc-included pc-block-overlay";
      overlay.dataset.pcIndex = index;
      Object.assign(overlay.style, {
        position: "absolute",
        top: rect.top + window.scrollY + "px",
        left: rect.left + window.scrollX + "px",
        width: rect.width + "px",
        height: rect.height + "px",
      });

      // Label
      const label = document.createElement("span");
      label.className = "pc-field-label";
      label.textContent = getBlockLabel(block);
      overlay.appendChild(label);

      // Toggle butonu
      const toggle = document.createElement("button");
      toggle.className = "pc-toggle-btn pc-on";
      toggle.innerHTML = checkSvg();
      toggle.title = "Kopyalamadan çıkar";

      toggle.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (excludedFields.has(index)) {
          excludedFields.delete(index);
          overlay.classList.remove("pc-excluded");
          overlay.classList.add("pc-included");
          toggle.classList.remove("pc-off");
          toggle.classList.add("pc-on");
          toggle.innerHTML = checkSvg();
          toggle.title = "Kopyalamadan çıkar";
        } else {
          excludedFields.add(index);
          overlay.classList.remove("pc-included");
          overlay.classList.add("pc-excluded");
          toggle.classList.remove("pc-on");
          toggle.classList.add("pc-off");
          toggle.innerHTML = crossSvg();
          toggle.title = "Kopyalamaya dahil et";
        }
        updateCount();
      });

      overlay.appendChild(toggle);

      // Tek kopyalama butonu
      const copyBtn = document.createElement("button");
      copyBtn.className = "pc-copy-btn";
      copyBtn.innerHTML = copySvg();
      copyBtn.title = "Bu metni kopyala";

      copyBtn.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        navigator.clipboard.writeText(block.text).then(() => {
          copyBtn.classList.add("pc-copied");
          copyBtn.innerHTML = checkSvg();
          setTimeout(() => {
            copyBtn.classList.remove("pc-copied");
            copyBtn.innerHTML = copySvg();
          }, 1200);
        });
      });

      overlay.appendChild(copyBtn);

      document.body.appendChild(overlay);
      overlays.push({ overlay, field: block.element, index, textBlock: block });
    });
  }

  // ===== Sayfadaki text field'ları bul =====
  function findTextFields() {
    const selectors = [
      'input[type="text"]',
      'input[type="email"]',
      'input[type="password"]',
      'input[type="search"]',
      'input[type="tel"]',
      'input[type="url"]',
      'input[type="number"]',
      'input:not([type])',
      "textarea",
      "select",
      "[contenteditable=true]",
      '[contenteditable=""]',
      '[role="textbox"]',
    ];

    const elements = document.querySelectorAll(selectors.join(","));
    return Array.from(elements).filter((el) => {
      const rect = el.getBoundingClientRect();
      const style = window.getComputedStyle(el);
      return (
        rect.width > 0 &&
        rect.height > 0 &&
        style.display !== "none" &&
        style.visibility !== "hidden"
      );
    });
  }

  // ===== Field için başlık üret =====
  function getFieldLabel(el) {
    if (el.id) {
      const label = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (label) return label.textContent.trim().slice(0, 40);
    }
    const parentLabel = el.closest("label");
    if (parentLabel) {
      const clone = parentLabel.cloneNode(true);
      clone.querySelectorAll("input,textarea,select").forEach((c) => c.remove());
      const text = clone.textContent.trim();
      if (text) return text.slice(0, 40);
    }
    if (el.placeholder) return el.placeholder.slice(0, 40);
    if (el.getAttribute("aria-label"))
      return el.getAttribute("aria-label").slice(0, 40);
    if (el.name) return el.name.replace(/[_\-\[\]]/g, " ").trim().slice(0, 40);
    return el.getAttribute("type") || el.tagName.toLowerCase();
  }

  // ===== Field değerini al =====
  function getFieldValue(el) {
    if (el.tagName === "SELECT") {
      const opt = el.options[el.selectedIndex];
      return opt ? opt.textContent.trim() : "";
    }
    if (
      el.getAttribute("contenteditable") !== null ||
      el.getAttribute("role") === "textbox"
    ) {
      return el.innerText || el.textContent || "";
    }
    return el.value || "";
  }

  // ===== Overlay'leri oluştur =====
  function scanAndOverlay() {
    removeOverlays();
    const fields = findTextFields();

    fields.forEach((field, index) => {
      const rect = field.getBoundingClientRect();

      const overlay = document.createElement("div");
      overlay.className = "pc-field-overlay pc-included";
      overlay.dataset.pcIndex = index;
      Object.assign(overlay.style, {
        position: "absolute",
        top: rect.top + window.scrollY + "px",
        left: rect.left + window.scrollX + "px",
        width: rect.width + "px",
        height: rect.height + "px",
      });

      // Label (sol alt)
      const label = document.createElement("span");
      label.className = "pc-field-label";
      label.textContent = getFieldLabel(field);
      overlay.appendChild(label);

      // Toggle butonu (sol üst köşe) — dahil/hariç
      const toggle = document.createElement("button");
      toggle.className = "pc-toggle-btn pc-on";
      toggle.innerHTML = checkSvg();
      toggle.title = "Kopyalamadan çıkar";

      toggle.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();

        if (excludedFields.has(index)) {
          // Geri dahil et
          excludedFields.delete(index);
          overlay.classList.remove("pc-excluded");
          overlay.classList.add("pc-included");
          toggle.classList.remove("pc-off");
          toggle.classList.add("pc-on");
          toggle.innerHTML = checkSvg();
          toggle.title = "Kopyalamadan çıkar";
        } else {
          // Çıkar
          excludedFields.add(index);
          overlay.classList.remove("pc-included");
          overlay.classList.add("pc-excluded");
          toggle.classList.remove("pc-on");
          toggle.classList.add("pc-off");
          toggle.innerHTML = crossSvg();
          toggle.title = "Kopyalamaya dahil et";
        }
        updateCount();
      });

      overlay.appendChild(toggle);

      // Tek kopyalama butonu (sağ üst) — sadece clipboard modunda
      if (currentMode === "clipboard") {
        const copyBtn = document.createElement("button");
        copyBtn.className = "pc-copy-btn";
        copyBtn.innerHTML = copySvg();
        copyBtn.title = "Bu alanı kopyala";

        copyBtn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const text = `${getFieldLabel(field)}: ${getFieldValue(field)}`;
          navigator.clipboard.writeText(text).then(() => {
            copyBtn.classList.add("pc-copied");
            copyBtn.innerHTML = checkSvg();
            setTimeout(() => {
              copyBtn.classList.remove("pc-copied");
              copyBtn.innerHTML = copySvg();
            }, 1200);
          });
        });

        overlay.appendChild(copyBtn);
      }

      document.body.appendChild(overlay);
      overlays.push({ overlay, field, index });
    });
  }

  function removeOverlays() {
    overlays.forEach(({ overlay }) => overlay.remove());
    overlays = [];
  }

  // ===== SVG helpers =====
  function copySvg() {
    return `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
      <rect x="9" y="9" width="13" height="13" rx="2"/>
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
    </svg>`;
  }

  function checkSvg() {
    return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <polyline points="20 6 9 17 4 12"/>
    </svg>`;
  }

  function crossSvg() {
    return `<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">
      <line x1="18" y1="6" x2="6" y2="18"/>
      <line x1="6" y1="6" x2="18" y2="18"/>
    </svg>`;
  }

  // ===== Topbar =====
  function createTopbar() {
    removeTopbar();

    topbar = document.createElement("div");
    topbar.className = "pc-topbar";

    const total = overlays.length;
    const selected = total - excludedFields.size;

    const modeLabels = { clipboard: "Pano", download: "Dosya", fullpage: "Tüm Sayfa" };
    const btnLabels = { clipboard: "Panoya Kopyala", download: "Dosya Olarak İndir", fullpage: "Tüm Metni Kopyala" };

    topbar.innerHTML = `
      <span class="pc-topbar-title">PanelCopier</span>
      <div class="pc-divider"></div>
      <span class="pc-topbar-mode">${modeLabels[currentMode]}</span>
      <div class="pc-divider"></div>
      <span class="pc-field-count"><strong>${selected}</strong> / ${total} ${currentMode === "fullpage" ? "blok" : "alan"}</span>
      <div class="pc-divider"></div>
      <button class="pc-btn-capture-all">${btnLabels[currentMode]}</button>
      <button class="pc-btn-cancel">✕</button>
    `;

    topbar.querySelector(".pc-btn-capture-all").addEventListener("click", () => {
      if (currentMode === "clipboard") {
        captureToClipboard();
      } else if (currentMode === "download") {
        captureToFile();
      } else {
        captureFullpage();
      }
    });

    topbar.querySelector(".pc-btn-cancel").addEventListener("click", () => {
      deactivate();
    });

    document.body.appendChild(topbar);
  }

  function removeTopbar() {
    if (topbar) {
      topbar.remove();
      topbar = null;
    }
  }

  function updateCount() {
    if (!topbar) return;
    const total = overlays.length;
    const selected = total - excludedFields.size;
    const countEl = topbar.querySelector(".pc-field-count");
    if (countEl) countEl.innerHTML = `<strong>${selected}</strong> / ${total} ${currentMode === "fullpage" ? "blok" : "alan"}`;
  }

  // ===== Seçili alanları topla =====
  function getSelectedItems() {
    return overlays
      .filter(({ index }) => !excludedFields.has(index))
      .map(({ field, textBlock }) => {
        if (currentMode === "fullpage" && textBlock) {
          return {
            label: getBlockLabel(textBlock),
            value: textBlock.text,
          };
        }
        return {
          label: getFieldLabel(field),
          value: getFieldValue(field),
        };
      });
  }

  // ===== Panoyu Kopyala =====
  function captureToClipboard() {
    const items = getSelectedItems();
    if (items.length === 0) {
      showToast("Kopyalanacak alan seçilmedi");
      return;
    }

    const text = items.map((i) => `${i.label}: ${i.value}`).join("\n");
    navigator.clipboard.writeText(text);

    saveCapture(items, "clipboard");
    showToast(`${items.length} alan panoya kopyalandı`);
    deactivate();
  }

  // ===== Tüm Sayfa Metni Kopyala =====
  function captureFullpage() {
    const items = getSelectedItems();
    if (items.length === 0) {
      showToast("Kopyalanacak metin seçilmedi");
      return;
    }

    const text = items.map((i) => i.value).join("\n\n");
    navigator.clipboard.writeText(text);

    saveCapture(items, "fullpage");
    showToast(`${items.length} metin bloğu panoya kopyalandı`);
    deactivate();
  }

  // ===== Dosya Olarak İndir =====
  function captureToFile() {
    const items = getSelectedItems();
    if (items.length === 0) {
      showToast("Kopyalanacak alan seçilmedi");
      return;
    }

    const pageTitle = document.title || window.location.hostname;
    const now = new Date();
    const dateStr = now.toLocaleString("tr-TR");

    let fileContent = `PanelCopier - İçerik Kopyası\n`;
    fileContent += `${"=".repeat(40)}\n`;
    fileContent += `Sayfa: ${pageTitle}\n`;
    fileContent += `URL: ${window.location.href}\n`;
    fileContent += `Tarih: ${dateStr}\n`;
    fileContent += `Alan Sayısı: ${items.length}\n`;
    fileContent += `${"=".repeat(40)}\n\n`;

    items.forEach((item, i) => {
      fileContent += `[${i + 1}] ${item.label}\n`;
      fileContent += `    ${item.value || "(boş)"}\n\n`;
    });

    const blob = new Blob([fileContent], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;

    const safeName = pageTitle.replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ\s-]/g, "").trim().slice(0, 40);
    const timestamp = now.toISOString().slice(0, 10);
    a.download = `PanelCopier_${safeName}_${timestamp}.txt`;

    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);

    saveCapture(items, "download");
    showToast(`${items.length} alan .txt olarak indirildi`);
    deactivate();
  }

  // ===== Kaydet =====
  function saveCapture(items, mode) {
    const capture = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      url: window.location.href,
      title: document.title || window.location.hostname,
      mode: mode,
      items: items,
      timestamp: new Date().toISOString(),
    };
    chrome.runtime.sendMessage({ type: "SAVE_CAPTURE", data: capture });
  }

  // ===== Toast =====
  function showToast(text) {
    const existing = document.querySelector(".pc-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.className = "pc-toast";
    toast.textContent = text;
    document.body.appendChild(toast);
    setTimeout(() => toast.remove(), 2500);
  }

  // ===== Scroll/resize =====
  let resizeTimer;
  function repositionOverlays() {
    overlays.forEach(({ overlay, field }) => {
      const rect = field.getBoundingClientRect();
      overlay.style.top = rect.top + window.scrollY + "px";
      overlay.style.left = rect.left + window.scrollX + "px";
      overlay.style.width = rect.width + "px";
      overlay.style.height = rect.height + "px";
    });
  }

  window.addEventListener("scroll", () => {
    if (active) repositionOverlays();
  }, true);

  window.addEventListener("resize", () => {
    if (active) {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (currentMode === "fullpage") {
          scanTextBlocks();
        } else {
          scanAndOverlay();
        }
        createTopbar();
      }, 200);
    }
  });
})();
