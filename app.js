/* ============================================================
   SankalpPrep — Unified Frontend Application Engine
   Cloud-synced via FastAPI (/api/*) with offline localStorage fallback
   ============================================================ */
(function () {
  "use strict";

  const D = window.SANKALP_DATA;
  const STATE_KEY = "sankalpprep_state_v1";
  let API_ONLINE = false;

  const defaultState = {
    lang: "en",
    theme: "light",
    fontScale: 1,
    primaryExam: "UPSC",
    selectedExams: ["UPSC", "APPSC"],
    examDate: "2027-05-23",
    bookmarks: [],
    savedJobs: [],
    notes: {},
    dailyTasksDone: {},
    syllabusStatus: {}, // "subject|exam" => "Not Started" | "Learning" | "Completed" | "Needs Revision"
    mistakes: [], // { questionId, picked, timestamp, mastered }
    quizHistory: [], // { date, exam, score, total, accuracy, negDeducted }
    flashcardState: {}, // id => { interval, ease, due }
    mainsDrafts: {},
    streak: 7,
  };

  let state = loadLocalState();
  let currentView = "home";
  let caTab = "feed";
  let jobsTab = "jobs";
  let studyTab = "chapters";
  let practiceTab = "simulator";
  let aiTab = "chat";
  let aiChatHistory = [
    {
      role: "ai",
      text: "Welcome to SankalpPrep AI Tutor. Pick an exam mode (UPSC, SSC, Banking, State PSC, Railway) and ask any concept doubt, request MCQs, or switch to Mains Answer Writing for instant rubric feedback.",
    },
  ];

  // Active Mock Test Simulator state
  let sim = {
    active: false,
    examId: "UPSC",
    questions: [],
    answers: {},
    marked: {},
    idx: 0,
    remainingSec: 600,
    timerId: null,
    finished: false,
    result: null,
  };

  // Admin local cache (hydrated from /api/admin/* if server is up)
  let adminData = {
    sources: [
      { id: "src-pib", name: "Press Information Bureau (PIB)", source_type: "Government", fetch_interval_min: 15, status: "active", items_today: 18, error_count: 0, last_fetch: "Just now" },
      { id: "src-rbi", name: "Reserve Bank of India (RBI)", source_type: "Regulatory", fetch_interval_min: 30, status: "active", items_today: 7, error_count: 0, last_fetch: "12m ago" },
      { id: "src-prs", name: "PRS Legislative Research", source_type: "Policy", fetch_interval_min: 60, status: "active", items_today: 4, error_count: 0, last_fetch: "24m ago" },
      { id: "src-isro", name: "ISRO Press Releases", source_type: "Science", fetch_interval_min: 60, status: "active", items_today: 2, error_count: 0, last_fetch: "35m ago" },
      { id: "src-appsc", name: "APPSC / TGPSC State Feeds", source_type: "State PSC", fetch_interval_min: 60, status: "warning", items_today: 0, error_count: 2, last_fetch: "1h ago" },
      { id: "src-hindu", name: "The Hindu (Editorial RSS)", source_type: "Newspaper", fetch_interval_min: 30, status: "active", items_today: 24, error_count: 0, last_fetch: "5m ago" },
    ],
    queue: [
      { id: "q-101", headline: "Cabinet approves National Green Hydrogen Mission Phase-II incentives", source: "PIB", category: "Environment & Energy", exams: "UPSC,SSC,RBI,APPSC", stage: "quality_review", quality: "verified" },
      { id: "q-102", headline: "RBI issues revised Digital Lending transparency norms for NBFCs", source: "RBI", category: "Economy & Banking", exams: "IBPS,SBI,RBI,UPSC", stage: "content_generated", quality: "multi_source" },
      { id: "q-103", headline: "ISRO completes hot test of next-gen semi-cryogenic propulsion stage", source: "ISRO", category: "Science & Tech", exams: "UPSC,SSC,RRB,CDS", stage: "ai_analyzed", quality: "verified" },
      { id: "q-104", headline: "AP & Telangana review interstate river telemetry sharing protocol", source: "State PSC", category: "State Affairs", exams: "APPSC,TGPSC,UPSC", stage: "collected", quality: "conflicting" },
    ],
    reports: [],
    audit: [{ actor: "Scheduler", action: "Initial health check completed", target: "All active feeds", created_at: "Today" }],
  };

  // Flashcard session
  let fcIdx = 0;
  let fcFlipped = false;

  // ---------- Helpers ----------
  function esc(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  function t(key) {
    return (D.i18n[state.lang] && D.i18n[state.lang][key]) || D.i18n.en[key] || key;
  }

  function artTitle(a) {
    if (state.lang === "hi" && a.titleHi) return a.titleHi;
    if (state.lang === "te" && a.titleTe) return a.titleTe;
    return a.title;
  }

  function artSummary(a) {
    if (state.lang === "hi" && a.summaryHi) return a.summaryHi;
    if (state.lang === "te" && a.summaryTe) return a.summaryTe;
    return a.summary;
  }

  function getExam(id) {
    return D.exams.find((e) => e.id === id) || D.exams[0];
  }

  function totalTaxonomyCount() {
    return D.taxonomy.reduce((sum, g) => sum + g.items.length, 0);
  }

  function loadLocalState() {
    try {
      const raw = localStorage.getItem(STATE_KEY);
      if (raw) return { ...defaultState, ...JSON.parse(raw) };
    } catch (_) {}
    return { ...defaultState };
  }

  let syncTimer = null;
  function saveState() {
    try {
      localStorage.setItem(STATE_KEY, JSON.stringify(state));
    } catch (_) {}
    if (API_ONLINE) {
      clearTimeout(syncTimer);
      syncTimer = setTimeout(pushCloudState, 350);
    }
  }

  async function pushCloudState() {
    try {
      const res = await fetch("/api/state", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user_id: "default-aspirant", payload: state }),
      });
      if (res.ok) setSyncBadge(true, "Cloud Synced");
    } catch (_) {
      setSyncBadge(false, "Local Save");
    }
  }

  function setSyncBadge(online, text) {
    const el = document.getElementById("syncIndicator");
    const lbl = document.getElementById("syncLabel");
    if (!el || !lbl) return;
    el.classList.toggle("offline", !online);
    lbl.textContent = text;
  }

  async function probeBackend() {
    if (location.protocol === "file:") {
      setSyncBadge(false, "Offline Preview");
      return;
    }
    try {
      const res = await fetch("/api/health");
      if (!res.ok) throw new Error("not ok");
      API_ONLINE = true;
      setSyncBadge(true, "Cloud Synced");
      // Pull persisted cloud state if present
      const sRes = await fetch("/api/state?user_id=default-aspirant");
      if (sRes.ok) {
        const data = await sRes.json();
        if (data && data.payload) {
          state = { ...defaultState, ...data.payload };
          applyThemeAndFont();
          applyI18n();
          renderCurrentView();
        }
      }
      refreshAdminFromApi();
    } catch (_) {
      API_ONLINE = false;
      setSyncBadge(false, "Local Save");
    }
  }

  async function refreshAdminFromApi() {
    if (!API_ONLINE) return;
    try {
      const [s, q, r, a] = await Promise.all([
        fetch("/api/admin/sources").then((x) => x.json()),
        fetch("/api/admin/queue").then((x) => x.json()),
        fetch("/api/admin/reports").then((x) => x.json()),
        fetch("/api/admin/audit").then((x) => x.json()),
      ]);
      adminData = { sources: s, queue: q, reports: r, audit: a };
      if (currentView === "admin") renderAdmin();
    } catch (_) {}
  }

  function toast(msg) {
    const c = document.getElementById("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    c.appendChild(el);
    setTimeout(() => el.remove(), 3000);
  }

  function openModal(title, metaHtml, bodyHtml) {
    document.getElementById("modalTitle").textContent = title;
    document.getElementById("modalMeta").innerHTML = metaHtml || "";
    document.getElementById("modalBody").innerHTML = bodyHtml;
    document.getElementById("modalBackdrop").classList.add("open");
  }

  function closeModal() {
    document.getElementById("modalBackdrop").classList.remove("open");
  }

  function applyThemeAndFont() {
    document.documentElement.setAttribute("data-theme", state.theme);
    document.documentElement.style.setProperty("--fs-scale", String(state.fontScale || 1));
  }

  function applyI18n() {
    document.querySelectorAll("[data-i18n]").forEach((el) => {
      el.textContent = t(el.getAttribute("data-i18n"));
    });
    document.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
      el.setAttribute("placeholder", t(el.getAttribute("data-i18n-placeholder")));
    });
    document.querySelectorAll(".lang-switch button").forEach((b) => {
      b.classList.toggle("active", b.dataset.lang === state.lang);
    });
  }

  function navigate(view) {
    currentView = view;
    document.querySelectorAll(".view-section").forEach((s) => s.classList.remove("active"));
    const target = document.getElementById("view-" + view);
    if (target) target.classList.add("active");
    document.querySelectorAll("[data-view]").forEach((b) => {
      b.classList.toggle("active", b.dataset.view === view);
    });
    renderCurrentView();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function renderCurrentView() {
    if (currentView === "home") renderHome();
    else if (currentView === "ca") renderCA();
    else if (currentView === "jobs") renderJobs();
    else if (currentView === "exams") renderExams();
    else if (currentView === "study") renderStudy();
    else if (currentView === "practice") renderPractice();
    else if (currentView === "ai") renderAI();
    else if (currentView === "dashboard") renderDashboard();
    else if (currentView === "admin") renderAdmin();
  }

  function calcSyllabusPct() {
    const exams = state.selectedExams.length ? state.selectedExams : [state.primaryExam];
    let total = 0;
    let done = 0;
    exams.forEach((eid) => {
      const ex = getExam(eid);
      ex.subjects.forEach((sub) => {
        total += 1;
        const st = state.syllabusStatus[sub + "|" + eid];
        if (st === "Completed") done += 1;
        else if (st === "Learning") done += 0.4;
      });
    });
    return total ? Math.round((done / total) * 100) : 0;
  }

  function calcOverallAccuracy() {
    if (!state.quizHistory.length) return 0;
    const sum = state.quizHistory.reduce((a, b) => a + b.accuracy, 0);
    return Math.round(sum / state.quizHistory.length);
  }

  function daysUntil(dateStr) {
    const diff = new Date(dateStr) - new Date();
    return Math.max(0, Math.ceil(diff / (1000 * 60 * 60 * 24)));
  }

  // ---------- 1. HOME ----------
  function renderHome() {
    const ex = getExam(state.primaryExam);
    const todayTasks = [
      { id: "t-ca", title: `Read ${ex.short} Current Affairs (Top 10)`, meta: "Level 1 • 0–6 months critical updates", time: `${ex.dailyMinutes}m`, view: "ca" },
      { id: "t-static", title: "Static GK: Fundamental Rights & Writs", meta: "Polity Ch. 1 • Linked with Supreme Court news", time: "40m", view: "study" },
      { id: "t-mcq", title: "Timed Quiz / Mock Practice", meta: `Pattern: −${ex.negMark} negative marking`, time: "25m", view: "practice" },
      { id: "t-pyq", title: "Solve 6 Linked PYQs", meta: "Historical trend check across years", time: "20m", view: "practice" },
      { id: "t-rev", title: `Spaced Repetition & Mistakes (${state.mistakes.filter((m) => !m.mastered).length} pending)`, meta: "SM-2 active recall cards", time: "15m", view: "practice" },
    ];
    const doneCount = todayTasks.filter((tk) => state.dailyTasksDone[tk.id]).length;
    const relevantArticles = D.articles.filter((a) => a.exams.includes(ex.id)).slice(0, 4);

    document.getElementById("view-home").innerHTML = `
      <div class="hero">
        <div>
          <h1>${esc(t("heroTitle"))}</h1>
          <p>${esc(t("heroDesc"))}</p>
          <div class="hero-actions">
            <button class="btn btn-hero-light" onclick="Sankalp.navigate('ca')">${esc(t("ctaToday"))}</button>
            <button class="btn btn-hero-outline" onclick="Sankalp.startMock('${ex.id}')">${esc(t("ctaQuiz"))}</button>
            <button class="btn btn-hero-outline" onclick="Sankalp.navigate('jobs')">Latest Job Alerts</button>
          </div>
        </div>
        <div class="hero-stats-grid">
          <div class="hero-stat"><div class="num">${totalTaxonomyCount()}</div><div class="lbl">News Categories (A–Q)</div></div>
          <div class="hero-stat"><div class="num">${D.exams.length}</div><div class="lbl">Exam Tracks Covered</div></div>
          <div class="hero-stat"><div class="num">${daysUntil(state.examDate)}d</div><div class="lbl">To ${esc(ex.short)} Target</div></div>
          <div class="hero-stat"><div class="num">${state.streak}d</div><div class="lbl">Active Study Streak</div></div>
        </div>
      </div>

      <!-- Exam Switcher Chips -->
      <div class="card" style="margin-bottom:18px">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <strong>Choose your primary target examination</strong>
          <span class="badge badge-info">Auto-adjusts feed, coverage window & negative marking</span>
        </div>
        <div class="chip-row">
          ${D.exams.map((e) => `<button class="chip ${e.id === state.primaryExam ? "active" : ""}" onclick="Sankalp.setPrimaryExam('${e.id}')">${esc(e.short)}</button>`).join("")}
        </div>
      </div>

      <!-- Coverage Selector + Today's Plan -->
      <div class="grid-2" style="margin-bottom:20px">
        <div class="card">
          <div class="section-header" style="margin-bottom:8px">
            <div>
              <h2 class="section-title">Automatic Current Affairs Coverage Planner</h2>
              <p class="section-sub">Stop wasting time on 3–5 years of daily news — study only the relevant window.</p>
            </div>
            <span class="badge badge-primary">${esc(ex.short)}</span>
          </div>
          <div style="display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:8px">
            <div class="field">
              <label>Target Exam</label>
              <select class="select" onchange="Sankalp.setPrimaryExam(this.value)">
                ${D.exams.map((e) => `<option value="${e.id}" ${e.id === state.primaryExam ? "selected" : ""}>${esc(e.name)}</option>`).join("")}
              </select>
            </div>
            <div class="field">
              <label>Expected Exam Date</label>
              <input type="date" class="input" value="${esc(state.examDate)}" onchange="Sankalp.setExamDate(this.value)" />
            </div>
          </div>
          <div class="coverage-numbers">
            <div class="cov-box"><div class="val">${ex.primaryMonths}m</div><div class="lbl">Primary Coverage</div></div>
            <div class="cov-box"><div class="val">${ex.extendedMonths}m</div><div class="lbl">Selective Archive</div></div>
            <div class="cov-box"><div class="val">${ex.dailyMinutes}m</div><div class="lbl">Daily CA Target</div></div>
          </div>
          <div style="font-size:0.83rem;color:var(--text-secondary)">
            <strong>Priority Topics:</strong> ${esc(ex.priority)}
          </div>
          <div style="margin-top:10px;display:flex;gap:6px;flex-wrap:wrap">
            <span class="badge badge-success">Level 1: 0–6m Compulsory</span>
            <span class="badge badge-info">Level 2: 6–12m Recommended</span>
            <span class="badge badge-warning">Level 3: 12–24m Major Issues</span>
          </div>
        </div>

        <div class="card">
          <div class="section-header" style="margin-bottom:8px">
            <div>
              <h2 class="section-title">What Should I Study Today?</h2>
              <p class="section-sub">Personalized daily plan • ${doneCount}/${todayTasks.length} completed</p>
            </div>
            <span class="badge badge-success">${Math.round((doneCount / todayTasks.length) * 100)}%</span>
          </div>
          <div class="progress" style="margin-bottom:10px"><div class="progress-fill success" style="width:${Math.round((doneCount / todayTasks.length) * 100)}%"></div></div>
          ${todayTasks.map((tk) => `
            <div class="task-row ${state.dailyTasksDone[tk.id] ? "done" : ""}">
              <input type="checkbox" ${state.dailyTasksDone[tk.id] ? "checked" : ""} onchange="Sankalp.toggleTask('${tk.id}')" />
              <div style="cursor:pointer" onclick="Sankalp.navigate('${tk.view}')">
                <div class="task-title">${esc(tk.title)}</div>
                <div class="task-meta">${esc(tk.meta)}</div>
              </div>
              <span class="task-time">${esc(tk.time)}</span>
            </div>
          `).join("")}
        </div>
      </div>

      <!-- Filtered Current Affairs Preview -->
      <div class="section-header">
        <div>
          <h2 class="section-title">Recommended Current Affairs for ${esc(ex.short)}</h2>
          <p class="section-sub">Verified official & multi-source summaries with Prelims fact boxes & Mains analysis</p>
        </div>
        <button class="btn btn-sm" onclick="Sankalp.navigate('ca')">Open All & 320 Categories →</button>
      </div>
      <div class="grid-2" style="margin-bottom:22px">
        ${relevantArticles.map((a) => articleCardHtml(a)).join("")}
      </div>

      <!-- Jobs & Live Updates Strip -->
      <div class="grid-2">
        <div class="card">
          <div class="section-header" style="margin-bottom:8px">
            <h2 class="section-title">Today's Job Notifications</h2>
            <button class="btn btn-ghost btn-sm" onclick="Sankalp.navigate('jobs')">Eligibility Checker →</button>
          </div>
          ${D.jobs.slice(0, 4).map((j) => `
            <div class="task-row" style="cursor:pointer" onclick="Sankalp.openJob('${j.id}')">
              <div>
                <div class="task-title">${esc(j.title)}</div>
                <div class="task-meta">${esc(j.org)} • ${esc(j.vacancies)} vacancies • Last date: ${esc(j.lastDate)}</div>
              </div>
              <span class="badge ${j.status === "Open" ? "badge-success" : "badge-info"}">${esc(j.status)}</span>
            </div>
          `).join("")}
        </div>
        <div class="card">
          <div class="section-header" style="margin-bottom:8px">
            <h2 class="section-title">Admit Cards, Keys & Results</h2>
            <button class="btn btn-ghost btn-sm" onclick="Sankalp.navigate('jobs')">View All →</button>
          </div>
          ${D.updatesFeed.map((u) => `
            <div class="task-row">
              <div>
                <div class="task-title">${esc(u.title)}</div>
                <div class="task-meta">${esc(u.board)} • Updated ${esc(u.date)}</div>
              </div>
              <span class="badge badge-warning">${esc(u.type)}</span>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  function articleCardHtml(a) {
    const isBm = state.bookmarks.includes(a.id);
    return `
      <article class="card card-hover article-card" onclick="Sankalp.openArticle('${a.id}')">
        <div style="display:flex;justify-content:space-between;align-items:center;gap:6px;flex-wrap:wrap">
          <div style="display:flex;gap:5px;flex-wrap:wrap">
            <span class="badge badge-primary">${esc(a.category)} • ${esc(a.subCategory)}</span>
            <span class="badge ${a.level === "0-6m" ? "badge-success" : a.level === "6-12m" ? "badge-info" : "badge-warning"}">${esc(a.level)}</span>
            ${a.quality === "verified" ? `<span class="badge badge-success">✓ Verified</span>` : `<span class="badge badge-neutral">Multi-source</span>`}
          </div>
          <button class="btn-ghost btn-sm" title="Bookmark" onclick="event.stopPropagation(); Sankalp.toggleBookmark('${a.id}')">${isBm ? "★" : "☆"}</button>
        </div>
        <h3 class="article-title">${esc(artTitle(a))}</h3>
        <p class="article-summary">${esc(artSummary(a))}</p>
        <div class="article-footer">
          <span>${esc(a.source)} • Event: ${esc(a.eventDate)}</span>
          <span style="font-weight:700;color:var(--primary)">${esc(a.gsPaper)} • Read →</span>
        </div>
      </article>
    `;
  }

  // ---------- 2. CURRENT AFFAIRS ----------
  let caFilters = { exam: "ALL", cat: "ALL", level: "ALL", date: "ALL", q: "" };

  function renderCA() {
    const activeExamId = caFilters.exam !== "ALL" ? caFilters.exam : state.primaryExam;
    const prioMap = (D.sectorPriorityByExam && D.sectorPriorityByExam[activeExamId]) || {};
    const orderedTaxonomy = [...D.taxonomy].sort((a, b) => (prioMap[a.code] || 3) - (prioMap[b.code] || 3));
    const uniqueDates = [...new Set(D.articles.map((a) => a.eventDate))].sort().reverse();

    const filtered = D.articles.filter((a) => {
      if (caFilters.exam !== "ALL" && !a.exams.includes(caFilters.exam)) return false;
      if (caFilters.cat !== "ALL" && a.category !== caFilters.cat) return false;
      if (caFilters.level !== "ALL" && a.level !== caFilters.level) return false;
      if (caFilters.date !== "ALL" && a.eventDate !== caFilters.date) return false;
      if (caFilters.q) {
        const hay = (a.title + " " + a.summary + " " + a.subCategory + " " + a.oneLiner + " " + (a.newspaperDoc || "")).toLowerCase();
        if (!hay.includes(caFilters.q.toLowerCase())) return false;
      }
      return true;
    });

    const newspaperBarHtml = D.newspapers ? `
      <div class="paper-strip no-print">
        <strong style="font-size:0.78rem;color:var(--text-muted);margin-right:4px">NEWSPAPERS & APPS:</strong>
        ${D.newspapers.map((p) => `<a class="paper-link" href="${esc(p.url)}" target="_blank" rel="noopener" title="${esc(p.focus)} — ${esc(p.appNote)}">${esc(p.name)} <span style="color:var(--text-muted);font-weight:500">(${esc(p.lang)})</span> ↗</a>`).join("")}
      </div>
    ` : "";

    let bodyHtml = "";
    if (caTab === "feed") {
      bodyHtml = `
        <div class="filter-bar">
          <div class="field"><label>Exam (Reorders 17 Sectors)</label>
            <select class="select" onchange="Sankalp.setCaFilter('exam', this.value)">
              <option value="ALL">All Exams (${esc(getExam(state.primaryExam).short)} Priority)</option>
              ${D.exams.map((e) => `<option value="${e.id}" ${caFilters.exam === e.id ? "selected" : ""}>${esc(e.short)}</option>`).join("")}
            </select>
          </div>
          <div class="field"><label>Date Calendar</label>
            <input type="date" class="input" value="${caFilters.date === "ALL" ? "" : esc(caFilters.date)}" onchange="Sankalp.setCaFilter('date', this.value || 'ALL')" />
          </div>
          <div class="field"><label>Sector (A–Q)</label>
            <select class="select" onchange="Sankalp.setCaFilter('cat', this.value)">
              <option value="ALL">All 17 Sectors</option>
              ${orderedTaxonomy.map((g) => `<option value="${g.code}" ${caFilters.cat === g.code ? "selected" : ""}>${g.code}. ${esc(g.title)}</option>`).join("")}
            </select>
          </div>
          <div class="field"><label>Lookback</label>
            <select class="select" onchange="Sankalp.setCaFilter('level', this.value)">
              <option value="ALL">All Windows (0–24m)</option>
              <option value="0-6m" ${caFilters.level === "0-6m" ? "selected" : ""}>0–6m Recent</option>
              <option value="6-12m" ${caFilters.level === "6-12m" ? "selected" : ""}>6–12m Extended</option>
              <option value="12-24m" ${caFilters.level === "12-24m" ? "selected" : ""}>12–24m Historical</option>
            </select>
          </div>
          <div class="field" style="flex:1;min-width:160px"><label>Keyword / Paper</label>
            <input class="input" placeholder="Hindu, Eenadu, RBI, Ramsar..." value="${esc(caFilters.q)}" oninput="Sankalp.setCaFilter('q', this.value)" />
          </div>
          <div style="display:flex;gap:6px;margin-top:16px;flex-wrap:wrap">
            <button class="pdf-btn" onclick="Sankalp.downloadFilteredCAPDF()">↓ Download PDF</button>
            <button class="btn btn-sm" onclick="Sankalp.clearCaFilters()">Reset</button>
          </div>
        </div>

        <div class="date-pill-row" style="margin-bottom:14px">
          <span style="font-size:0.75rem;font-weight:700;color:var(--text-muted)">QUICK DATES:</span>
          <button class="chip ${caFilters.date === "ALL" ? "active" : ""}" onclick="Sankalp.setCaFilter('date', 'ALL')">All Dates</button>
          ${uniqueDates.slice(0, 5).map((dt) => `<button class="chip ${caFilters.date === dt ? "active" : ""}" onclick="Sankalp.setCaFilter('date', '${dt}')">${dt}</button>`).join("")}
        </div>

        <!-- Dynamic Exam-Wise 17 Sector Grid -->
        <div class="card" style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
            <strong>17 Sectors Ordered by Priority for ${esc(getExam(activeExamId).short)}</strong>
            <span class="badge badge-info">Click any sector to filter • All 17 populated</span>
          </div>
          <div class="sector-grid">
            ${orderedTaxonomy.map((g) => {
              const p = prioMap[g.code] || 3;
              const pl = (D.priorityLabels && D.priorityLabels[p]) || { label: "Moderate", cls: "badge-info" };
              const cnt = D.articles.filter((a) => a.category === g.code).length;
              return `
                <div class="sector-card ${caFilters.cat === g.code ? "active" : ""}" onclick="Sankalp.setCaFilter('cat', '${caFilters.cat === g.code ? "ALL" : g.code}')">
                  <div style="display:flex;justify-content:space-between;align-items:center;gap:4px">
                    <span class="badge ${pl.cls}">${pl.label}</span>
                    <span style="font-size:0.72rem;color:var(--text-muted);font-family:var(--font-mono)">${cnt} post${cnt === 1 ? "" : "s"}</span>
                  </div>
                  <div style="font-size:0.83rem;font-weight:700">${g.code}. ${esc(g.title)}</div>
                </div>
              `;
            }).join("")}
          </div>
        </div>

        <div class="grid-2">
          ${filtered.length ? filtered.map((a) => articleCardHtml(a)).join("") : `
            <div class="card" style="grid-column:1/-1">
              <h4 style="margin-bottom:6px">No posts match this exact date/filter combination</h4>
              <p class="section-sub" style="margin-bottom:10px">Showing a quick reset button so you can view all 17 sectors immediately.</p>
              <button class="btn btn-primary btn-sm" onclick="Sankalp.clearCaFilters()">Show All ${D.articles.length} Current Affairs Articles</button>
            </div>
          `}
        </div>
      `;
    } else if (caTab === "oneliners") {
      bodyHtml = `
        <div class="card">
          <div class="section-header">
            <div><h3 class="section-title">Rapid One-Liners (SSC, RRB & Banking)</h3><p class="section-sub">Concise exam facts from The Hindu, Indian Express, Eenadu, ET & PIB</p></div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="pdf-btn" onclick="Sankalp.downloadOneLinersPDF()">↓ Download PDF</button>
              <button class="btn btn-sm" onclick="window.print()">Print View</button>
            </div>
          </div>
          ${D.articles.map((a, i) => `
            <div class="task-row" style="cursor:pointer" onclick="Sankalp.openArticle('${a.id}')">
              <span class="badge badge-neutral" style="font-family:var(--font-mono)">${String(i + 1).padStart(2, "0")}</span>
              <div>
                <div class="task-title">${esc(a.oneLiner)}</div>
                <div class="task-meta">${esc(a.category)}. ${esc(a.subCategory)} • ${esc(a.newspaperDoc || a.source)} • ${esc(a.eventDate)}</div>
              </div>
              <span class="badge badge-primary">${esc(a.level)}</span>
            </div>
          `).join("")}
        </div>
      `;
    } else if (caTab === "magazines") {
      bodyHtml = `
        <div class="grid-3">
          ${D.magazines.map((m) => `
            <div class="card article-card">
              <span class="badge badge-primary">${esc(m.type)}</span>
              <h3 class="article-title">${esc(m.title)}</h3>
              <p class="article-summary">${esc(m.period)} • ${esc(m.pages)} • ${esc(m.format)}</p>
              <div class="article-footer">
                <span>${esc(m.exam)}</span>
                <button class="pdf-btn" onclick="Sankalp.downloadMagazinePDF('${m.id}')">↓ Download PDF</button>
              </div>
            </div>
          `).join("")}
        </div>
      `;
    } else if (caTab === "taxonomy") {
      let runningNo = 0;
      bodyHtml = `
        <div class="card" style="margin-bottom:14px">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px">
            <div>
              <h3 style="margin:0">Complete ${totalTaxonomyCount()}-Category Master Taxonomy (Exam Priority: ${esc(getExam(activeExamId).short)})</h3>
              <p class="section-sub">Click any group to expand its subcategories and inspect priority mapping.</p>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <input class="input" style="min-width:220px" placeholder="Search any of 320 categories..." oninput="Sankalp.filterTaxonomy(this.value)" />
              <button class="pdf-btn" onclick="Sankalp.downloadTaxonomyPDF()">↓ Taxonomy PDF</button>
            </div>
          </div>
        </div>
        <div id="taxonomyList">
          ${orderedTaxonomy.map((g, gi) => {
            const p = prioMap[g.code] || 3;
            const pl = (D.priorityLabels && D.priorityLabels[p]) || { label: "Moderate", cls: "badge-info" };
            return `
              <div class="tax-group ${gi < 2 ? "open" : ""}" data-group="${g.code}">
                <div class="tax-group-head" onclick="this.parentElement.classList.toggle('open')">
                  <span>${g.code}. ${esc(g.title)} <span class="badge ${pl.cls}" style="margin-left:6px">${pl.label}</span></span>
                  <span class="badge badge-neutral">${g.items.length} categories</span>
                </div>
                <div class="tax-group-body">
                  ${g.items.map((it) => { runningNo++; return `<span class="tax-pill"><strong>#${runningNo}</strong>${esc(it)}</span>`; }).join("")}
                </div>
              </div>
            `;
          }).join("")}
        </div>
      `;
    }

    document.getElementById("view-ca").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Current Affairs Intelligence</h1>
          <p class="section-sub">Exam-wise 17 sectors, Date Calendar, Newspaper & App Citations (The Hindu, Indian Express, Eenadu, ET, BS, PIB, Yojana) & Instant PDF Downloads</p>
        </div>
      </div>
      ${newspaperBarHtml}
      <div class="subtabs">
        <button class="subtab ${caTab === "feed" ? "active" : ""}" onclick="Sankalp.setCaTab('feed')">Daily Feed, Calendar & 17 Sectors</button>
        <button class="subtab ${caTab === "oneliners" ? "active" : ""}" onclick="Sankalp.setCaTab('oneliners')">One-Liners (SSC/RRB)</button>
        <button class="subtab ${caTab === "magazines" ? "active" : ""}" onclick="Sankalp.setCaTab('magazines')">Weekly / Monthly / Annual PDFs</button>
        <button class="subtab ${caTab === "taxonomy" ? "active" : ""}" onclick="Sankalp.setCaTab('taxonomy')">320-Category Taxonomy (A–Q)</button>
      </div>
      ${bodyHtml}
    `;
  }

  function openArticle(id) {
    const a = D.articles.find((x) => x.id === id);
    if (!a) return;
    const linkedQ = D.questions.find((q) => q.id === a.linkedPyqId);
    const noteVal = state.notes[a.id] || "";
    const meta = `
      <span class="badge badge-primary">${esc(a.category)} • ${esc(a.subCategory)}</span>
      <span class="badge badge-success">${esc(a.level)}</span>
      <span class="badge badge-info">${esc(a.gsPaper)}</span>
      <span class="badge badge-neutral">Exams: ${esc(a.exams.join(", "))}</span>
    `;
    const body = `
      <div style="font-size:0.79rem;color:var(--text-muted);margin-bottom:12px;display:flex;flex-wrap:wrap;gap:12px">
        <span><strong>Event Date:</strong> ${esc(a.eventDate)}</span>
        <span><strong>Published:</strong> ${esc(a.publishedDate)}</span>
        <span><strong>Updated:</strong> ${esc(a.updatedDate)}</span>
        <span><strong>Source Link:</strong> <a href="${esc(a.sourceUrl)}" target="_blank" rel="noopener">${esc(a.source)} ↗</a></span>
      </div>
      ${a.newspaperDoc ? `<div class="fact-box" style="margin-top:0;padding:10px 14px;font-size:0.84rem"><strong>Source Document / Newspaper Citation:</strong> ${esc(a.newspaperDoc)}</div>` : ""}
      <h4>1. Short Summary</h4>
      <p style="font-family:var(--font-serif);font-size:1rem">${esc(artSummary(a))}</p>
      <h4>2. Why in the News?</h4>
      <p>${esc(a.whyInNews)}</p>
      <div class="fact-box">
        <h4 style="margin-bottom:8px;color:var(--primary)">3. Prelims Fact Box</h4>
        <ul style="margin:0;padding-left:18px;font-size:0.88rem">
          ${a.prelimsFacts.map((f) => `<li style="margin-bottom:4px">${esc(f)}</li>`).join("")}
        </ul>
        <div class="trap-box"><strong>⚠ Exam Trap:</strong> ${esc(a.trapPoint)}</div>
      </div>
      <h4>4. Mains Analysis</h4>
      <div class="grid-2" style="margin-bottom:14px">
        <div class="card" style="padding:12px"><strong>Background</strong><p style="font-size:0.85rem;margin:4px 0 0">${esc(a.mainsAnalysis.background)}</p></div>
        <div class="card" style="padding:12px"><strong>Key Points</strong><p style="font-size:0.85rem;margin:4px 0 0">${esc(a.mainsAnalysis.keyPoints)}</p></div>
        <div class="card" style="padding:12px"><strong>Challenges</strong><p style="font-size:0.85rem;margin:4px 0 0">${esc(a.mainsAnalysis.challenges)}</p></div>
        <div class="card" style="padding:12px"><strong>Way Forward</strong><p style="font-size:0.85rem;margin:4px 0 0">${esc(a.mainsAnalysis.wayForward)}</p></div>
      </div>
      <h4>5. Static GK Linkage</h4>
      <p><span class="badge badge-info">Linked Concept</span> ${esc(a.staticLink)}</p>
      ${linkedQ ? `
        <h4>6. Linked PYQ / Practice Question</h4>
        <div class="card" style="padding:14px;background:var(--surface-alt)">
          <div style="margin-bottom:8px;font-weight:600;white-space:pre-line">${esc(linkedQ.text)}</div>
          <div class="chip-row" style="margin-bottom:8px">
            <span class="badge badge-primary">${esc(linkedQ.exam)} ${linkedQ.year}</span>
            <button class="btn btn-sm btn-primary" onclick="Sankalp.revealInlineAns(this, '${esc(linkedQ.options[linkedQ.correct])}', '${esc(linkedQ.explanation)}')">Reveal Verified Answer</button>
          </div>
          <div class="inline-ans" style="font-size:0.84rem;color:var(--success)"></div>
        </div>
      ` : ""}
      <h4 style="margin-top:16px">7. Personal Notes & Revision</h4>
      <textarea class="textarea" rows="3" placeholder="Add your personal takeaways, mnemonic, or Mains citation..." oninput="Sankalp.saveNote('${a.id}', this.value)">${esc(noteVal)}</textarea>
      <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:14px">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-sm ${state.bookmarks.includes(a.id) ? "btn-primary" : ""}" onclick="Sankalp.toggleBookmark('${a.id}'); Sankalp.openArticle('${a.id}')">${state.bookmarks.includes(a.id) ? "★ Bookmarked" : "☆ Bookmark"}</button>
          <button class="pdf-btn" onclick="Sankalp.downloadArticlePDF('${a.id}')">↓ Download PDF</button>
        </div>
        <button class="btn btn-sm btn-danger" onclick="Sankalp.reportError('${a.id}', 'article')">⚑ Report Error</button>
      </div>
    `;
    openModal(artTitle(a), meta, body);
  }

  // ---------- 3. JOBS & ALERTS ----------
  let eligInput = { age: 25, category: "General", qualification: "Graduate", sector: "ALL" };

  function ageRelaxation(cat) {
    return { General: 0, EWS: 0, OBC: 3, "SC/ST": 5, PwBD: 10 }[cat] || 0;
  }

  function qualRank(q) {
    return { "10th": 1, "12th": 2, Graduate: 3, Postgraduate: 4 }[q] || 3;
  }

  function renderJobs() {
    const relax = ageRelaxation(eligInput.category);
    const filtered = D.jobs.filter((j) => eligInput.sector === "ALL" || j.sector === eligInput.sector);

    document.getElementById("view-jobs").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Government Jobs & Recruitment Centre</h1>
          <p class="section-sub">Check vacancies, age relaxation eligibility, admit cards, answer keys, results & exam calendars</p>
        </div>
      </div>

      <div class="subtabs">
        <button class="subtab ${jobsTab === "jobs" ? "active" : ""}" onclick="Sankalp.setJobsTab('jobs')">Latest Vacancies (${D.jobs.length})</button>
        <button class="subtab ${jobsTab === "updates" ? "active" : ""}" onclick="Sankalp.setJobsTab('updates')">Admit Cards, Keys & Results</button>
        <button class="subtab ${jobsTab === "calendar" ? "active" : ""}" onclick="Sankalp.setJobsTab('calendar')">Exam Calendar</button>
      </div>

      ${jobsTab === "jobs" ? `
        <div class="card" style="margin-bottom:16px">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
            <strong>Preliminary Eligibility & Age Relaxation Calculator</strong>
            <span class="badge badge-warning">Always confirm final eligibility in official PDF</span>
          </div>
          <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px">
            <div class="field"><label>Your Age</label><input type="number" min="16" max="55" class="input" value="${eligInput.age}" onchange="Sankalp.setElig('age', Number(this.value))" /></div>
            <div class="field"><label>Category</label>
              <select class="select" onchange="Sankalp.setElig('category', this.value)">
                ${["General", "EWS", "OBC", "SC/ST", "PwBD"].map((c) => `<option ${eligInput.category === c ? "selected" : ""}>${c}</option>`).join("")}
              </select>
            </div>
            <div class="field"><label>Qualification</label>
              <select class="select" onchange="Sankalp.setElig('qualification', this.value)">
                ${["10th", "12th", "Graduate", "Postgraduate"].map((q) => `<option ${eligInput.qualification === q ? "selected" : ""}>${q}</option>`).join("")}
              </select>
            </div>
            <div class="field"><label>Sector Filter</label>
              <select class="select" onchange="Sankalp.setElig('sector', this.value)">
                <option value="ALL">All Sectors</option>
                ${["Central", "State", "Banking", "Railways", "Defence", "Regulatory", "Police"].map((s) => `<option ${eligInput.sector === s ? "selected" : ""}>${s}</option>`).join("")}
              </select>
            </div>
          </div>
        </div>
        <div class="grid-2">
          ${filtered.map((j) => {
            const effMax = j.maxAge + relax;
            const eligible = eligInput.age >= j.minAge && eligInput.age <= effMax && qualRank(eligInput.qualification) >= qualRank(j.qualification);
            const saved = state.savedJobs.includes(j.id);
            return `
              <div class="card card-hover" onclick="Sankalp.openJob('${j.id}')">
                <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">
                  <div style="display:flex;gap:5px;flex-wrap:wrap">
                    <span class="badge badge-primary">${esc(j.sector)}</span>
                    <span class="badge ${eligible ? "badge-success" : "badge-danger"}">${eligible ? "✓ Likely Eligible" : "Check Age/Qual"}</span>
                  </div>
                  <button class="btn-ghost btn-sm" onclick="event.stopPropagation(); Sankalp.toggleSavedJob('${j.id}')">${saved ? "★ Saved" : "☆ Save"}</button>
                </div>
                <h3 style="margin:0 0 4px;font-size:1rem">${esc(j.title)}</h3>
                <div style="font-size:0.82rem;color:var(--text-secondary);margin-bottom:8px">${esc(j.org)} • ${esc(j.vacancies)} posts</div>
                <div style="font-size:0.78rem;color:var(--text-muted);display:flex;justify-content:space-between;flex-wrap:wrap;gap:6px">
                  <span>Age: ${j.minAge}–${effMax} yrs (${eligInput.category}) • ${esc(j.qualification)}</span>
                  <strong style="color:var(--danger)">Last Date: ${esc(j.lastDate)}</strong>
                </div>
              </div>
            `;
          }).join("")}
        </div>
      ` : jobsTab === "updates" ? `
        <div class="card">
          ${D.updatesFeed.map((u) => `
            <div class="task-row">
              <div><div class="task-title">${esc(u.title)}</div><div class="task-meta">${esc(u.board)} • ${esc(u.date)}</div></div>
              <span class="badge badge-warning">${esc(u.type)}</span>
            </div>
          `).join("")}
        </div>
      ` : `
        <div class="table-wrap">
          <table>
            <thead><tr><th>Exam</th><th>Target Date</th><th>Countdown</th><th>CA Window</th><th>Official Portal</th></tr></thead>
            <tbody>
              ${D.exams.map((e) => `
                <tr>
                  <td><strong>${esc(e.name)}</strong></td>
                  <td style="font-family:var(--font-mono)">${esc(e.nextExamDate)}</td>
                  <td><span class="badge badge-info">${daysUntil(e.nextExamDate)} days</span></td>
                  <td>${e.primaryMonths}m / ${e.extendedMonths}m</td>
                  <td><a href="${esc(e.officialUrl)}" target="_blank" rel="noopener">Visit ↗</a></td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      `}
    `;
  }

  function openJob(id) {
    const j = D.jobs.find((x) => x.id === id);
    if (!j) return;
    openModal(
      j.title,
      `<span class="badge badge-primary">${esc(j.sector)}</span> <span class="badge badge-success">${esc(j.status)}</span> <span class="badge badge-neutral">Verified: ${esc(j.verifiedDate)}</span>`,
      `
        <div class="table-wrap" style="margin-bottom:14px">
          <table>
            <tr><th>Recruiting Organization</th><td>${esc(j.org)}</td></tr>
            <tr><th>Notification No.</th><td style="font-family:var(--font-mono)">${esc(j.notifNo)}</td></tr>
            <tr><th>Vacancies</th><td>${esc(j.vacancies)}</td></tr>
            <tr><th>Minimum Qualification</th><td>${esc(j.qualification)}</td></tr>
            <tr><th>Age Limit (UR Base)</th><td>${j.minAge} – ${j.maxAge} years (+ category relaxation per official rules)</td></tr>
            <tr><th>Application Fee</th><td>${esc(j.fee)}</td></tr>
            <tr><th>Pay Scale / Level</th><td>${esc(j.payLevel)}</td></tr>
            <tr><th>Application Last Date</th><td><strong style="color:var(--danger)">${esc(j.lastDate)}</strong></td></tr>
          </table>
        </div>
        <div style="display:flex;gap:10px;flex-wrap:wrap">
          <a class="btn btn-primary" href="${esc(j.officialUrl)}" target="_blank" rel="noopener">Open Official Website ↗</a>
          <button class="btn" onclick="Sankalp.toggleSavedJob('${j.id}'); Sankalp.openJob('${j.id}')">${state.savedJobs.includes(j.id) ? "★ Saved" : "☆ Save Vacancy"}</button>
        </div>
      `
    );
  }

  // ---------- 4. EXAMS & ALL-IN-ONE COMPLETE EXAM GUIDE ----------
  let focusedExamId = "UPSC";

  function renderExams() {
    const activeExams = state.selectedExams.length ? state.selectedExams : [state.primaryExam];
    const subCount = {};
    activeExams.forEach((eid) => {
      getExam(eid).subjects.forEach((s) => { subCount[s] = (subCount[s] || 0) + 1; });
    });
    const shared = Object.keys(subCount).filter((s) => subCount[s] > 1);
    const unique = Object.keys(subCount).filter((s) => subCount[s] === 1);

    const fEx = getExam(focusedExamId);
    const guide = (D.examGuides && D.examGuides[fEx.id]) || null;
    const prioMap = (D.sectorPriorityByExam && D.sectorPriorityByExam[fEx.id]) || {};
    const orderedTax = [...D.taxonomy].sort((a, b) => (prioMap[a.code] || 3) - (prioMap[b.code] || 3));

    document.getElementById("view-exams").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">All-in-One Exam Guides & Syllabus Tracker</h1>
          <p class="section-sub">Pick any exam below for its complete top-to-bottom guide (eligibility, pattern, books, cutoffs, syllabus, pay scale & all 320 sectors)</p>
        </div>
        <span class="badge badge-success" style="font-size:0.82rem;padding:6px 12px;flex-shrink:0">Overall Syllabus: ${calcSyllabusPct()}%</span>
      </div>

      <!-- ALL-IN-ONE EXAM GUIDE SELECTOR -->
      <div class="exam-guide-card">
        <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
          <strong style="font-size:0.95rem">Select an Exam for Complete Top-to-Bottom Information:</strong>
          <button class="pdf-btn" onclick="Sankalp.downloadExamGuidePDF('${fEx.id}')">↓ Download ${esc(fEx.short)} Guide PDF</button>
        </div>
        <div class="chip-row" style="margin-bottom:14px">
          ${D.exams.map((e) => `<button class="chip ${e.id === focusedExamId ? "active" : ""}" onclick="Sankalp.setFocusedExam('${e.id}')">${esc(e.short)}</button>`).join("")}
        </div>
        <h2 style="font-family:var(--font-serif);margin:0 0 6px">${esc(fEx.name)} — Complete Preparation Guide</h2>
        <p style="font-size:0.88rem;color:var(--text-secondary);margin-bottom:10px">${guide ? esc(guide.overview) : esc(fEx.priority)}</p>
        <div class="guide-grid">
          <div class="guide-box"><h4>Eligibility & Qualification</h4><p>${guide ? esc(guide.eligibility) : "Bachelor's degree (check official PDF)."}</p></div>
          <div class="guide-box"><h4>Age Limit & Relaxation</h4><p>${guide ? esc(guide.ageRelaxation) : "Per official government rules."}</p></div>
          <div class="guide-box"><h4>Pay Scale & Salary</h4><p>${guide ? esc(guide.payScale) : "Central/State Pay Matrix."}</p></div>
          <div class="guide-box"><h4>Current Affairs Window & Neg. Marking</h4><p><strong>Primary:</strong> ${fEx.primaryMonths}m • <strong>Archive:</strong> ${fEx.extendedMonths}m<br/><strong>Negative Marking:</strong> ${fEx.negMark ? "−" + fEx.negMark + " per wrong Q" : "No negative marking"}</p></div>
          <div class="guide-box" style="grid-column:1/-1">
            <h4>Stages & Detailed Paper Pattern</h4>
            <ul style="margin:0;padding-left:18px">${(guide ? guide.stagesDetail : [fEx.pattern]).map((s) => `<li>${esc(s)}</li>`).join("")}</ul>
          </div>
          <div class="guide-box"><h4>Recommended Books & Papers</h4><p>${guide ? esc(guide.books) : "NCERTs + The Hindu / Indian Express."}</p></div>
          <div class="guide-box"><h4>Historical Cutoff & Next Date</h4><p>${esc(fEx.cutoffHint)}<br/><strong>Target Date:</strong> ${esc(fEx.nextExamDate)} (${daysUntil(fEx.nextExamDate)} days left)<br/><a href="${esc(fEx.officialUrl)}" target="_blank" rel="noopener">Official Website ↗</a></p></div>
        </div>
        <div style="margin-top:14px">
          <strong style="font-size:0.84rem;display:block;margin-bottom:6px">All 17 Sectors (320 Subcategories) Priority for ${esc(fEx.short)}:</strong>
          <div class="chip-row">
            ${orderedTax.map((g) => {
              const p = prioMap[g.code] || 3;
              const pl = (D.priorityLabels && D.priorityLabels[p]) || { label: "Moderate", cls: "badge-info" };
              return `<span class="badge ${pl.cls}" style="cursor:pointer" onclick="Sankalp.jumpToCASector('${fEx.id}','${g.code}')">${g.code}. ${esc(g.title)} (${g.items.length}) • ${pl.label}</span>`;
            }).join("")}
          </div>
        </div>
      </div>

      <!-- MULTI-EXAM OVERLAP ANALYZER -->
      <div class="card" style="margin-bottom:16px">
        <strong style="display:block;margin-bottom:8px">Multi-Exam Overlap Analyzer (Toggle 2+ Exams):</strong>
        <div class="chip-row" style="margin-bottom:14px">
          ${D.exams.map((e) => `<button class="chip ${activeExams.includes(e.id) ? "active" : ""}" onclick="Sankalp.toggleSelectedExam('${e.id}')">${esc(e.short)}</button>`).join("")}
        </div>
        <div class="grid-2">
          <div class="card" style="background:var(--success-soft);border-color:var(--border)">
            <strong style="color:var(--success)">Common / Overlapping Subjects (${shared.length})</strong>
            <p style="font-size:0.82rem;margin:4px 0 8px">Study these once to advance multiple examinations together.</p>
            <div class="chip-row">${shared.length ? shared.map((s) => `<span class="badge badge-success">${esc(s)} (${subCount[s]} exams)</span>`).join("") : `<span style="font-size:0.82rem">Select 2+ exams to detect overlaps.</span>`}</div>
          </div>
          <div class="card" style="background:var(--surface-alt)">
            <strong>Exam-Specific Subjects (${unique.length})</strong>
            <p style="font-size:0.82rem;margin:4px 0 8px">Dedicated preparation tracks kept separate per exam.</p>
            <div class="chip-row">${unique.map((s) => `<span class="badge badge-neutral">${esc(s)}</span>`).join("")}</div>
          </div>
        </div>
      </div>

      <!-- Syllabus Progress Tracker per selected exam (with clickable Read Notes links!) -->
      <div class="grid-2" style="margin-bottom:18px">
        ${activeExams.map((eid) => {
          const ex = getExam(eid);
          return `
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:6px">
                <h3 style="margin:0">${esc(ex.name)} — Syllabus Checklist</h3>
                <span class="badge badge-primary">${ex.subjects.length} modules</span>
              </div>
              ${ex.subjects.map((sub) => {
                const key = sub + "|" + eid;
                const val = state.syllabusStatus[key] || "Not Started";
                const matchCh = D.studyChapters.find((c) => c.subject.toLowerCase().includes(sub.toLowerCase().split(" ")[0]) || sub.toLowerCase().includes(c.subject.toLowerCase().split(" ")[0]));
                return `
                  <div class="task-row" style="flex-wrap:wrap">
                    <div style="min-width:140px;flex:1">
                      <span class="task-title">${esc(sub)}</span>
                      ${matchCh ? `<div><button class="btn-ghost btn-sm" style="padding:0;font-size:0.74rem" onclick="Sankalp.openStudyNote('${matchCh.id}')">Open Study Notes →</button></div>` : ""}
                    </div>
                    <select class="select" style="padding:4px 8px;font-size:0.78rem" onchange="Sankalp.setSyllabusStatus('${esc(key)}', this.value)">
                      ${["Not Started", "Learning", "Completed", "Needs Revision"].map((st) => `<option ${val === st ? "selected" : ""}>${st}</option>`).join("")}
                    </select>
                  </div>
                `;
              }).join("")}
            </div>
          `;
        }).join("")}
      </div>

      <!-- Exam Patterns Comparison Table -->
      <div class="table-wrap">
        <table>
          <thead><tr><th>Exam</th><th>CA Primary / Archive</th><th>Neg. Marking</th><th>Stages / Pattern</th><th>Cutoff Guidance</th><th>Official</th></tr></thead>
          <tbody>
            ${D.exams.map((e) => `
              <tr>
                <td><strong style="cursor:pointer;color:var(--primary)" onclick="Sankalp.setFocusedExam('${e.id}')">${esc(e.name)}</strong></td>
                <td style="font-family:var(--font-mono)">${e.primaryMonths}m / ${e.extendedMonths}m</td>
                <td style="font-family:var(--font-mono)">${e.negMark ? "−" + e.negMark : "None"}</td>
                <td>${esc(e.pattern)}</td>
                <td style="font-size:0.79rem;color:var(--text-secondary)">${esc(e.cutoffHint)}</td>
                <td><a href="${esc(e.officialUrl)}" target="_blank" rel="noopener">Link ↗</a></td>
              </tr>
            `).join("")}
          </tbody>
        </table>
      </div>
    `;
  }

  // ---------- 5. STUDY MATERIALS, EXAM-WISE TOPIC NOTES & SCHEMES ----------
  let schemeQuery = "";
  let schemeSector = "ALL";
  let studyExamFilter = "ALL";

  function renderStudy() {
    const filteredChapters = D.studyChapters.filter((ch) => {
      if (studyExamFilter === "ALL") return true;
      return !ch.exams || ch.exams.includes(studyExamFilter);
    });
    const filteredSchemes = D.schemes.filter((s) => {
      if (schemeSector !== "ALL" && s.sector !== schemeSector) return false;
      if (schemeQuery && !(s.name + " " + s.ministry + " " + s.beneficiary + " " + s.sector).toLowerCase().includes(schemeQuery.toLowerCase())) return false;
      return true;
    });

    document.getElementById("view-study").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Study Library, Exam-wise Topics & Government Schemes</h1>
          <p class="section-sub">Click any topic card to open complete Study Notes, NCERT/Book refs, linked PYQs & downloadable PDF</p>
        </div>
      </div>

      <div class="subtabs">
        <button class="subtab ${studyTab === "chapters" ? "active" : ""}" onclick="Sankalp.setStudyTab('chapters')">Exam-wise Topic Notes (${filteredChapters.length})</button>
        <button class="subtab ${studyTab === "schemes" ? "active" : ""}" onclick="Sankalp.setStudyTab('schemes')">Government Schemes Library (${D.schemes.length})</button>
      </div>

      ${studyTab === "chapters" ? `
        <div class="filter-bar">
          <div class="chip-row">
            <span style="font-size:0.75rem;font-weight:700;color:var(--text-muted)">FILTER TOPICS BY EXAM:</span>
            <button class="chip ${studyExamFilter === "ALL" ? "active" : ""}" onclick="Sankalp.setStudyExam('ALL')">All Exams</button>
            ${D.exams.map((e) => `<button class="chip ${studyExamFilter === e.id ? "active" : ""}" onclick="Sankalp.setStudyExam('${e.id}')">${esc(e.short)}</button>`).join("")}
          </div>
        </div>
        <div class="grid-2">
          ${filteredChapters.map((ch) => `
            <div class="card card-hover" onclick="Sankalp.openStudyNote('${ch.id}')">
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">
                <span class="badge badge-primary">${esc(ch.subject)}</span>
                <span class="badge badge-neutral">${esc(ch.level)} • ${esc(ch.readTime)}</span>
              </div>
              <h3 style="margin:0 0 6px;font-family:var(--font-serif)">${esc(ch.title)}</h3>
              <p class="article-summary" style="margin-bottom:10px">${esc(ch.summary)}</p>
              <ul style="margin:0 0 10px;padding-left:18px;font-size:0.84rem;color:var(--text-secondary)">
                ${ch.bullets.slice(0, 3).map((b) => `<li style="margin-bottom:3px">${esc(b)}</li>`).join("")}
              </ul>
              <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;padding-top:8px;border-top:1px solid var(--border)">
                <span style="font-size:0.76rem;color:var(--text-muted)">📖 ${esc(ch.bookRef ? ch.bookRef.split("•")[0] : "Standard Reference")}</span>
                <div style="display:flex;gap:6px">
                  <button class="pdf-btn" onclick="event.stopPropagation(); Sankalp.downloadStudyNotePDF('${ch.id}')">↓ PDF</button>
                  <button class="btn btn-primary btn-sm" onclick="event.stopPropagation(); Sankalp.openStudyNote('${ch.id}')">Read Full Notes →</button>
                </div>
              </div>
            </div>
          `).join("")}
        </div>
      ` : `
        <div class="filter-bar">
          <div class="field" style="flex:1;min-width:220px"><label>Search Scheme / Ministry / Beneficiary</label>
            <input class="input" value="${esc(schemeQuery)}" placeholder="e.g., PM-KISAN, MNRE, solar, tribal..." oninput="Sankalp.setSchemeFilter('q', this.value)" />
          </div>
          <div class="field"><label>Sector</label>
            <select class="select" onchange="Sankalp.setSchemeFilter('sector', this.value)">
              <option value="ALL">All Sectors</option>
              ${[...new Set(D.schemes.map((s) => s.sector))].map((sec) => `<option ${schemeSector === sec ? "selected" : ""}>${esc(sec)}</option>`).join("")}
            </select>
          </div>
        </div>
        <div class="grid-2">
          ${filteredSchemes.map((s) => `
            <div class="card">
              <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px">
                <span class="badge badge-primary">${esc(s.sector)}</span>
                <span class="badge badge-neutral">${esc(s.type)} • Launch ${s.year}</span>
              </div>
              <h3 style="margin:0 0 4px">${esc(s.name)}</h3>
              <div style="font-size:0.8rem;color:var(--text-muted);margin-bottom:8px"><strong>Ministry:</strong> ${esc(s.ministry)}</div>
              <p style="font-size:0.85rem;margin-bottom:6px"><strong>Beneficiaries:</strong> ${esc(s.beneficiary)}</p>
              <p style="font-size:0.85rem;margin-bottom:6px"><strong>Key Benefit:</strong> ${esc(s.benefit)}</p>
              <div style="font-size:0.8rem;color:var(--success);font-weight:600">Latest Update: ${esc(s.update)}</div>
            </div>
          `).join("")}
        </div>
      `}
    `;
  }

  function openStudyNote(id) {
    const ch = D.studyChapters.find((x) => x.id === id);
    if (!ch) return;
    const linkedQ = D.questions.find((q) => q.id === ch.linkedPyqId);
    openModal(
      ch.title,
      `<span class="badge badge-primary">${esc(ch.subject)}</span> <span class="badge badge-neutral">${esc(ch.level)} • ${esc(ch.readTime)}</span>`,
      `
        <div class="fact-box" style="margin-top:0">
          <strong>Standard Book & NCERT References:</strong> ${esc(ch.bookRef || "NCERTs & Official Government Handbooks")}
          ${ch.exams ? `<div style="margin-top:6px;font-size:0.8rem"><strong>Relevant Exams:</strong> ${esc(ch.exams.join(", "))}</div>` : ""}
        </div>
        <h4>Overview</h4>
        <p>${esc(ch.summary)}</p>
        <h4>Detailed Study Notes</h4>
        <p style="font-family:var(--font-serif);font-size:0.98rem;line-height:1.65">${esc(ch.fullText || ch.summary)}</p>
        <h4>High-Yield Bullet Points (Exam Revision)</h4>
        <ul style="padding-left:18px;font-size:0.88rem">
          ${ch.bullets.map((b) => `<li style="margin-bottom:6px">${esc(b)}</li>`).join("")}
        </ul>
        <p><strong>Linked Current Affairs:</strong> <span class="badge badge-info">${esc(ch.linkedCA)}</span></p>
        ${linkedQ ? `
          <h4>Practice Question from This Chapter</h4>
          <div class="card" style="background:var(--surface-alt);padding:12px">
            <div style="font-weight:600;margin-bottom:8px;white-space:pre-line">${esc(linkedQ.text)}</div>
            <button class="btn btn-sm btn-primary" onclick="Sankalp.revealInlineAns(this, '${esc(linkedQ.options[linkedQ.correct])}', '${esc(linkedQ.explanation)}')">Reveal Answer</button>
            <div class="inline-ans" style="margin-top:6px;font-size:0.84rem;color:var(--success)"></div>
          </div>
        ` : ""}
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:16px">
          <button class="pdf-btn" onclick="Sankalp.downloadStudyNotePDF('${ch.id}')">↓ Download Full Notes PDF</button>
          <button class="btn btn-success btn-sm" onclick="Sankalp.markChapterDone('${ch.subject}')">✓ Mark Subject Completed</button>
        </div>
      `
    );
  }

  // ---------- 6. PRACTICE, PYQs, MOCK SIMULATOR, MISTAKES & SM-2 ----------
  let pyqFilter = { exam: "ALL", subject: "ALL" };

  function renderPractice() {
    let bodyHtml = "";
    if (practiceTab === "simulator") {
      if (!sim.active) {
        bodyHtml = `
          <div class="card">
            <h3 style="margin-bottom:6px">Full-Pattern Mock Test Simulator (${D.questions.length} High-Yield Qs & PYQs)</h3>
            <p class="section-sub" style="margin-bottom:14px">Real countdown timer, question palette (Answered / Unanswered / Marked for Review), exam-specific negative marking, and automatic mistake capture.</p>
            <div class="grid-3">
              ${D.exams.slice(0, 9).map((e) => `
                <div class="card" style="background:var(--surface-alt)">
                  <h4 style="margin:0 0 4px">${esc(e.short)} Mock Drill</h4>
                  <div style="font-size:0.8rem;color:var(--text-secondary);margin-bottom:10px">
                    +${e.marksPerQ} correct • ${e.negMark ? "−" + e.negMark : "0"} wrong
                  </div>
                  <div style="display:flex;gap:6px;flex-wrap:wrap">
                    <button class="btn btn-primary btn-sm" onclick="Sankalp.startMock('${e.id}', 10, 'ALL')">10 Qs</button>
                    <button class="btn btn-sm" onclick="Sankalp.startMock('${e.id}', 20, 'ALL')">20 Qs</button>
                    <button class="btn btn-sm" onclick="Sankalp.startMock('${e.id}', 99, 'PYQ')">All PYQs</button>
                  </div>
                </div>
              `).join("")}
            </div>
          </div>
        `;
      } else if (sim.finished && sim.result) {
        const r = sim.result;
        bodyHtml = `
          <div class="card" style="margin-bottom:16px">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:10px;margin-bottom:12px">
              <h2 style="margin:0">Mock Result Scorecard — ${esc(getExam(sim.examId).short)}</h2>
              <button class="btn btn-primary btn-sm" onclick="Sankalp.resetSim()">Take Another Test</button>
            </div>
            <div class="grid-4" style="margin-bottom:16px">
              <div class="kpi-card"><div class="kpi-label">Net Score</div><div class="kpi-value">${r.score.toFixed(2)}</div><div class="kpi-sub">Max ${r.maxScore}</div></div>
              <div class="kpi-card"><div class="kpi-label">Accuracy</div><div class="kpi-value" style="color:var(--success)">${r.accuracy}%</div><div class="kpi-sub">${r.correct}✓ / ${r.wrong}✗ / ${r.skip} skip</div></div>
              <div class="kpi-card"><div class="kpi-label">Neg. Marks</div><div class="kpi-value" style="color:var(--danger)">−${r.negDeducted.toFixed(2)}</div><div class="kpi-sub">Auto-calculated</div></div>
              <div class="kpi-card"><div class="kpi-label">Mistakes Saved</div><div class="kpi-value">${r.wrong}</div><div class="kpi-sub">Added to notebook</div></div>
            </div>
            <h4>Detailed Solutions & Wrong-Option Explanations</h4>
            ${sim.questions.map((q, i) => {
              const picked = sim.answers[q.id];
              const isRight = picked === q.correct;
              return `
                <div class="card" style="margin-bottom:10px;border-left:4px solid ${picked === undefined ? "var(--border-strong)" : isRight ? "var(--success)" : "var(--danger)"}">
                  <div style="font-size:0.75rem;color:var(--text-muted);margin-bottom:4px">Q${i + 1} • ${esc(q.subject)} • ${esc(q.type)} ${esc(q.exam)} ${q.year}</div>
                  <div style="font-weight:600;margin-bottom:6px;white-space:pre-line">${esc(q.text)}</div>
                  <div style="font-size:0.84rem;margin-bottom:4px">
                    Your answer: <strong>${picked !== undefined ? esc(q.options[picked]) : "Unattempted"}</strong> •
                    Correct: <strong style="color:var(--success)">${esc(q.options[q.correct])}</strong>
                  </div>
                  <div style="font-size:0.83rem;color:var(--text-secondary)">${esc(q.explanation)}</div>
                  <div style="font-size:0.79rem;color:var(--warning);margin-top:4px"><strong>Why others are wrong:</strong> ${esc(q.wrongNotes)}</div>
                </div>
              `;
            }).join("")}
          </div>
        `;
      } else {
        const q = sim.questions[sim.idx];
        const mm = String(Math.floor(sim.remainingSec / 60)).padStart(2, "0");
        const ss = String(sim.remainingSec % 60).padStart(2, "0");
        const ex = getExam(sim.examId);
        bodyHtml = `
          <div class="sim-layout">
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;flex-wrap:wrap;gap:8px">
                <span class="badge badge-primary">${esc(ex.short)} • Q${sim.idx + 1} of ${sim.questions.length}</span>
                <span class="badge badge-neutral">${esc(q.subject)} • +${ex.marksPerQ} / −${ex.negMark}</span>
              </div>
              <div style="font-size:1rem;font-weight:600;margin-bottom:14px;white-space:pre-line">${esc(q.text)}</div>
              ${q.options.map((opt, oi) => `
                <button class="option-btn ${sim.answers[q.id] === oi ? "selected" : ""}" onclick="Sankalp.pickSimOption('${q.id}', ${oi})">
                  <span style="font-family:var(--font-mono);font-weight:700">${String.fromCharCode(65 + oi)}.</span>
                  <span>${esc(opt)}</span>
                </button>
              `).join("")}
              <div style="display:flex;justify-content:space-between;flex-wrap:wrap;gap:8px;margin-top:14px">
                <div style="display:flex;gap:8px">
                  <button class="btn btn-sm" onclick="Sankalp.toggleMark('${q.id}')">${sim.marked[q.id] ? "Unmark Review" : "Mark for Review"}</button>
                  <button class="btn btn-sm" onclick="Sankalp.clearSimOption('${q.id}')">Clear</button>
                </div>
                <div style="display:flex;gap:8px">
                  <button class="btn btn-sm" ${sim.idx === 0 ? "disabled" : ""} onclick="Sankalp.jumpSim(${sim.idx - 1})">← Prev</button>
                  ${sim.idx < sim.questions.length - 1
                    ? `<button class="btn btn-primary btn-sm" onclick="Sankalp.jumpSim(${sim.idx + 1})">Next →</button>`
                    : `<button class="btn btn-success btn-sm" onclick="Sankalp.submitMock()">Submit Exam</button>`}
                </div>
              </div>
            </div>
            <div class="card">
              <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:6px">
                <span style="font-size:0.78rem;font-weight:700;color:var(--text-muted)">TIME LEFT</span>
                <span id="simTimer" style="font-family:var(--font-mono);font-size:1.2rem;font-weight:800;color:var(--danger)">${mm}:${ss}</span>
              </div>
              <div class="palette-grid">
                ${sim.questions.map((pq, i) => {
                  let cls = "";
                  if (sim.marked[pq.id]) cls = "marked";
                  else if (sim.answers[pq.id] !== undefined) cls = "answered";
                  return `<button class="pal-btn ${cls} ${i === sim.idx ? "current" : ""}" onclick="Sankalp.jumpSim(${i})">${i + 1}</button>`;
                }).join("")}
              </div>
              <div style="font-size:0.74rem;color:var(--text-muted);margin-bottom:12px">Green = Answered • Amber = Marked • Grey = Unattempted</div>
              <button class="btn btn-success" style="width:100%" onclick="Sankalp.submitMock()">Submit & View Solutions</button>
            </div>
          </div>
        `;
      }
    } else if (practiceTab === "pyq") {
      const pyqs = D.questions.filter((q) => {
        if (pyqFilter.exam !== "ALL" && q.exam !== pyqFilter.exam) return false;
        if (pyqFilter.subject !== "ALL" && q.subject !== pyqFilter.subject) return false;
        return true;
      });
      bodyHtml = `
        ${D.pyqArchives ? `
          <div class="card" style="margin-bottom:16px">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
              <strong>Heavy Previous-Year Question Paper Archives (Official & Trusted Portals)</strong>
              <span class="badge badge-info">${D.pyqArchives.length} Verified Portals</span>
            </div>
            <div class="grid-2" style="gap:8px">
              ${D.pyqArchives.map((ar) => `
                <a class="paper-link" style="border-radius:var(--radius-sm);justify-content:space-between;padding:8px 12px" href="${esc(ar.url)}" target="_blank" rel="noopener">
                  <span><strong>${esc(ar.exam)}</strong><br/><span style="font-size:0.74rem;color:var(--text-muted);font-weight:500">${esc(ar.desc)}</span></span>
                  <span class="badge badge-neutral" style="flex-shrink:0">${esc(ar.source)} ↗</span>
                </a>
              `).join("")}
            </div>
          </div>
        ` : ""}
        <div class="filter-bar">
          <div class="field"><label>Exam</label>
            <select class="select" onchange="Sankalp.setPyqFilter('exam', this.value)">
              <option value="ALL">All Exams</option>
              ${[...new Set(D.questions.map((q) => q.exam))].map((ex) => `<option ${pyqFilter.exam === ex ? "selected" : ""}>${esc(ex)}</option>`).join("")}
            </select>
          </div>
          <div class="field"><label>Subject</label>
            <select class="select" onchange="Sankalp.setPyqFilter('subject', this.value)">
              <option value="ALL">All Subjects</option>
              ${[...new Set(D.questions.map((q) => q.subject))].map((s) => `<option ${pyqFilter.subject === s ? "selected" : ""}>${esc(s)}</option>`).join("")}
            </select>
          </div>
          <button class="pdf-btn" style="margin-top:16px" onclick="Sankalp.downloadPyqPDF()">↓ Download PYQ Bank PDF</button>
        </div>
        ${pyqs.map((q) => `
          <div class="card" style="margin-bottom:12px">
            <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:6px">
              <span class="badge badge-primary">${esc(q.type)} • ${esc(q.exam)} ${q.year}</span>
              <span class="badge badge-neutral">${esc(q.subject)}</span>
              <span class="badge badge-info">${esc(q.difficulty)}</span>
            </div>
            <div style="font-weight:600;margin-bottom:10px;white-space:pre-line">${esc(q.text)}</div>
            <div class="grid-2" style="gap:6px;margin-bottom:10px">
              ${q.options.map((o, i) => `<div style="font-size:0.84rem;padding:6px 10px;border:1px solid var(--border);border-radius:6px">${String.fromCharCode(65 + i)}. ${esc(o)}</div>`).join("")}
            </div>
            <button class="btn btn-sm" onclick="Sankalp.revealInlineAns(this, '${esc(q.options[q.correct])}', '${esc(q.explanation)} | Wrong options: ${esc(q.wrongNotes)}')">Show Verified Answer & Explanation</button>
            <div class="inline-ans" style="margin-top:8px;font-size:0.84rem;color:var(--success)"></div>
          </div>
        `).join("")}
      `;
    } else if (practiceTab === "mistakes") {
      const list = state.mistakes;
      bodyHtml = list.length === 0 ? `
        <div class="card">
          <h3>My Mistakes Notebook</h3>
          <p class="section-sub">Any question you get wrong in the Mock Simulator is automatically saved here with the exact reason & retry schedule.</p>
          <button class="btn btn-primary btn-sm" onclick="Sankalp.startMock('${state.primaryExam}')">Take a Quick Mock Drill</button>
        </div>
      ` : list.map((m, idx) => {
        const q = D.questions.find((x) => x.id === m.questionId);
        if (!q) return "";
        return `
          <div class="card" style="margin-bottom:12px;border-left:4px solid ${m.mastered ? "var(--success)" : "var(--danger)"}">
            <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;margin-bottom:6px">
              <span class="badge ${m.mastered ? "badge-success" : "badge-danger"}">${m.mastered ? "Mastered" : "Needs Revision"} • ${esc(q.subject)}</span>
              <button class="btn btn-sm" onclick="Sankalp.toggleMastered(${idx})">${m.mastered ? "Re-queue" : "Mark Mastered ✓"}</button>
            </div>
            <div style="font-weight:600;margin-bottom:6px;white-space:pre-line">${esc(q.text)}</div>
            <div style="font-size:0.84rem;color:var(--danger)">Your wrong pick: ${esc(q.options[m.picked] || "—")}</div>
            <div style="font-size:0.84rem;color:var(--success)">Correct: ${esc(q.options[q.correct])}</div>
            <div style="font-size:0.82rem;color:var(--text-secondary);margin-top:4px">${esc(q.explanation)}</div>
          </div>
        `;
      }).join("");
    } else if (practiceTab === "flashcards") {
      const fc = D.flashcards[fcIdx % D.flashcards.length];
      const fcs = state.flashcardState[fc.id] || { interval: 1, ease: 2.5 };
      bodyHtml = `
        <div style="text-align:center;margin-bottom:10px;font-size:0.84rem;color:var(--text-muted)">
          Card ${(fcIdx % D.flashcards.length) + 1} of ${D.flashcards.length} • SM-2 Interval: ${fcs.interval} day(s) • Click card to flip
        </div>
        <div class="flashcard-stage">
          <div class="flashcard" onclick="Sankalp.flipCard()">
            <span class="badge badge-primary" style="margin-bottom:12px">${esc(fc.subject)} • ${fcFlipped ? "ANSWER" : "PROMPT"}</span>
            <div style="font-family:var(--font-serif);font-size:1.25rem;font-weight:700">${esc(fcFlipped ? fc.back : fc.front)}</div>
          </div>
        </div>
        <div style="display:flex;justify-content:center;gap:8px;flex-wrap:wrap">
          <button class="btn btn-danger btn-sm" onclick="Sankalp.rateCard('${fc.id}', 1)">Again (1d)</button>
          <button class="btn btn-accent btn-sm" onclick="Sankalp.rateCard('${fc.id}', 3)">Hard</button>
          <button class="btn btn-primary btn-sm" onclick="Sankalp.rateCard('${fc.id}', 4)">Good</button>
          <button class="btn btn-success btn-sm" onclick="Sankalp.rateCard('${fc.id}', 5)">Easy</button>
        </div>
      `;
    }

    document.getElementById("view-practice").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Practice, PYQ Bank & Smart Revision</h1>
          <p class="section-sub">Exam-realistic simulator, negative marking, wrong-option explanations, Mistake Notebook & SM-2 Flashcards</p>
        </div>
      </div>
      <div class="subtabs">
        <button class="subtab ${practiceTab === "simulator" ? "active" : ""}" onclick="Sankalp.setPracticeTab('simulator')">Mock Test Simulator</button>
        <button class="subtab ${practiceTab === "pyq" ? "active" : ""}" onclick="Sankalp.setPracticeTab('pyq')">PYQ & Question Bank (${D.questions.length})</button>
        <button class="subtab ${practiceTab === "mistakes" ? "active" : ""}" onclick="Sankalp.setPracticeTab('mistakes')">My Mistakes (${state.mistakes.filter((m) => !m.mastered).length})</button>
        <button class="subtab ${practiceTab === "flashcards" ? "active" : ""}" onclick="Sankalp.setPracticeTab('flashcards')">Flashcards (SM-2)</button>
      </div>
      ${bodyHtml}
    `;
  }

  // ---------- 7. AI TUTOR & MAINS ANSWER WRITING ----------
  let aiMode = "UPSC Tutor";
  let mainsIdx = 0;

  function renderAI() {
    const mp = D.mainsPrompts[mainsIdx];
    const draft = state.mainsDrafts[mp.id] || "";
    const wc = draft.trim() ? draft.trim().split(/\s+/).length : 0;

    document.getElementById("view-ai").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">AI Exam Tutor & Mains Answer Writing</h1>
          <p class="section-sub">Grounded in SankalpPrep's verified knowledge base with exam-specific tutor modes & rubric evaluation</p>
        </div>
      </div>
      <div class="subtabs">
        <button class="subtab ${aiTab === "chat" ? "active" : ""}" onclick="Sankalp.setAiTab('chat')">AI Doubt Tutor</button>
        <button class="subtab ${aiTab === "mains" ? "active" : ""}" onclick="Sankalp.setAiTab('mains')">Mains Answer Writing & Evaluation</button>
      </div>

      ${aiTab === "chat" ? `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:10px">
            <div class="chip-row">
              ${["UPSC Tutor", "SSC Tutor", "Banking Tutor", "State PSC Tutor", "Railway Tutor"].map((m) => `<button class="chip ${aiMode === m ? "active" : ""}" onclick="Sankalp.setAiMode('${m}')">${m}</button>`).join("")}
            </div>
            <span class="badge badge-success">Grounded + Source Refs</span>
          </div>
          <div class="chat-log" id="aiChatLog">
            ${aiChatHistory.map((m) => `<div class="chat-msg ${m.role}">${esc(m.text)}</div>`).join("")}
          </div>
          <div class="chip-row" style="margin-bottom:10px">
            <button class="btn btn-sm" onclick="Sankalp.quickAsk('Explain RBI Repo Rate and MPC trap points')">Explain RBI MPC</button>
            <button class="btn btn-sm" onclick="Sankalp.quickAsk('Explain Fundamental Rights Articles 20, 21 and Writs')">Fundamental Rights</button>
            <button class="btn btn-sm" onclick="Sankalp.quickAsk('Compare ISRO PSLV, LVM3 and Semi-cryogenic engines')">ISRO Engines</button>
            <button class="btn btn-sm" onclick="Sankalp.quickAsk('Generate 2 practice MCQs on Polity')">Generate MCQs</button>
          </div>
          <div style="display:flex;gap:8px">
            <input id="aiInput" class="input" style="flex:1" placeholder="Ask any exam doubt, request MCQs, or compare topics..." onkeydown="if(event.key==='Enter') Sankalp.sendAi()" />
            <button class="btn btn-primary" onclick="Sankalp.sendAi()">Ask Tutor</button>
          </div>
        </div>
      ` : `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px">
            <div class="chip-row">
              ${D.mainsPrompts.map((p, i) => `<button class="chip ${i === mainsIdx ? "active" : ""}" onclick="Sankalp.setMainsIdx(${i})">${esc(p.paper)}</button>`).join("")}
            </div>
            <span class="badge badge-info">Word Count: <span id="mainsWc">${wc}</span> / ${mp.wordLimit}</span>
          </div>
          <div class="fact-box" style="margin-top:0">
            <strong>Prompt:</strong> ${esc(mp.question)}
          </div>
          <textarea class="textarea" rows="8" placeholder="Write your structured answer (Introduction → Body with keywords/data → Challenges → Way Forward)..." oninput="Sankalp.saveMainsDraft('${mp.id}', this.value)">${esc(draft)}</textarea>
          <div style="display:flex;gap:10px;margin-top:12px;flex-wrap:wrap">
            <button class="btn btn-primary" onclick="Sankalp.evaluateMains('${mp.id}')">Evaluate Answer Structure & Keywords</button>
            <button class="btn" onclick="toast('Draft autosaved locally & to cloud')">Draft Autosaved ✓</button>
          </div>
          <div id="mainsEvalOut" style="margin-top:14px"></div>
        </div>
      `}
    `;
    const log = document.getElementById("aiChatLog");
    if (log) log.scrollTop = log.scrollHeight;
  }

  // ---------- 8. STUDENT DASHBOARD ----------
  function renderDashboard() {
    const sylPct = calcSyllabusPct();
    const acc = calcOverallAccuracy();
    const pendingMistakes = state.mistakes.filter((m) => !m.mastered).length;
    const dueCards = D.flashcards.length;

    document.getElementById("view-dashboard").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Aspirant Dashboard & Cloud Sync</h1>
          <p class="section-sub">Your personal headquarters for progress, bookmarks, saved vacancies & backups</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="btn btn-sm" onclick="Sankalp.exportProgress()">Export Backup JSON</button>
          <button class="btn btn-primary btn-sm" onclick="Sankalp.navigate('exams')">Edit Target Exams</button>
        </div>
      </div>

      <div class="grid-4" style="margin-bottom:18px">
        <div class="kpi-card"><div class="kpi-label">Syllabus Completed</div><div class="kpi-value">${sylPct}%</div><div class="kpi-sub">${state.selectedExams.join(", ")}</div></div>
        <div class="kpi-card"><div class="kpi-label">Avg Quiz Accuracy</div><div class="kpi-value" style="color:var(--success)">${acc}%</div><div class="kpi-sub">${state.quizHistory.length} attempt(s)</div></div>
        <div class="kpi-card"><div class="kpi-label">Study Streak</div><div class="kpi-value">${state.streak}d</div><div class="kpi-sub">Consistent daily recall</div></div>
        <div class="kpi-card"><div class="kpi-label">Mistakes / Cards</div><div class="kpi-value">${pendingMistakes} / ${dueCards}</div><div class="kpi-sub">Ready for revision</div></div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3 style="margin-bottom:10px">Bookmarked Current Affairs (${state.bookmarks.length})</h3>
          ${state.bookmarks.length ? state.bookmarks.map((id) => {
            const a = D.articles.find((x) => x.id === id);
            return a ? `<div class="task-row" style="cursor:pointer" onclick="Sankalp.openArticle('${a.id}')"><div class="task-title">${esc(artTitle(a))}</div><span class="badge badge-primary">${esc(a.gsPaper)}</span></div>` : "";
          }).join("") : `<p class="section-sub">Bookmark any article to keep it here for quick revision.</p>`}
        </div>
        <div class="card">
          <h3 style="margin-bottom:10px">Saved Government Jobs (${state.savedJobs.length})</h3>
          ${state.savedJobs.length ? state.savedJobs.map((id) => {
            const j = D.jobs.find((x) => x.id === id);
            return j ? `<div class="task-row" style="cursor:pointer" onclick="Sankalp.openJob('${j.id}')"><div><div class="task-title">${esc(j.title)}</div><div class="task-meta">Last Date: ${esc(j.lastDate)}</div></div><span class="badge badge-warning">Saved</span></div>` : "";
          }).join("") : `<p class="section-sub">Save vacancies in the Jobs Centre to track application deadlines.</p>`}
        </div>
      </div>

      <div class="card" style="margin-top:16px">
        <h3 style="margin-bottom:10px">Recent Mock Test History</h3>
        ${state.quizHistory.length ? `
          <div class="table-wrap">
            <table>
              <thead><tr><th>Date</th><th>Exam</th><th>Score</th><th>Accuracy</th><th>Neg. Marks</th></tr></thead>
              <tbody>
                ${state.quizHistory.slice().reverse().map((h) => `
                  <tr><td>${esc(h.date)}</td><td><strong>${esc(h.exam)}</strong></td><td>${h.score.toFixed(2)} / ${h.total}</td><td><span class="badge badge-success">${h.accuracy}%</span></td><td>−${h.negDeducted.toFixed(2)}</td></tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        ` : `<p class="section-sub">Complete a mock test in Practice & PYQs to see your trend table.</p>`}
      </div>
    `;
  }

  // ---------- 9. ADMIN CONTROL PANEL ----------
  function renderAdmin() {
    document.getElementById("view-admin").innerHTML = `
      <div class="section-header">
        <div>
          <h1 class="section-title">Admin Control Panel & Auto-Update Engine</h1>
          <p class="section-sub">Source health monitoring, canonical news processing queue, quality verification & audit logs</p>
        </div>
        <button class="btn btn-primary" onclick="Sankalp.adminSyncNow()">↻ Sync All Active Sources Now</button>
      </div>

      <div class="grid-4" style="margin-bottom:18px">
        <div class="kpi-card"><div class="kpi-label">Active Sources</div><div class="kpi-value">${adminData.sources.filter((s) => s.status === "active").length}/${adminData.sources.length}</div><div class="kpi-sub">RSS / Gov / Exam Boards</div></div>
        <div class="kpi-card"><div class="kpi-label">Items Today</div><div class="kpi-value">${adminData.sources.reduce((a, b) => a + (b.items_today || 0), 0)}</div><div class="kpi-sub">Deduplicated canonical events</div></div>
        <div class="kpi-card"><div class="kpi-label">Review Queue</div><div class="kpi-value">${adminData.queue.length}</div><div class="kpi-sub">Pipeline awaiting publish</div></div>
        <div class="kpi-card"><div class="kpi-label">Backend Status</div><div class="kpi-value" style="color:${API_ONLINE ? "var(--success)" : "var(--warning)"}">${API_ONLINE ? "Live" : "Local"}</div><div class="kpi-sub">${API_ONLINE ? "FastAPI + SQLite connected" : "Standalone preview mode"}</div></div>
      </div>

      <div class="card" style="margin-bottom:16px">
        <h3 style="margin-bottom:10px">News Processing Pipeline Queue</h3>
        <div class="table-wrap">
          <table>
            <thead><tr><th>Headline</th><th>Source</th><th>Category</th><th>Stage</th><th>Quality</th><th>Actions</th></tr></thead>
            <tbody>
              ${adminData.queue.map((q) => `
                <tr>
                  <td style="font-weight:600;max-width:300px">${esc(q.headline)}</td>
                  <td>${esc(q.source)}</td>
                  <td>${esc(q.category)}</td>
                  <td><span class="badge badge-info">${esc(q.stage)}</span></td>
                  <td><span class="badge ${q.quality === "verified" ? "badge-success" : q.quality === "conflicting" || q.quality === "needs_correction" ? "badge-danger" : "badge-warning"}">${esc(q.quality)}</span></td>
                  <td style="white-space:nowrap">
                    <button class="btn btn-sm btn-success" onclick="Sankalp.queueAction('${q.id}', 'approve')">Approve</button>
                    <button class="btn btn-sm" onclick="Sankalp.queueAction('${q.id}', 'advance')">Next Stage</button>
                    <button class="btn btn-sm btn-danger" onclick="Sankalp.queueAction('${q.id}', 'needs_correction')">Flag</button>
                  </td>
                </tr>
              `).join("")}
            </tbody>
          </table>
        </div>
      </div>

      <div class="grid-2">
        <div class="card">
          <h3 style="margin-bottom:10px">Source Health Management</h3>
          <div class="table-wrap">
            <table>
              <thead><tr><th>Source</th><th>Type</th><th>Interval</th><th>Status</th><th>Today</th><th>Toggle</th></tr></thead>
              <tbody>
                ${adminData.sources.map((s) => `
                  <tr>
                    <td><strong>${esc(s.name)}</strong></td>
                    <td>${esc(s.source_type)}</td>
                    <td style="font-family:var(--font-mono)">${s.fetch_interval_min}m</td>
                    <td><span class="badge ${s.status === "active" ? "badge-success" : s.status === "warning" ? "badge-warning" : "badge-neutral"}">${esc(s.status)}</span></td>
                    <td>${s.items_today}</td>
                    <td><button class="btn btn-sm" onclick="Sankalp.toggleSource('${s.id}')">${s.status === "active" ? "Pause" : "Resume"}</button></td>
                  </tr>
                `).join("")}
              </tbody>
            </table>
          </div>
        </div>
        <div class="card">
          <h3 style="margin-bottom:10px">Audit Log & Error Reports (${adminData.reports.length})</h3>
          ${adminData.audit.slice(0, 8).map((a) => `
            <div class="task-row">
              <div><div class="task-title">${esc(a.action)}</div><div class="task-meta">${esc(a.actor)} • ${esc(a.target)}</div></div>
              <span style="font-size:0.72rem;color:var(--text-muted)">${esc(a.created_at)}</span>
            </div>
          `).join("")}
        </div>
      </div>
    `;
  }

  // ---------- Global Search ----------
  function setupGlobalSearch() {
    const input = document.getElementById("globalSearchInput");
    const box = document.getElementById("globalSearchResults");
    if (!input || !box) return;

    input.addEventListener("input", () => {
      const q = input.value.trim().toLowerCase();
      if (!q) {
        box.classList.remove("open");
        box.innerHTML = "";
        return;
      }
      const hits = [];
      D.articles.forEach((a) => {
        if ((a.title + " " + a.summary + " " + a.subCategory).toLowerCase().includes(q)) {
          hits.push({ type: "Current Affairs", title: a.title, act: () => openArticle(a.id) });
        }
      });
      D.jobs.forEach((j) => {
        if ((j.title + " " + j.org + " " + j.sector).toLowerCase().includes(q)) {
          hits.push({ type: "Government Job", title: j.title, act: () => openJob(j.id) });
        }
      });
      D.schemes.forEach((s) => {
        if ((s.name + " " + s.ministry + " " + s.sector).toLowerCase().includes(q)) {
          hits.push({ type: "Scheme", title: s.name, act: () => { studyTab = "schemes"; schemeQuery = s.name; navigate("study"); } });
        }
      });
      D.questions.forEach((pq) => {
        if ((pq.text + " " + pq.subject + " " + pq.exam).toLowerCase().includes(q)) {
          hits.push({ type: `PYQ / MCQ (${pq.exam})`, title: pq.text.slice(0, 72) + "...", act: () => { practiceTab = "pyq"; navigate("practice"); } });
        }
      });
      D.taxonomy.forEach((g) => {
        g.items.forEach((it) => {
          if (it.toLowerCase().includes(q)) {
            hits.push({ type: `Category ${g.code}`, title: it, act: () => { caTab = "taxonomy"; navigate("ca"); } });
          }
        });
      });

      const shown = hits.slice(0, 10);
      box.innerHTML = shown.length
        ? shown.map((h, i) => `<div class="search-item" data-hi="${i}"><span class="search-item-meta">${esc(h.type)}</span><span class="search-item-title">${esc(h.title)}</span></div>`).join("")
        : `<div class="search-item"><span class="search-item-title">No results for "${esc(input.value)}"</span></div>`;
      box.classList.add("open");
      box.querySelectorAll("[data-hi]").forEach((el) => {
        el.addEventListener("click", () => {
          const item = shown[Number(el.dataset.hi)];
          box.classList.remove("open");
          input.value = "";
          if (item) item.act();
        });
      });
    });

    document.addEventListener("click", (e) => {
      if (!e.target.closest(".global-search")) box.classList.remove("open");
    });

    document.addEventListener("keydown", (e) => {
      if (e.key === "/" && !["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement.tagName)) {
        e.preventDefault();
        input.focus();
      } else if (e.key === "Escape") {
        closeModal();
        box.classList.remove("open");
      }
    });
  }

  // ---------- Public Action API ----------
  window.Sankalp = {
    navigate,
    openArticle,
    openJob,
    setPrimaryExam(id) {
      state.primaryExam = id;
      const ex = getExam(id);
      state.examDate = ex.nextExamDate;
      if (!state.selectedExams.includes(id)) state.selectedExams.push(id);
      saveState();
      renderCurrentView();
      toast(`Target exam updated to ${ex.short} (${ex.primaryMonths}m primary window)`);
    },
    setExamDate(val) {
      state.examDate = val;
      saveState();
      renderHome();
    },
    toggleTask(id) {
      state.dailyTasksDone[id] = !state.dailyTasksDone[id];
      saveState();
      renderHome();
    },
    toggleBookmark(id) {
      const idx = state.bookmarks.indexOf(id);
      if (idx >= 0) { state.bookmarks.splice(idx, 1); toast("Bookmark removed"); }
      else { state.bookmarks.push(id); toast("Saved to Bookmarks"); }
      saveState();
      if (currentView === "ca" || currentView === "home" || currentView === "dashboard") renderCurrentView();
    },
    toggleSavedJob(id) {
      const idx = state.savedJobs.indexOf(id);
      if (idx >= 0) { state.savedJobs.splice(idx, 1); toast("Removed from Saved Jobs"); }
      else { state.savedJobs.push(id); toast("Vacancy saved to Dashboard"); }
      saveState();
      if (currentView === "jobs" || currentView === "dashboard") renderCurrentView();
    },
    saveNote(id, text) {
      state.notes[id] = text;
      saveState();
    },
    setCaTab(tab) { caTab = tab; renderCA(); },
    setCaFilter(k, v) { caFilters[k] = v; renderCA(); },
    filterTaxonomy(q) {
      const ql = q.toLowerCase();
      document.querySelectorAll("#taxonomyList .tax-group").forEach((grp) => {
        const pills = grp.querySelectorAll(".tax-pill");
        let any = false;
        pills.forEach((p) => {
          const match = !ql || p.textContent.toLowerCase().includes(ql);
          p.style.display = match ? "" : "none";
          if (match) any = true;
        });
        grp.style.display = any ? "" : "none";
        if (ql && any) grp.classList.add("open");
      });
    },
    clearCaFilters() {
      caFilters = { exam: "ALL", cat: "ALL", level: "ALL", date: "ALL", q: "" };
      renderCA();
    },
    setFocusedExam(id) {
      focusedExamId = id;
      state.primaryExam = id;
      if (!state.selectedExams.includes(id)) state.selectedExams.push(id);
      saveState();
      renderExams();
    },
    jumpToCASector(examId, sectorCode) {
      caFilters = { exam: examId, cat: sectorCode, level: "ALL", date: "ALL", q: "" };
      caTab = "feed";
      navigate("ca");
    },
    setStudyExam(id) { studyExamFilter = id; renderStudy(); },
    openStudyNote,
    markChapterDone(subject) {
      const targetKey = state.primaryExam;
      const ex = getExam(targetKey);
      const match = ex.subjects.find((s) => s.toLowerCase().includes(subject.toLowerCase().split(" ")[0])) || subject;
      state.syllabusStatus[match + "|" + targetKey] = "Completed";
      saveState();
      toast(`Marked "${match}" as Completed in ${ex.short} Syllabus!`);
    },
    downloadArticlePDF(id) {
      const a = D.articles.find((x) => x.id === id);
      if (!a || !window.downloadSankalpPDF) return;
      window.downloadSankalpPDF(
        `sankalpprep-${a.id}.pdf`,
        a.title,
        `Sector ${a.category} (${a.subCategory}) | Event: ${a.eventDate} | Source: ${a.newspaperDoc || a.source}`,
        [
          { heading: "Short Summary", lines: [a.summary] },
          { heading: "Why in the News", lines: [a.whyInNews] },
          { heading: "Prelims Fact Box", lines: [...a.prelimsFacts, `EXAM TRAP: ${a.trapPoint}`] },
          { heading: "Mains Analysis", lines: [`Background: ${a.mainsAnalysis.background}`, `Key Points: ${a.mainsAnalysis.keyPoints}`, `Challenges: ${a.mainsAnalysis.challenges}`, `Way Forward: ${a.mainsAnalysis.wayForward}`] },
          { heading: "Static Linkage & One-Liner", lines: [`Static: ${a.staticLink}`, `One-Liner: ${a.oneLiner}`] },
        ]
      );
      toast("Downloaded article PDF!");
    },
    downloadFilteredCAPDF() {
      const list = D.articles.filter((a) => {
        if (caFilters.exam !== "ALL" && !a.exams.includes(caFilters.exam)) return false;
        if (caFilters.cat !== "ALL" && a.category !== caFilters.cat) return false;
        if (caFilters.level !== "ALL" && a.level !== caFilters.level) return false;
        if (caFilters.date !== "ALL" && a.eventDate !== caFilters.date) return false;
        return true;
      });
      const sections = (list.length ? list : D.articles).map((a, i) => ({
        heading: `${i + 1}. [${a.category}] ${a.title} (${a.eventDate})`,
        lines: [
          `Source: ${a.newspaperDoc || a.source} | Exams: ${a.exams.join(", ")}`,
          `Summary: ${a.summary}`,
          `One-Liner: ${a.oneLiner}`,
          `Trap: ${a.trapPoint}`,
        ],
      }));
      window.downloadSankalpPDF(
        `sankalpprep-current-affairs-${caFilters.cat}-${caFilters.date}.pdf`,
        "SankalpPrep Current Affairs Compilation",
        `Exam: ${caFilters.exam} | Sector: ${caFilters.cat} | Date: ${caFilters.date} | Total Posts: ${sections.length}`,
        sections
      );
      toast(`Downloaded ${sections.length} current affairs posts as PDF!`);
    },
    downloadOneLinersPDF() {
      window.downloadSankalpPDF(
        "sankalpprep-one-liners.pdf",
        "SankalpPrep Rapid One-Liners Digest",
        "High-yield facts from The Hindu, Indian Express, Eenadu, ET, Business Standard & PIB",
        [{ heading: "Exam-Ready One-Liners", lines: D.articles.map((a, i) => `${i + 1}. [${a.category}] ${a.oneLiner} (Source: ${a.source}, ${a.eventDate})`) }]
      );
      toast("Downloaded One-Liners PDF!");
    },
    downloadMagazinePDF(id) {
      const m = D.magazines.find((x) => x.id === id) || D.magazines[0];
      const sections = D.articles.map((a, i) => ({
        heading: `${i + 1}. [${a.category} - ${a.subCategory}] ${a.title}`,
        lines: [`Date: ${a.eventDate} | Source: ${a.newspaperDoc || a.source}`, a.summary, `Prelims Fact: ${a.prelimsFacts[0] || ""}`, `Trap: ${a.trapPoint}`],
      }));
      window.downloadSankalpPDF(`sankalpprep-${m.id}.pdf`, m.title, `${m.type} | ${m.period} | Exam: ${m.exam}`, sections);
      toast(`Downloaded ${m.title} PDF!`);
    },
    downloadTaxonomyPDF() {
      const sections = D.taxonomy.map((g) => ({
        heading: `${g.code}. ${g.title} (${g.items.length} categories)`,
        lines: [g.items.join(", ")],
      }));
      window.downloadSankalpPDF("sankalpprep-320-categories-taxonomy.pdf", "SankalpPrep 320-Category Master Taxonomy (A-Q)", "Complete Indian Government Exam Current Affairs Classification", sections);
      toast("Downloaded 320-Category Taxonomy PDF!");
    },
    downloadExamGuidePDF(id) {
      const ex = getExam(id);
      const g = (D.examGuides && D.examGuides[id]) || {};
      window.downloadSankalpPDF(
        `sankalpprep-guide-${id.toLowerCase()}.pdf`,
        `${ex.name} - Complete Top-to-Bottom Guide`,
        `CA Window: ${ex.primaryMonths}m primary / ${ex.extendedMonths}m archive | Official: ${ex.officialUrl}`,
        [
          { heading: "Overview & Eligibility", lines: [g.overview || ex.priority, `Eligibility: ${g.eligibility || "Degree"}`, `Age & Relaxation: ${g.ageRelaxation || "Per official rules"}`, `Pay Scale: ${g.payScale || "Pay Matrix"}`] },
          { heading: "Exam Pattern & Negative Marking", lines: [...(g.stagesDetail || [ex.pattern]), `Negative Marking: ${ex.negMark ? "-" + ex.negMark : "None"}`, `Cutoff Guidance: ${ex.cutoffHint}`] },
          { heading: "Syllabus Modules", lines: [ex.subjects.join(", ")] },
          { heading: "Recommended Books & Newspapers", lines: [g.books || "NCERTs + The Hindu / Indian Express / Eenadu"] },
        ]
      );
      toast(`Downloaded ${ex.short} Complete Guide PDF!`);
    },
    downloadStudyNotePDF(id) {
      const ch = D.studyChapters.find((x) => x.id === id);
      if (!ch) return;
      window.downloadSankalpPDF(
        `sankalpprep-notes-${ch.id}.pdf`,
        `${ch.subject}: ${ch.title}`,
        `References: ${ch.bookRef || "NCERT"} | Exams: ${(ch.exams || []).join(", ")}`,
        [
          { heading: "Overview", lines: [ch.summary] },
          { heading: "Detailed Study Notes", lines: [ch.fullText || ch.summary] },
          { heading: "High-Yield Exam Bullets", lines: ch.bullets.map((b) => `- ${b}`) },
          { heading: "Linked Current Affairs", lines: [ch.linkedCA] },
        ]
      );
      toast("Downloaded Study Notes PDF!");
    },
    downloadPyqPDF() {
      const pyqs = D.questions.filter((q) => {
        if (pyqFilter.exam !== "ALL" && q.exam !== pyqFilter.exam) return false;
        if (pyqFilter.subject !== "ALL" && q.subject !== pyqFilter.subject) return false;
        return true;
      });
      const sections = pyqs.map((q, i) => ({
        heading: `Q${i + 1}. [${q.type} ${q.exam} ${q.year}] ${q.subject}`,
        lines: [q.text, ...q.options.map((o, oi) => `${String.fromCharCode(65 + oi)}. ${o}`), `Answer: ${String.fromCharCode(65 + q.correct)}. ${q.options[q.correct]}`, `Explanation: ${q.explanation}`],
      }));
      window.downloadSankalpPDF("sankalpprep-pyq-bank.pdf", "SankalpPrep PYQ & Practice Question Bank", `Exam Filter: ${pyqFilter.exam} | Subject: ${pyqFilter.subject} | ${pyqs.length} Questions`, sections);
      toast(`Downloaded ${pyqs.length} PYQs as PDF!`);
    },
    printMagazine(id) {
      this.downloadMagazinePDF(id);
    },
    revealInlineAns(btn, ans, expl) {
      const out = btn.parentElement.parentElement.querySelector(".inline-ans");
      if (out) out.innerHTML = `<strong>✓ ${esc(ans)}</strong> — ${esc(expl)}`;
    },
    setJobsTab(t) { jobsTab = t; renderJobs(); },
    setElig(k, v) { eligInput[k] = v; renderJobs(); },
    toggleSelectedExam(id) {
      const i = state.selectedExams.indexOf(id);
      if (i >= 0 && state.selectedExams.length > 1) state.selectedExams.splice(i, 1);
      else if (i < 0) state.selectedExams.push(id);
      saveState();
      renderExams();
    },
    setSyllabusStatus(key, val) {
      state.syllabusStatus[key] = val;
      saveState();
      renderExams();
    },
    setStudyTab(t) { studyTab = t; renderStudy(); },
    setSchemeFilter(k, v) {
      if (k === "q") schemeQuery = v;
      else schemeSector = v;
      renderStudy();
    },
    setPracticeTab(t) { practiceTab = t; renderPractice(); },
    setPyqFilter(k, v) { pyqFilter[k] = v; renderPractice(); },
    startMock(examId, count, mode) {
      if (sim.timerId) clearInterval(sim.timerId);
      const qCount = count || 10;
      let pool = [...D.questions];
      if (mode === "PYQ") pool = pool.filter((q) => q.type === "PYQ");
      const chosen = pool.slice(0, Math.min(qCount, pool.length));
      const sec = Math.max(600, chosen.length * 60);
      sim = {
        active: true,
        examId: examId || state.primaryExam,
        questions: chosen,
        answers: {},
        marked: {},
        idx: 0,
        remainingSec: sec,
        timerId: null,
        finished: false,
        result: null,
      };
      practiceTab = "simulator";
      navigate("practice");
      sim.timerId = setInterval(() => {
        if (!sim.active || sim.finished) return clearInterval(sim.timerId);
        sim.remainingSec -= 1;
        const el = document.getElementById("simTimer");
        if (el) {
          el.textContent = `${String(Math.floor(sim.remainingSec / 60)).padStart(2, "0")}:${String(sim.remainingSec % 60).padStart(2, "0")}`;
        }
        if (sim.remainingSec <= 0) window.Sankalp.submitMock();
      }, 1000);
    },
    pickSimOption(qid, oi) { sim.answers[qid] = oi; renderPractice(); },
    clearSimOption(qid) { delete sim.answers[qid]; renderPractice(); },
    toggleMark(qid) { sim.marked[qid] = !sim.marked[qid]; renderPractice(); },
    jumpSim(i) { sim.idx = Math.max(0, Math.min(sim.questions.length - 1, i)); renderPractice(); },
    submitMock() {
      if (sim.timerId) clearInterval(sim.timerId);
      const ex = getExam(sim.examId);
      let correct = 0, wrong = 0, skip = 0;
      sim.questions.forEach((q) => {
        const picked = sim.answers[q.id];
        if (picked === undefined) skip++;
        else if (picked === q.correct) correct++;
        else {
          wrong++;
          if (!state.mistakes.some((m) => m.questionId === q.id)) {
            state.mistakes.unshift({ questionId: q.id, picked, timestamp: Date.now(), mastered: false });
          }
        }
      });
      const negDeducted = wrong * ex.negMark;
      const score = correct * ex.marksPerQ - negDeducted;
      const maxScore = sim.questions.length * ex.marksPerQ;
      const accuracy = correct + wrong ? Math.round((correct / (correct + wrong)) * 100) : 0;
      sim.finished = true;
      sim.result = { correct, wrong, skip, score, maxScore, negDeducted, accuracy };
      state.quizHistory.push({
        date: new Date().toISOString().slice(0, 10),
        exam: ex.short,
        score,
        total: maxScore,
        accuracy,
        negDeducted,
      });
      saveState();
      renderPractice();
      toast(`Submitted! Score ${score.toFixed(2)}/${maxScore} (${accuracy}% accuracy)`);
    },
    resetSim() {
      if (sim.timerId) clearInterval(sim.timerId);
      sim.active = false;
      sim.finished = false;
      renderPractice();
    },
    toggleMastered(idx) {
      if (state.mistakes[idx]) {
        state.mistakes[idx].mastered = !state.mistakes[idx].mastered;
        saveState();
        renderPractice();
      }
    },
    flipCard() { fcFlipped = !fcFlipped; renderPractice(); },
    rateCard(id, quality) {
      const prev = state.flashcardState[id] || { interval: 1, ease: 2.5 };
      let interval = prev.interval;
      let ease = Math.max(1.3, prev.ease + (0.1 - (5 - quality) * (0.08 + (5 - quality) * 0.02)));
      if (quality < 3) interval = 1;
      else interval = prev.interval === 1 ? 3 : Math.round(prev.interval * ease);
      state.flashcardState[id] = { interval, ease, due: Date.now() + interval * 86400000 };
      saveState();
      fcIdx += 1;
      fcFlipped = false;
      renderPractice();
      toast(`Scheduled next review in ${interval} day(s)`);
    },
    setAiTab(t) { aiTab = t; renderAI(); },
    setAiMode(m) { aiMode = m; renderAI(); },
    quickAsk(q) {
      const inp = document.getElementById("aiInput");
      if (inp) inp.value = q;
      this.sendAi();
    },
    async sendAi() {
      const inp = document.getElementById("aiInput");
      if (!inp) return;
      const q = inp.value.trim();
      if (!q) return;
      aiChatHistory.push({ role: "user", text: q });
      inp.value = "";
      renderAI();

      let reply = "";
      if (API_ONLINE) {
        try {
          const res = await fetch("/api/ai-tutor", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ question: q, mode: aiMode, language: state.lang }),
          });
          if (res.ok) {
            const d = await res.json();
            reply = d.answer + "\n\nSources: " + (d.sources || []).join(" • ");
          }
        } catch (_) {}
      }
      if (!reply) {
        const ql = q.toLowerCase();
        if (ql.includes("rbi") || ql.includes("repo") || ql.includes("mpc")) {
          reply = `[${aiMode}] Monetary Policy Committee (MPC, 6 members under Sec 45ZB, RBI Act 1934) targets 4% ± 2% CPI. Governor has a casting vote in a tie (no veto). SDF allows surplus parking without collateral.\n\nSources: RBI Act 1934 • MPC Statement`;
        } else if (ql.includes("fundamental") || ql.includes("article") || ql.includes("writ")) {
          reply = `[${aiMode}] Fundamental Rights (Part III, Art. 12–35): Art. 32 (SC) protects only FRs; Art. 226 (HC) protects FRs + other legal rights. Articles 20 & 21 can never be suspended even during National Emergency (44th Amendment, 1978).\n\nSources: Constitution of India`;
        } else if (ql.includes("isro") || ql.includes("cryogenic") || ql.includes("pslv")) {
          reply = `[${aiMode}] PSLV = 4-stage workhorse (SSO/Polar). LVM3 = heavy-lift with CE-20 cryogenic stage (LH2+LOX). Semi-cryogenic replaces LH2 with refined kerosene (RP-1) + LOX for higher density and thrust.\n\nSources: ISRO Press Archive`;
        } else {
          reply = `[${aiMode}] Structured Answer for "${q}":\n• Define the constitutional/statutory anchor.\n• Prelims facts: Nodal ministry, launch year, numeric limits, traps.\n• Mains angle: Background → Impact → Challenges → Way Forward.\n• Next step: Solve linked PYQs & add a flashcard.`;
        }
      }
      aiChatHistory.push({ role: "ai", text: reply });
      renderAI();
    },
    setMainsIdx(i) { mainsIdx = i; renderAI(); },
    saveMainsDraft(id, text) {
      state.mainsDrafts[id] = text;
      const wcEl = document.getElementById("mainsWc");
      if (wcEl) wcEl.textContent = text.trim() ? text.trim().split(/\s+/).length : 0;
      saveState();
    },
    evaluateMains(id) {
      const mp = D.mainsPrompts.find((p) => p.id === id);
      const draft = (state.mainsDrafts[id] || "").toLowerCase();
      const out = document.getElementById("mainsEvalOut");
      if (!mp || !out) return;
      const words = draft.trim() ? draft.trim().split(/\s+/).length : 0;
      const hit = mp.keywords.filter((k) => draft.includes(k));
      const miss = mp.keywords.filter((k) => !draft.includes(k));
      const score = Math.min(10, Math.round((hit.length / mp.keywords.length) * 6 + Math.min(4, (words / mp.wordLimit) * 4)));
      out.innerHTML = `
        <div class="card" style="background:var(--surface-alt)">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:8px">
            <strong>Rubric Evaluation</strong>
            <span class="badge badge-primary">Score: ${score} / 10</span>
          </div>
          <p style="font-size:0.84rem"><strong>Keywords Used (${hit.length}/${mp.keywords.length}):</strong> ${hit.length ? esc(hit.join(", ")) : "None yet"}</p>
          <p style="font-size:0.84rem"><strong>Missing High-Value Terms:</strong> ${miss.length ? esc(miss.join(", ")) : "All key terms covered!"}</p>
          <p style="font-size:0.84rem;color:var(--text-secondary)"><strong>Model Structure Guidance:</strong> ${esc(mp.modelNote)}</p>
        </div>
      `;
    },
    exportProgress() {
      const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = "sankalpprep-backup.json";
      a.click();
      URL.revokeObjectURL(url);
      toast("Progress backup downloaded!");
    },
    async reportError(itemId, itemType) {
      const msg = window.prompt("Describe the factual correction or broken link:");
      if (!msg) return;
      if (API_ONLINE) {
        await fetch("/api/reports", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ item_id: itemId, item_type: itemType, message: msg }),
        }).catch(() => {});
        refreshAdminFromApi();
      } else {
        adminData.reports.unshift({ item_id: itemId, message: msg });
      }
      toast("Error report submitted to Admin review queue.");
    },
    async adminSyncNow() {
      if (API_ONLINE) {
        const res = await fetch("/api/admin/sync", { method: "POST" });
        if (res.ok) await refreshAdminFromApi();
      } else {
        adminData.sources.forEach((s) => { if (s.status === "active") s.items_today += 1; });
        adminData.audit.unshift({ actor: "Scheduler", action: "Manual Sync Now completed", target: "All active sources", created_at: "Just now" });
        renderAdmin();
      }
      toast("All active official feeds refreshed!");
    },
    async toggleSource(id) {
      if (API_ONLINE) {
        await fetch(`/api/admin/sources/${id}/toggle`, { method: "POST" });
        await refreshAdminFromApi();
      } else {
        const s = adminData.sources.find((x) => x.id === id);
        if (s) s.status = s.status === "active" ? "paused" : "active";
        renderAdmin();
      }
    },
    async queueAction(id, action) {
      if (API_ONLINE) {
        await fetch(`/api/admin/queue/${id}/action`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, actor: "Editor" }),
        });
        await refreshAdminFromApi();
      } else {
        const q = adminData.queue.find((x) => x.id === id);
        if (q) {
          if (action === "approve") { q.stage = "published"; q.quality = "verified"; }
          else if (action === "needs_correction") { q.stage = "quality_review"; q.quality = "needs_correction"; }
          else { q.stage = "quality_review"; }
        }
        renderAdmin();
      }
      toast(`Queue item updated (${action}).`);
    },
  };

  // ---------- Boot ----------
  function init() {
    applyThemeAndFont();
    applyI18n();
    setupGlobalSearch();

    document.getElementById("brandHome").addEventListener("click", () => navigate("home"));
    document.querySelectorAll("[data-view]").forEach((btn) => {
      btn.addEventListener("click", () => navigate(btn.dataset.view));
    });
    document.querySelectorAll(".lang-switch button").forEach((btn) => {
      btn.addEventListener("click", () => {
        state.lang = btn.dataset.lang;
        saveState();
        applyI18n();
        renderCurrentView();
        toast(`Language switched to ${btn.textContent}`);
      });
    });
    document.getElementById("themeToggleBtn").addEventListener("click", () => {
      state.theme = state.theme === "dark" ? "light" : "dark";
      applyThemeAndFont();
      saveState();
    });
    document.getElementById("fontIncBtn").addEventListener("click", () => {
      state.fontScale = Math.min(1.2, +(state.fontScale + 0.08).toFixed(2));
      applyThemeAndFont();
      saveState();
    });
    document.getElementById("fontDecBtn").addEventListener("click", () => {
      state.fontScale = Math.max(0.88, +(state.fontScale - 0.08).toFixed(2));
      applyThemeAndFont();
      saveState();
    });
    document.getElementById("modalCloseBtn").addEventListener("click", closeModal);
    document.getElementById("modalBackdrop").addEventListener("click", (e) => {
      if (e.target.id === "modalBackdrop") closeModal();
    });

    if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
      navigator.serviceWorker.register("sw.js").catch(() => {});
    }

    renderHome();
    probeBackend();
  }

  document.addEventListener("DOMContentLoaded", init);
})();
