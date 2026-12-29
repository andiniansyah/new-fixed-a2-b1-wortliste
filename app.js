// ============================================================================
// Goethe A2–B2 Wortliste — Modular Application Logic
// ============================================================================
const APP_DATA_VERSION = "2026-12-29-r4";
const DATA_BASE_URL = new URL("data/", document.baseURI);

const STORAGE_STATUS_KEY = "goethe_a2b2_status_v2";
const LEGACY_MASTERED_KEY = "goethe_a2b1_mastered_v1";
const CUSTOM_VOCAB_KEY = "goethe_a2b1_custom_vocab_v1";
const HISTORY_KEY = "goethe_a2b2_quiz_history_v1";
const MISTAKES_KEY = "goethe_a2b2_mistakes_v1";
const TOPIC_STATS_KEY = "goethe_a2b2_topic_stats_v1";

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, ch => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[ch]));
}

function normalizeAnswer(value) {
  return String(value || "").toLocaleLowerCase("de-DE").trim()
    .replace(/[.,!?;:]/g, "").replace(/\s+/g, " ");
}

function shuffle(arr) {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function showToast(msg) {
  const t = document.getElementById("toast");
  if (!t) return;
  t.textContent = msg;
  t.classList.remove("opacity-0");
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.add("opacity-0"), 2000);
}

function speakDE(text, e) {
  if (e) e.stopPropagation();
  if (!("speechSynthesis" in window)) {
    showToast("Browser tidak mendukung audio TTS");
    return;
  }
  window.speechSynthesis.cancel();
  const utter = new SpeechSynthesisUtterance(text);
  utter.lang = "de-DE";
  utter.rate = 0.92;
  window.speechSynthesis.speak(utter);
}

async function loadAppJSON(filename, optional = false) {
  const url = new URL(`${filename}?v=${APP_DATA_VERSION}`, DATA_BASE_URL);
  const response = await fetch(url, { cache: "no-store" });
  if (!response.ok) {
    if (optional && response.status === 404) return [];
    throw new Error(`Gagal memuat ${filename}: HTTP ${response.status} dari ${url.pathname}`);
  }
  const text = await response.text();
  try { return JSON.parse(text); }
  catch (err) { throw new Error(`${filename} bukan JSON valid.`); }
}

// ============================================================================
// STATUS HAFALAN (3 Status: new | learning | mastered)
// ============================================================================
let statusMap = {};
try {
  statusMap = JSON.parse(localStorage.getItem(STORAGE_STATUS_KEY) || "{}");
  // Migrasi otomatis dari v1 (boolean mastered)
  if (!Object.keys(statusMap).length) {
    const legacy = JSON.parse(localStorage.getItem(LEGACY_MASTERED_KEY) || "[]");
    if (Array.isArray(legacy)) {
      legacy.forEach(k => { statusMap[k] = "mastered"; });
      localStorage.setItem(STORAGE_STATUS_KEY, JSON.stringify(statusMap));
    }
  }
} catch (_) { statusMap = {}; }

function getStatus(key) {
  return statusMap[key] || "new";
}
function saveStatus() {
  localStorage.setItem(STORAGE_STATUS_KEY, JSON.stringify(statusMap));
}

// ============================================================================
// STATISTIK, RIWAYAT & DAFTAR KESALAHAN
// ============================================================================
let quizHistory = [];
let persistentMistakes = [];
let topicStats = {};
try { quizHistory = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]"); } catch (_) {}
try { persistentMistakes = JSON.parse(localStorage.getItem(MISTAKES_KEY) || "[]"); } catch (_) {}
try { topicStats = JSON.parse(localStorage.getItem(TOPIC_STATS_KEY) || "{}"); } catch (_) {}

function saveAnalytics() {
  localStorage.setItem(HISTORY_KEY, JSON.stringify(quizHistory.slice(0, 50)));
  localStorage.setItem(MISTAKES_KEY, JSON.stringify(persistentMistakes));
  localStorage.setItem(TOPIC_STATS_KEY, JSON.stringify(topicStats));
}

function recordAnswerStat(q, isCorrect, userAnswer) {
  const qid = q.questionId || q.sourceId || q.prompt;
  const level = q.level || "A2";
  const topic = q.theme || q.cat || "Alltag";

  topicStats[`level:${level}`] = topicStats[`level:${level}`] || { correct: 0, total: 0 };
  topicStats[`level:${level}`].total++;
  if (isCorrect) topicStats[`level:${level}`].correct++;

  topicStats[`topic:${topic}`] = topicStats[`topic:${topic}`] || { correct: 0, total: 0 };
  topicStats[`topic:${topic}`].total++;
  if (isCorrect) topicStats[`topic:${topic}`].correct++;

  if (isCorrect) {
    persistentMistakes = persistentMistakes.filter(m => (m.questionId || m.sourceId || m.prompt) !== qid);
  } else {
    const idx = persistentMistakes.findIndex(m => (m.questionId || m.sourceId || m.prompt) === qid);
    const entry = {
      ...q,
      userAnswer,
      failedAt: new Date().toISOString()
    };
    if (idx >= 0) persistentMistakes[idx] = entry;
    else persistentMistakes.unshift(entry);
  }
  saveAnalytics();
  updateMistakeBadge();
}

function updateMistakeBadge() {
  const count = persistentMistakes.length;
  const badge = document.getElementById("mistakeBadgeCount");
  const btn = document.getElementById("retryMistakesQuickBtn");
  if (badge) badge.textContent = count;
  if (btn) btn.classList.toggle("hidden", count === 0);
}

// ============================================================================
// INIT APP
// ============================================================================
(async function init() {
  try {
    const [APP_DATA, VOCAB, PHRASES, EXTRA_QUIZ] = await Promise.all([
      loadAppJSON("content-data.json"),
      loadAppJSON("vocab.json"),
      loadAppJSON("phrases.json"),
      loadAppJSON("extra-quiz.json", true) // File baru untuk 500 soal tambahan (target 6.414)
    ]);

    function vocabKey(item) { return `v:${item.key || item.de}`; }

    // Custom vocab from localStorage
    try {
      const saved = JSON.parse(localStorage.getItem(CUSTOM_VOCAB_KEY) || "[]");
      const existing = new Set(VOCAB.map(v => String(v.de).toLowerCase()));
      saved.forEach(item => {
        if (!item?.de || existing.has(String(item.de).toLowerCase())) return;
        VOCAB.push(item);
        existing.add(String(item.de).toLowerCase());
      });
    } catch (_) {}

    function updateProgressUI() {
      const keys = [...VOCAB.map(vocabKey), ...PHRASES.map(p => `p:${p.de}`)];
      const total = keys.length;
      let mastered = 0, learning = 0;
      keys.forEach(k => {
        const st = getStatus(k);
        if (st === "mastered") mastered++;
        else if (st === "learning") learning++;
      });
      document.getElementById("masteredCount").textContent = mastered;
      document.getElementById("learningCount").textContent = learning;
      document.getElementById("totalVocabCount").textContent = total;
      document.getElementById("masteredBar").style.width = `${total ? Math.round((mastered / total) * 100) : 0}%`;
      document.getElementById("learningBar").style.width = `${total ? Math.round((learning / total) * 100) : 0}%`;
    }

    function setItemStatus(key, nextStatus) {
      if (nextStatus === "new") delete statusMap[key];
      else statusMap[key] = nextStatus;
      saveStatus();
      updateProgressUI();
      showToast(nextStatus === "mastered" ? "✓ Ditandai sudah hafal" : nextStatus === "learning" ? "◷ Ditandai sedang dipelajari" : "Ditandai belum hafal");
      renderCards();
      renderPhrases();
    }

    // Navigation Tabs
    const tabBtns = document.querySelectorAll(".tab-btn");
    const panels = document.querySelectorAll(".panel");
    function switchTab(tabName) {
      tabBtns.forEach(b => {
        const active = b.dataset.tab === tabName;
        b.classList.toggle("bg-brand-600", active);
        b.classList.toggle("text-white", active);
        b.classList.toggle("shadow-sm", active);
        b.classList.toggle("bg-slate-100", !active);
        b.classList.toggle("text-slate-600", !active);
      });
      panels.forEach(p => p.classList.toggle("hidden", p.id !== `panel-${tabName}`));
      if (tabName === "stats") renderStatsDashboard();
    }
    tabBtns.forEach(btn => btn.addEventListener("click", () => switchTab(btn.dataset.tab)));

    // Focus Mode
    let focusFiltersExpanded = false;
    function setFocusMode(enabled, filterCardId = null) {
      document.body.classList.toggle("focus-mode", !!enabled);
      ["vocabFilterCard", "phraseFilterCard", "quizFilterCard"].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.classList.toggle("is-collapsed", !!enabled && id === filterCardId && !focusFiltersExpanded);
      });
      const btn = document.getElementById("focusFiltersBtn");
      if (btn) btn.textContent = focusFiltersExpanded ? "Sembunyikan filter" : "Tampilkan filter";
    }
    document.getElementById("exitFocusBtn").addEventListener("click", () => {
      focusFiltersExpanded = false;
      setFocusMode(false);
    });
    document.getElementById("focusFiltersBtn").addEventListener("click", () => {
      focusFiltersExpanded = !focusFiltersExpanded;
      const panel = document.querySelector(".panel:not(.hidden)");
      const id = panel?.id === "panel-flashcard" ? "vocabFilterCard" : panel?.id === "panel-phrases" ? "phraseFilterCard" : "quizFilterCard";
      setFocusMode(true, id);
    });

    // Status button HTML helper
    function statusButtonsHTML(key) {
      const st = getStatus(key);
      return `
        <div class="status-group inline-flex rounded-lg border border-slate-200 overflow-hidden bg-white text-[10px] font-semibold">
          <button type="button" data-st="new" class="px-1.5 py-1 ${st === "new" ? "bg-slate-800 text-white" : "text-slate-500 hover:bg-slate-50"}" title="Belum hafal">Baru</button>
          <button type="button" data-st="learning" class="px-1.5 py-1 border-x border-slate-200 ${st === "learning" ? "bg-amber-400 text-amber-950" : "text-slate-500 hover:bg-amber-50"}" title="Sedang dipelajari">◷</button>
          <button type="button" data-st="mastered" class="px-1.5 py-1 ${st === "mastered" ? "bg-emerald-600 text-white" : "text-slate-500 hover:bg-emerald-50"}" title="Sudah hafal">✓</button>
        </div>`;
    }

    // =========================================================================
    // FLASHCARD KOSAKATA
    // =========================================================================
    let activePos = "Semua", activeLevel = "Semua", activeLetter = "Semua";
    let searchTerm = "", statusFilter = "all", visibleCount = 24;
    let vocabViewMode = "list", vocabStudyIndex = 0, vocabRandomMode = false, vocabShuffleOrder = [];
    const letters = ["Semua", ..."ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÜ"];
    const posOptions = ["Semua", ...new Set(["Verben", "Nomen", "Adjektiv", "Adverb", "Umum", "Redewendung", "Partikel", ...VOCAB.map(v => v.pos).filter(Boolean)])];
    const levelOptions = ["Semua", ...new Set(["Goethe A2", "Goethe-Zertifikat B1", "Netzwerk v4", ...VOCAB.map(v => v.tag).filter(Boolean)])];

    function renderFilterButtons(targetId, options, activeVal, onPick) {
      const bar = document.getElementById(targetId);
      bar.innerHTML = "";
      options.forEach(val => {
        const b = document.createElement("button");
        b.className = `px-3 py-1 rounded-full text-xs font-semibold border transition ${activeVal === val ? "bg-brand-50 border-brand-500 text-brand-700" : "bg-white border-slate-200 text-slate-600 hover:border-brand-400"}`;
        b.textContent = val;
        b.onclick = () => { onPick(val); visibleCount = 24; vocabStudyIndex = 0; renderFilterBars(); renderCards(); };
        bar.appendChild(b);
      });
    }
    function renderFilterBars() {
      renderFilterButtons("posFilterBar", posOptions, activePos, v => activePos = v);
      renderFilterButtons("levelFilterBar", levelOptions, activeLevel, v => activeLevel = v);
    }
    function renderLetterFilters() {
      const bar = document.getElementById("letterFilterBar");
      bar.innerHTML = "";
      letters.forEach(l => {
        const b = document.createElement("button");
        b.className = `min-w-[28px] h-7 px-1.5 rounded-lg text-[11px] font-semibold border transition ${activeLetter === l ? "bg-slate-900 border-slate-900 text-white" : "bg-white border-slate-200 text-slate-500 hover:bg-slate-50"}`;
        b.textContent = l === "Semua" ? "All" : l;
        b.onclick = () => { activeLetter = l; visibleCount = 24; vocabStudyIndex = 0; renderLetterFilters(); renderCards(); };
        bar.appendChild(b);
      });
    }

    function renderCards() {
      const q = searchTerm.trim().toLowerCase();
      let filtered = VOCAB.filter(item => {
        const st = getStatus(vocabKey(item));
        if (statusFilter !== "all" && st !== statusFilter) return false;
        if (activePos !== "Semua" && item.pos !== activePos) return false;
        if (activeLevel !== "Semua" && item.tag !== activeLevel && !(activeLevel === "Goethe-Zertifikat B1" && item.b1Level)) return false;
        if (activeLetter !== "Semua" && item.letter !== activeLetter) return false;
        return !q || [item.de, item.id, item.tip, item.ex, item.praeteritum, item.perfekt].join(" ").toLowerCase().includes(q);
      });

      if (vocabRandomMode) {
        const lookup = new Map(filtered.map(item => [vocabKey(item), item]));
        vocabShuffleOrder = vocabShuffleOrder.filter(k => lookup.has(k));
        const seen = new Set(vocabShuffleOrder);
        vocabShuffleOrder.push(...shuffle(filtered.map(vocabKey).filter(k => !seen.has(k))));
        filtered = vocabShuffleOrder.map(k => lookup.get(k)).filter(Boolean);
      }

      if (vocabStudyIndex >= filtered.length) vocabStudyIndex = Math.max(0, filtered.length - 1);
      const slice = vocabViewMode === "study" ? (filtered.length ? [filtered[vocabStudyIndex]] : []) : filtered.slice(0, visibleCount);
      document.getElementById("cardMeta").textContent = vocabViewMode === "study"
        ? `Mode latihan · ${filtered.length ? vocabStudyIndex + 1 : 0} dari ${filtered.length} kosakata`
        : `Menampilkan ${slice.length} dari ${filtered.length} kosakata`;

      const grid = document.getElementById("cardGrid");
      grid.className = vocabViewMode === "study" ? "grid grid-cols-1 max-w-2xl mx-auto gap-4" : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4";
      grid.innerHTML = "";
      document.getElementById("vocabSlideNav").classList.toggle("hidden", vocabViewMode !== "study");
      document.getElementById("vocabSlideNav").classList.toggle("flex", vocabViewMode === "study");
      document.getElementById("vocabStudyCaption").classList.toggle("hidden", vocabViewMode !== "study");
      document.getElementById("vocabSlideCount").textContent = `${filtered.length ? vocabStudyIndex + 1 : 0} / ${filtered.length}`;

      if (!slice.length) {
        grid.innerHTML = `<div class="col-span-full text-center py-10 text-slate-400 text-sm bg-white rounded-2xl border border-dashed border-slate-200">Tidak ada kosakata yang cocok.</div>`;
      }

      slice.forEach(item => {
        const key = vocabKey(item);
        const st = getStatus(key);
        const borderCls = st === "mastered" ? "border-emerald-300 ring-1 ring-emerald-200" : st === "learning" ? "border-amber-300 ring-1 ring-amber-200" : "border-slate-200";
        const verbHTML = item.pos === "Verben" && item.praeteritum && item.perfekt
          ? `<div class="rounded-xl border border-teal-200 bg-teal-50/80 p-2 text-[11px]"><div class="font-bold text-teal-900">Präteritum: ${esc(item.praeteritum)} · Perfekt: ${esc(item.perfekt)}</div>${item.auxiliary ? `<div class="text-teal-700 mt-0.5">Hilfsverb: ${esc(item.auxiliary)} · ${esc(item.verbType || "")}</div>` : ""}</div>`
          : "";
        const card = document.createElement("div");
        card.className = `perspective h-72 cursor-pointer ${vocabViewMode === "study" ? "study-slide-enter" : ""}`;
        card.innerHTML = `
          <div class="preserve-3d relative w-full h-full">
            <div class="backface-hidden absolute inset-0 bg-white border ${borderCls} rounded-2xl p-4 shadow-sm flex flex-col justify-between">
              <div class="flex items-center justify-between gap-2">
                <div class="flex gap-1 flex-wrap"><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-brand-50 text-brand-700">${esc(item.pos)}</span><span class="px-2 py-0.5 rounded-full text-[10px] bg-slate-100 text-slate-600">${esc(item.b1Level ? "B1" : item.tag)}</span></div>
                ${statusButtonsHTML(key)}
              </div>
              <div class="text-center my-auto px-2">
                <div class="text-xl font-extrabold text-slate-900">${esc(item.front || item.de)}</div>
                <button type="button" class="speak-btn mt-2 inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 hover:bg-brand-50 text-[11px] font-medium text-slate-600">🔊 Dengar</button>
              </div>
              <div class="text-center text-[11px] text-slate-400">Klik kartu untuk arti, contoh & tips</div>
            </div>
            <div class="backface-hidden rotate-y-180 absolute inset-0 bg-gradient-to-br from-blue-50 to-white border border-blue-200 rounded-2xl p-4 shadow-sm flex flex-col gap-2 overflow-y-auto card-scroll">
              <div class="flex items-center justify-between gap-2"><span class="text-xs font-bold text-brand-700">${esc(item.front || item.de)}</span>${statusButtonsHTML(key)}</div>
              <div><div class="text-[10px] font-bold uppercase text-slate-400">Arti</div><div class="text-sm font-bold text-slate-900">${esc(item.id)}</div></div>
              ${verbHTML}
              ${item.ex ? `<div class="bg-white/80 rounded-xl p-2 border border-blue-100 text-xs"><div class="italic font-medium text-slate-800">„${esc(item.ex)}“</div><div class="text-[11px] text-slate-500 mt-0.5">${esc(item.ex_id || "")}</div></div>` : ""}
              <div class="bg-amber-50 rounded-xl p-2 border border-amber-200/70 text-[11px] text-amber-950 leading-relaxed"><strong>💡 Tips:</strong> ${esc(item.tip)}</div>
            </div>
          </div>`;
        card.addEventListener("click", () => card.classList.toggle("flipped"));
        card.querySelectorAll(".status-group button").forEach(btn => {
          btn.addEventListener("click", e => { e.stopPropagation(); setItemStatus(key, btn.dataset.st); });
        });
        card.querySelector(".speak-btn").addEventListener("click", e => speakDE(item.front || item.de, e));
        grid.appendChild(card);
      });
      document.getElementById("loadMoreBtn").classList.toggle("hidden", vocabViewMode === "study" || filtered.length <= visibleCount);
    }

    document.getElementById("searchInput").addEventListener("input", e => { searchTerm = e.target.value; visibleCount = 24; vocabStudyIndex = 0; renderCards(); });
    document.getElementById("statusFilter").addEventListener("change", e => { statusFilter = e.target.value; visibleCount = 24; vocabStudyIndex = 0; renderCards(); });
    document.getElementById("loadMoreBtn").addEventListener("click", () => { visibleCount += 24; renderCards(); });
    document.getElementById("flipAllResetBtn").addEventListener("click", () => document.querySelectorAll(".perspective.flipped").forEach(c => c.classList.remove("flipped")));
    document.getElementById("clearMasteredBtn").addEventListener("click", () => { statusMap = {}; saveStatus(); updateProgressUI(); renderCards(); renderPhrases(); showToast("Status hafalan direset"); });
    document.getElementById("vocabListViewBtn").addEventListener("click", () => { vocabViewMode = "list"; setFocusMode(false); renderCards(); });
    document.getElementById("vocabStudyViewBtn").addEventListener("click", () => { vocabViewMode = "study"; setFocusMode(true, "vocabFilterCard"); renderCards(); });
    document.getElementById("vocabShuffleBtn").addEventListener("click", () => { vocabRandomMode = !vocabRandomMode; vocabShuffleOrder = []; vocabStudyIndex = 0; renderCards(); });
    document.getElementById("vocabPrevBtn").addEventListener("click", () => { vocabStudyIndex = Math.max(0, vocabStudyIndex - 1); renderCards(); });
    document.getElementById("vocabNextBtn").addEventListener("click", () => { vocabStudyIndex++; renderCards(); });

    // =========================================================================
    // PHRASES
    // =========================================================================
    let phraseSearch = "", phraseStatus = "all", phraseViewMode = "list", phraseIdx = 0, phraseRand = false;
    function renderPhrases() {
      const q = phraseSearch.trim().toLowerCase();
      let filtered = PHRASES.filter(p => {
        const st = getStatus(`p:${p.de}`);
        if (phraseStatus !== "all" && st !== phraseStatus) return false;
        return !q || [p.de, p.id, p.tip, p.ex].join(" ").toLowerCase().includes(q);
      });
      if (phraseRand) filtered = shuffle(filtered);
      if (phraseIdx >= filtered.length) phraseIdx = Math.max(0, filtered.length - 1);
      const items = phraseViewMode === "study" ? (filtered.length ? [filtered[phraseIdx]] : []) : filtered;
      document.getElementById("phraseMeta").textContent = `Menampilkan ${filtered.length} dari ${PHRASES.length} frasa`;
      const grid = document.getElementById("phraseGrid");
      grid.className = phraseViewMode === "study" ? "grid grid-cols-1 max-w-2xl mx-auto gap-4" : "grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4";
      grid.innerHTML = "";
      document.getElementById("phraseSlideNav").classList.toggle("hidden", phraseViewMode !== "study");
      document.getElementById("phraseSlideNav").classList.toggle("flex", phraseViewMode === "study");
      document.getElementById("phraseSlideCount").textContent = `${filtered.length ? phraseIdx + 1 : 0} / ${filtered.length}`;
      items.forEach(p => {
        const key = `p:${p.de}`;
        const st = getStatus(key);
        const card = document.createElement("div");
        card.className = `perspective h-64 cursor-pointer`;
        card.innerHTML = `
          <div class="preserve-3d relative w-full h-full">
            <div class="backface-hidden absolute inset-0 bg-white border ${st === "mastered" ? "border-emerald-300" : st === "learning" ? "border-amber-300" : "border-slate-200"} rounded-2xl p-4 shadow-sm flex flex-col justify-between">
              <div class="flex items-center justify-between gap-2"><span class="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-50 text-indigo-700">${esc(p.pos)}</span>${statusButtonsHTML(key)}</div>
              <div class="text-center my-auto"><div class="text-lg font-extrabold text-slate-900">${esc(p.de)}</div><button type="button" class="speak-btn mt-2 px-2.5 py-1 rounded-full bg-slate-100 text-[11px]">🔊 Dengar</button></div>
              <div class="text-center text-[11px] text-slate-400">Klik untuk arti & pola</div>
            </div>
            <div class="backface-hidden rotate-y-180 absolute inset-0 bg-gradient-to-br from-indigo-50 to-white border border-indigo-200 rounded-2xl p-4 shadow-sm flex flex-col justify-between overflow-y-auto card-scroll">
              <div class="text-sm font-bold text-indigo-900">${esc(p.id)}</div>
              <div class="bg-white rounded-xl p-2 border border-indigo-100 text-xs italic">„${esc(p.ex)}“<div class="not-italic text-[11px] text-slate-500 mt-1">${esc(p.ex_id || "")}</div></div>
              <div class="bg-amber-50 rounded-xl p-2 text-[11px] text-amber-950"><strong>💡 Pola:</strong> ${esc(p.tip)}</div>
            </div>
          </div>`;
        card.addEventListener("click", () => card.classList.toggle("flipped"));
        card.querySelectorAll(".status-group button").forEach(btn => btn.addEventListener("click", e => { e.stopPropagation(); setItemStatus(key, btn.dataset.st); }));
        card.querySelector(".speak-btn").addEventListener("click", e => speakDE(p.de, e));
        grid.appendChild(card);
      });
    }
    document.getElementById("phraseSearchInput").addEventListener("input", e => { phraseSearch = e.target.value; phraseIdx = 0; renderPhrases(); });
    document.getElementById("phraseStatusFilter").addEventListener("change", e => { phraseStatus = e.target.value; phraseIdx = 0; renderPhrases(); });
    document.getElementById("phraseListViewBtn").addEventListener("click", () => { phraseViewMode = "list"; setFocusMode(false); renderPhrases(); });
    document.getElementById("phraseStudyViewBtn").addEventListener("click", () => { phraseViewMode = "study"; setFocusMode(true, "phraseFilterCard"); renderPhrases(); });
    document.getElementById("phraseShuffleBtn").addEventListener("click", () => { phraseRand = !phraseRand; phraseIdx = 0; renderPhrases(); });
    document.getElementById("phrasePrevBtn").addEventListener("click", () => { phraseIdx = Math.max(0, phraseIdx - 1); renderPhrases(); });
    document.getElementById("phraseNextBtn").addEventListener("click", () => { phraseIdx++; renderPhrases(); });

    // =========================================================================
    // QUIZ ENGINE (Mencakup seluruh 5.914 soal lama + extra-quiz.json)
    // =========================================================================
    const GRAMMAR_EXERCISES = APP_DATA.GRAMMAR_EXERCISES || [];
    const QUIZ_BANK = APP_DATA.QUIZ_BANK || [];
    const SYNTAX_QUIZ_BANK = QUIZ_BANK.flatMap((q, i) => [
      { ...q, kind: "syntax", theme: "Tata Bahasa & Satzbau", mode: "mcq", sourceId: `syntax-${i}`, questionId: `syntax-mcq-${i}` },
      { ...q, kind: "syntax", theme: "Tata Bahasa & Satzbau", mode: "fill", sourceId: `syntax-${i}`, questionId: `syntax-fill-${i}` }
    ]);

    function makeSimpleVocabQuiz(v, i, mode) {
      const target = String(v.front || v.de || "").replace(/^(der|die|das)\s+/i, "").split(",")[0].trim();
      const ex = String(v.ex || "");
      const hasMatch = ex && ex.toLowerCase().includes(target.toLowerCase());
      const prompt = hasMatch ? ex.replace(new RegExp(target.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i"), "____") : `Im Alltag sagt man oft: „____“.`;
      const level = v.level || ((v.b1Level || v.tag === "Goethe-Zertifikat B1") ? "B1" : "A2");
      let options = [];
      if (mode === "mcq") {
        const distractors = shuffle(VOCAB.filter(x => x.key !== v.key && x.pos === v.pos)).slice(0, 3)
          .map(x => ({ value: x.key, label: String(x.front || x.de).replace(/^(der|die|das)\s+/i, "").split(",")[0].trim(), id: x.id }));
        options = shuffle([{ value: v.key, label: target, id: v.id }, ...distractors]);
      }
      return {
        kind: "vocab", mode, cat: "Kosakata", level, theme: v.pos || "Umum",
        questionId: `word-${mode}-${i}`, prompt, promptId: v.ex_id || v.id,
        answer: target, answerValue: mode === "mcq" ? v.key : undefined, answerId: v.id,
        options, explainId: `${v.tip || ""} (${v.id})`
      };
    }

    const ALL_QUIZ_BANK = [
      ...GRAMMAR_EXERCISES.map((q, i) => ({ ...q, questionId: q.questionId || `gram-${i}`, theme: q.theme || "Tata Bahasa & Satzbau" })),
      ...SYNTAX_QUIZ_BANK,
      ...VOCAB.map((v, i) => makeSimpleVocabQuiz(v, i, "mcq")),
      ...VOCAB.map((v, i) => makeSimpleVocabQuiz(v, i, "fill")),
      ...(APP_DATA.MULTI_GAP_QUIZ_BANK || []),
      ...(APP_DATA.READING_COMPREHENSION_MULTI_GAP_BANK || []),
      ...(APP_DATA.ADDITIONAL_READING_COMPREHENSION_BANK || []),
      ...(APP_DATA.B1_VOCAB_CONTEXT_MULTI_GAP_BANK || []),
      ...(APP_DATA.B1_WORDGROUP_CONTEXT_MULTI_GAP_BANK || []),
      ...(Array.isArray(EXTRA_QUIZ) ? EXTRA_QUIZ : [])
    ];

    let quizItems = [], qIdx = 0, score = 0, answered = false, currentMistakes = [], currentSessionLabel = "Latihan";

    function visiblePool() {
      const cat = document.getElementById("quizCat").value;
      const type = document.getElementById("quizType").value;
      const level = document.getElementById("quizLevel").value;
      const theme = document.getElementById("quizTheme").value;
      return ALL_QUIZ_BANK.filter(q => {
        const catOK = cat === "Semua" || (cat === "Kosakata" && q.kind === "vocab") || (cat === "Satzbau" && (q.kind === "syntax" || q.cat === "Satzbau")) || q.cat === cat || q.source === cat;
        const levelOK = level === "all" || q.level === level;
        const typeOK = type === "mixed" || q.mode === type;
        const themeOK = theme === "all" || q.theme === theme;
        return catOK && levelOK && typeOK && themeOK;
      });
    }

    function updateQuizBankStats() {
      const pool = visiblePool();
      const el = document.getElementById("quizBankStats");
      if (el) el.textContent = `Tersedia ${pool.length.toLocaleString("id-ID")} soal sesuai filter (total bank aktif: ${ALL_QUIZ_BANK.length.toLocaleString("id-ID")} soal).`;
    }

    function initQuizThemes() {
      const sel = document.getElementById("quizTheme");
      const themes = [...new Set(ALL_QUIZ_BANK.map(q => q.theme).filter(Boolean))].sort();
      sel.innerHTML = `<option value="all">Semua tema</option>` + themes.map(t => `<option value="${esc(t)}">${esc(t)}</option>`).join("");
    }

    function startQuiz(customItems = null, label = null) {
      const pool = customItems || visiblePool();
      if (!pool.length) {
        document.getElementById("quizContainer").innerHTML = `<div class="text-center py-8 text-slate-500">Belum ada soal untuk filter ini.</div>`;
        return;
      }
      const countChoice = document.getElementById("quizCount").value;
      const picked = customItems ? shuffle(pool) : (countChoice === "all" ? shuffle(pool) : shuffle(pool).slice(0, parseInt(countChoice, 10) || 20));
      quizItems = picked.map(q => ({ ...q, shuffledOpts: q.options ? shuffle(q.options) : [] }));
      qIdx = 0; score = 0; currentMistakes = [];
      currentSessionLabel = label || `${document.getElementById("quizCat").value} (${document.getElementById("quizLevel").value})`;
      renderQuiz();
    }

    function renderQuiz() {
      const box = document.getElementById("quizContainer");
      if (qIdx >= quizItems.length) {
        const pct = quizItems.length ? Math.round((score / quizItems.length) * 100) : 0;
        quizHistory.unshift({
          date: new Date().toLocaleString("id-ID"),
          label: currentSessionLabel,
          score,
          total: quizItems.length,
          pct
        });
        saveAnalytics();
        box.innerHTML = `
          <div class="text-center py-6">
            <div class="inline-flex items-center justify-center w-16 h-16 rounded-full bg-brand-50 text-brand-600 text-2xl font-extrabold mb-3">${pct}%</div>
            <h3 class="text-xl font-extrabold text-slate-900">Übung abgeschlossen!</h3>
            <p class="text-sm text-slate-500 mt-1">Skor: <strong>${score}</strong> / <strong>${quizItems.length}</strong> (${currentMistakes.length} salah)</p>
            <div class="flex flex-wrap justify-center gap-2 mt-5">
              <button id="retryQuizBtn" class="px-5 py-2.5 bg-brand-600 text-white font-semibold rounded-xl text-sm">Latihan Lagi</button>
              ${currentMistakes.length ? `<button id="retryWrongSessionBtn" class="px-5 py-2.5 bg-red-600 text-white font-semibold rounded-xl text-sm">Ulangi ${currentMistakes.length} Soal Salah</button>` : ""}
            </div>
          </div>`;
        document.getElementById("retryQuizBtn").onclick = () => startQuiz();
        document.getElementById("retryWrongSessionBtn")?.addEventListener("click", () => startQuiz(currentMistakes, "Ulangi Kesalahan"));
        return;
      }

      const q = quizItems[qIdx];
      answered = false;
      const pct = Math.round(((qIdx + 1) / quizItems.length) * 100);
      box.innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold text-slate-500 mb-2">
          <div class="flex gap-1.5"><span class="px-2 py-0.5 rounded-full bg-brand-50 text-brand-700">${esc(q.theme || q.cat)}</span><span class="px-2 py-0.5 rounded-full bg-slate-100">${esc(q.level || "A2")}</span></div>
          <span>Soal ${qIdx + 1}/${quizItems.length} · Skor: <strong>${score}</strong></span>
        </div>
        <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden mb-5"><div class="h-full bg-brand-600" style="width:${pct}%"></div></div>
        <p class="text-base sm:text-lg font-bold text-slate-900 leading-relaxed mb-5">${esc(q.prompt)}</p>
        <div id="answerArea"></div>
        <div id="feedbackArea" class="hidden mt-4 p-4 rounded-xl border text-sm"></div>
        <div class="flex justify-end mt-5"><button id="nextQuestionBtn" class="hidden px-5 py-2.5 bg-slate-900 text-white font-semibold rounded-xl text-sm">Lanjut →</button></div>`;

      const area = document.getElementById("answerArea");
      const fb = document.getElementById("feedbackArea");
      const nextBtn = document.getElementById("nextQuestionBtn");

      function finish(ok, userAns) {
        if (answered) return;
        answered = true;
        if (ok) score++; else currentMistakes.push(q);
        recordAnswerStat(q, ok, userAns);
        const ansStr = q.answer || (q.gaps || []).map(g => g.answer).join(" / ");
        fb.classList.remove("hidden");
        fb.className = `mt-4 p-4 rounded-xl border text-sm ${ok ? "bg-emerald-50 border-emerald-200 text-emerald-950" : "bg-red-50 border-red-200 text-red-950"}`;
        fb.innerHTML = `<div class="font-bold mb-1">${ok ? "✓ Benar!" : `✗ Kurang tepat. Jawaban: „${esc(ansStr)}“`}</div>
          ${q.promptId ? `<div class="text-xs mt-1 text-slate-700"><strong>Terjemahan:</strong> ${esc(q.promptId)}</div>` : ""}
          <div class="text-xs mt-2 text-slate-800 leading-relaxed">${esc(q.explainId || q.explain || "")}</div>`;
        nextBtn.classList.remove("hidden");
      }

      if (q.mode === "mcq") {
        const grid = document.createElement("div");
        grid.className = "grid grid-cols-1 sm:grid-cols-2 gap-2.5";
        q.shuffledOpts.forEach(opt => {
          const label = typeof opt === "object" ? opt.label : opt;
          const val = typeof opt === "object" ? opt.value : opt;
          const btn = document.createElement("button");
          btn.className = "w-full text-left px-4 py-3 rounded-xl border border-slate-200 bg-white hover:border-brand-500 text-sm font-semibold";
          btn.textContent = label;
          btn.onclick = () => {
            const ok = q.answerValue ? val === q.answerValue : normalizeAnswer(val) === normalizeAnswer(q.answer);
            finish(ok, label);
          };
          grid.appendChild(btn);
        });
        area.appendChild(grid);
      } else {
        area.innerHTML = `<div class="flex gap-2"><input id="fillInput" type="text" class="flex-1 px-4 py-2.5 border border-slate-300 rounded-xl text-sm" placeholder="Ketik jawaban..." /><button id="checkFillBtn" class="px-5 py-2.5 bg-brand-600 text-white rounded-xl text-sm font-semibold">Periksa</button></div>`;
        const inp = document.getElementById("fillInput");
        document.getElementById("checkFillBtn").onclick = () => finish(normalizeAnswer(inp.value) === normalizeAnswer(q.answer), inp.value.trim());
        inp.addEventListener("keydown", e => { if (e.key === "Enter") finish(normalizeAnswer(inp.value) === normalizeAnswer(q.answer), inp.value.trim()); });
      }
      nextBtn.onclick = () => { qIdx++; renderQuiz(); };
    }

    document.getElementById("startQuizBtn").addEventListener("click", () => { setFocusMode(true, "quizFilterCard"); startQuiz(); });
    document.getElementById("retryMistakesQuickBtn").addEventListener("click", () => { setFocusMode(true, "quizFilterCard"); startQuiz(persistentMistakes, "Ulangi Kesalahan"); });
    ["quizCat", "quizTheme", "quizType", "quizLevel", "quizCount"].forEach(id => document.getElementById(id).addEventListener("change", updateQuizBankStats));

    // =========================================================================
    // STATISTIK & DAFTAR KESALAHAN
    // =========================================================================
    function renderStatsDashboard() {
      const totalSessions = quizHistory.length;
      const totalAnswered = quizHistory.reduce((s, h) => s + h.total, 0);
      const totalCorrect = quizHistory.reduce((s, h) => s + h.score, 0);
      const avgAcc = totalAnswered ? Math.round((totalCorrect / totalAnswered) * 100) : 0;

      document.getElementById("statsSummaryCards").innerHTML = [
        { label: "Total Sesi", val: totalSessions },
        { label: "Soal Dijawab", val: totalAnswered },
        { label: "Akurasi Rata-rata", val: `${avgAcc}%` },
        { label: "Perlu Diulang", val: persistentMistakes.length }
      ].map(c => `<div class="bg-white border border-slate-200 rounded-2xl p-4 shadow-sm"><div class="text-xs text-slate-500 font-semibold">${c.label}</div><div class="text-2xl font-extrabold text-slate-900 mt-1">${c.val}</div></div>`).join("");

      const renderBars = (containerId, prefix) => {
        const entries = Object.entries(topicStats).filter(([k]) => k.startsWith(prefix));
        const el = document.getElementById(containerId);
        if (!entries.length) { el.innerHTML = `<p class="text-xs text-slate-400">Belum ada data latihan.</p>`; return; }
        el.innerHTML = entries.map(([k, v]) => {
          const pct = v.total ? Math.round((v.correct / v.total) * 100) : 0;
          return `<div><div class="flex justify-between text-xs mb-1"><span class="font-semibold text-slate-700">${esc(k.replace(prefix, ""))}</span><span>${pct}% (${v.correct}/${v.total})</span></div><div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden"><div class="h-full ${pct >= 75 ? "bg-emerald-500" : pct >= 50 ? "bg-amber-400" : "bg-red-400"}" style="width:${pct}%"></div></div></div>`;
        }).join("");
      };
      renderBars("statsByLevel", "level:");
      renderBars("statsByTopic", "topic:");

      const ml = document.getElementById("mistakeListContainer");
      ml.innerHTML = persistentMistakes.length
        ? persistentMistakes.slice(0, 30).map(m => `<div class="rounded-xl bg-red-50/70 border border-red-100 p-3 text-xs"><div class="font-bold text-slate-900">${esc(m.prompt)}</div><div class="text-slate-600 mt-1">Jawabanmu: <strong>${esc(m.userAnswer || "-")}</strong> · Benar: <strong class="text-emerald-700">${esc(m.answer || (m.gaps || []).map(g => g.answer).join(" / "))}</strong></div></div>`).join("")
        : `<p class="text-xs text-slate-400">Tidak ada kesalahan tersimpan. Hebat!</p>`;

      const hc = document.getElementById("quizHistoryContainer");
      hc.innerHTML = quizHistory.length
        ? `<table class="w-full text-xs text-left"><thead><tr class="border-b text-slate-500"><th class="py-2">Waktu</th><th class="py-2">Materi</th><th class="py-2">Skor</th><th class="py-2">Akurasi</th></tr></thead><tbody class="divide-y divide-slate-100">${quizHistory.map(h => `<tr><td class="py-2 text-slate-500">${esc(h.date)}</td><td class="py-2 font-medium">${esc(h.label)}</td><td class="py-2">${h.score}/${h.total}</td><td class="py-2 font-bold">${h.pct}%</td></tr>`).join("")}</tbody></table>`
        : `<p class="text-xs text-slate-400">Belum ada riwayat sesi.</p>`;
    }

    document.getElementById("practiceAllMistakesBtn").addEventListener("click", () => {
      if (!persistentMistakes.length) { showToast("Belum ada soal salah"); return; }
      switchTab("quiz"); setFocusMode(true, "quizFilterCard"); startQuiz(persistentMistakes, "Ulangi Kesalahan");
    });
    document.getElementById("clearMistakesBtn").addEventListener("click", () => { persistentMistakes = []; saveAnalytics(); updateMistakeBadge(); renderStatsDashboard(); showToast("Daftar kesalahan dibersihkan"); });
    document.getElementById("clearHistoryBtn").addEventListener("click", () => { quizHistory = []; saveAnalytics(); renderStatsDashboard(); showToast("Riwayat dihapus"); });

    // Import Modal
    const importModal = document.getElementById("importModal");
    document.getElementById("importModalBtn").addEventListener("click", () => importModal.classList.remove("hidden"));
    document.getElementById("closeImportModal").addEventListener("click", () => importModal.classList.add("hidden"));
    document.getElementById("cancelImportBtn").addEventListener("click", () => importModal.classList.add("hidden"));

    // Boot
    updateProgressUI();
    updateMistakeBadge();
    renderFilterBars();
    renderLetterFilters();
    renderCards();
    renderPhrases();
    initQuizThemes();
    updateQuizBankStats();
    startQuiz();
  } catch (err) {
    console.error(err);
    document.querySelector("main")?.prepend(Object.assign(document.createElement("div"), {
      className: "p-4 mb-4 rounded-xl bg-red-50 border border-red-200 text-red-800 text-sm",
      innerHTML: `<strong>Gagal memuat data:</strong> ${esc(err.message)}`
    }));
  }
})();