const clipboardBtn = document.getElementById("clipboardBtn");
const contentBtn = document.getElementById("contentBtn");
const fullpageBtn = document.getElementById("fullpageBtn");
const notesList = document.getElementById("notesList");
const noteCount = document.getElementById("noteCount");
const tabs = document.querySelectorAll(".tab");
const panels = {
  clipboard: document.getElementById("panelClipboard"),
  content: document.getElementById("panelContent"),
  fullpage: document.getElementById("panelFullpage"),
};

let expandedNoteId = null;

// ===== Tab/Panel geçişi + son seçimi hatırla =====
async function setActivePanel(panelName) {
  tabs.forEach((t) => t.classList.toggle("active", t.dataset.panel === panelName));
  Object.entries(panels).forEach(([key, el]) =>
    el.classList.toggle("active", key === panelName)
  );
  await chrome.storage.local.set({ lastPanel: panelName });
}

// Son paneli yükle
chrome.storage.local.get(["lastPanel"], (result) => {
  const last = result.lastPanel || "clipboard";
  setActivePanel(last);
});

tabs.forEach((tab) => {
  tab.addEventListener("click", () => setActivePanel(tab.dataset.panel));
});

// ===== Yardımcı: content script'i hazırla =====
async function ensureContentScript(tabId) {
  try {
    await chrome.tabs.sendMessage(tabId, { type: "IS_ACTIVE" });
  } catch {
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content/content.js"],
    });
    await chrome.scripting.insertCSS({
      target: { tabId },
      files: ["content/content.css"],
    });
    await new Promise((r) => setTimeout(r, 100));
  }
}

// ===== Panoyu Kopyala — highlight + clipboard =====
clipboardBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: "CAPTURE_CLIPBOARD" });
  window.close();
});

// ===== İçeriği Kopyala — tümünü yakala + .txt indir =====
contentBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: "CAPTURE_DOWNLOAD" });
  window.close();
});

// ===== Tüm Sayfa — sayfadaki tüm görünür metni yakala =====
fullpageBtn.addEventListener("click", async () => {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab) return;

  await ensureContentScript(tab.id);
  await chrome.tabs.sendMessage(tab.id, { type: "CAPTURE_FULLPAGE" });
  window.close();
});

// ===== Notları yükle =====
async function loadNotes() {
  const response = await chrome.runtime.sendMessage({ type: "GET_CAPTURES" });
  const captures = response.captures || [];

  noteCount.textContent = captures.length;

  if (captures.length === 0) {
    notesList.innerHTML = '<div class="empty-state">Henüz kayıt yok</div>';
    return;
  }

  notesList.innerHTML = captures
    .map(
      (capture, index) => `
    <div class="note-card" data-index="${index}" data-id="${capture.id}">
      <div class="note-title">${escapeHtml(capture.title)}</div>
      <div class="note-meta">
        <span>${formatDate(capture.timestamp)} · ${capture.items.length} alan</span>
        <span class="note-type-badge ${capture.mode}">${capture.mode === "download" ? "Dosya" : capture.mode === "fullpage" ? "Sayfa" : "Pano"}</span>
        <div class="note-actions">
          <button class="copy-btn" title="Kopyala">📋</button>
          <button class="delete-btn" title="Sil">🗑</button>
        </div>
      </div>
      ${expandedNoteId === capture.id ? renderDetail(capture) : ""}
    </div>
  `
    )
    .join("");

  notesList.querySelectorAll(".note-card").forEach((card) => {
    const index = parseInt(card.dataset.index);
    const id = card.dataset.id;

    card.addEventListener("click", (e) => {
      if (e.target.closest(".note-actions")) return;
      expandedNoteId = expandedNoteId === id ? null : id;
      loadNotes();
    });

    card.querySelector(".copy-btn").addEventListener("click", (e) => {
      e.stopPropagation();
      const capture = captures[index];
      const text = capture.items
        .map((item) => `${item.label}: ${item.value}`)
        .join("\n");
      navigator.clipboard.writeText(text);
      const btn = e.currentTarget;
      btn.textContent = "✅";
      setTimeout(() => (btn.textContent = "📋"), 1000);
    });

    card.querySelector(".delete-btn").addEventListener("click", async (e) => {
      e.stopPropagation();
      await chrome.runtime.sendMessage({ type: "DELETE_CAPTURE", index });
      loadNotes();
    });
  });
}

function renderDetail(capture) {
  const items = capture.items
    .map(
      (item) => `
    <div class="detail-item">
      <span class="detail-label">${escapeHtml(item.label)}</span>
      <span class="detail-value">${escapeHtml(item.value || "(boş)")}</span>
    </div>
  `
    )
    .join("");
  return `<div class="note-detail">${items}</div>`;
}

function formatDate(iso) {
  const d = new Date(iso);
  const diff = Date.now() - d;
  if (diff < 60000) return "Az önce";
  if (diff < 3600000) return `${Math.floor(diff / 60000)}dk önce`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}sa önce`;
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "short" });
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

loadNotes();
