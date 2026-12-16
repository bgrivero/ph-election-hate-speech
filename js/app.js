import {
  THEME_COLORS,
  THEME_ORDER,
  THEME_SHORT,
  TooltipController,
  UmapCanvasView,
  renderDetectiveRadar,
  renderLanguageChart,
  renderNerDensityChart,
  renderNerTopChart,
  renderNewsDumbbellChart,
  renderSpectrumChart,
  renderWordTrackerChart,
} from "./charts.js";

function escapeHtml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function highlightFeature(text, feature) {
  const safe = escapeHtml(text);
  if (!feature) return safe;
  const escapedFeature = feature.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`(${escapedFeature})`, "gi");
  return safe.replace(re, "<mark>$1</mark>");
}

function setupSegmented(containerId, attrName, onChange) {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  wrap.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      wrap.querySelectorAll("button").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      onChange(btn.dataset[attrName]);
    });
  });
}

function buildCategoryPills(containerId, topics, includeOutliers, onSelect) {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  const order = includeOutliers
    ? THEME_ORDER
    : THEME_ORDER.filter((c) => c !== "Unclear Mixed Clusters" && c !== "Outliers");

  const counts = new Map();
  topics.forEach((t) => {
    if (!includeOutliers && t.status !== "interpretable") return;
    counts.set(t.category, (counts.get(t.category) || 0) + 1);
  });

  const allCount = Array.from(counts.values()).reduce((a, b) => a + b, 0);
  let html = `<button type="button" class="cat-pill active" data-cat="ALL">All (${allCount})</button>`;
  order.forEach((cat) => {
    const cnt = counts.get(cat) || 0;
    if (!cnt) return;
    html += `<button type="button" class="cat-pill" data-cat="${escapeHtml(cat)}">
      <span class="cat-dot" style="background:${THEME_COLORS[cat]}"></span>
      <span>${escapeHtml(THEME_SHORT[cat])} (${cnt})</span>
    </button>`;
  });
  wrap.innerHTML = html;

  wrap.querySelectorAll(".cat-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      wrap.querySelectorAll(".cat-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      onSelect(btn.dataset.cat);
    });
  });
}

function renderMapLegend(mode) {
  const el = document.getElementById("map-legend");
  if (mode === "hate") {
    el.innerHTML = `
      <span class="legend-item"><span class="legend-swatch" style="background:#C44E52"></span>Hate-labeled (46.87%)</span>
      <span class="legend-item"><span class="legend-swatch" style="background:#2A9D8F"></span>Non-hate (53.13%)</span>
    `;
  } else if (mode === "rate") {
    el.innerHTML = `
      <span class="legend-item"><span>0% Hate</span><span class="legend-ramp"></span><span>80% Hate</span></span>
      <span class="legend-item"><span class="legend-swatch" style="background:#D6D3CE"></span>Outliers (44.3%)</span>
    `;
  } else {
    el.innerHTML = THEME_ORDER.map(
      (cat) =>
        `<span class="legend-item"><span class="legend-swatch" style="background:${THEME_COLORS[cat]}"></span>${escapeHtml(
          THEME_SHORT[cat]
        )}</span>`
    ).join("");
  }
}

function renderEntityChips(entities) {
  if (!entities || !entities.length) return "";
  return `<div class="entity-chips">${entities
    .map(
      ([txt, kind]) =>
        `<span class="entity-chip ent-${kind.toLowerCase()}">${escapeHtml(txt)}<em>${kind}</em></span>`
    )
    .join("")}</div>`;
}

function renderInspector({
  topic,
  corpusAvg,
  pointIdx,
  feedIndices,
  feedFilter,
  activeCtfidfTerm,
  tweetsMasked,
  umapData,
  onRollPoint,
  onFilterFeed,
  onShuffleFeed,
  onSelectFeedIdx,
  onSelectTerm,
  onJumpToLanguage,
}) {
  const el = document.getElementById("topic-inspector");
  const color = THEME_COLORS[topic.category] || "#78716C";
  const diff = topic.hate_pct - corpusAvg;
  const diffStr = `${diff >= 0 ? "+" : ""}${diff.toFixed(1)} pp`;
  const shiftStr = `${topic.hate_shift_pp >= 0 ? "+" : ""}${topic.hate_shift_pp.toFixed(1)} pp`;

  const termsHtml = topic.terms.length
    ? topic.terms
        .slice(0, 8)
        .map((t) => {
          const isAct = activeCtfidfTerm && t.term.toLowerCase() === activeCtfidfTerm.toLowerCase();
          return `<button type="button" class="kw-chip kw-chip-btn ${isAct ? "active" : ""}" data-term="${escapeHtml(t.term)}">${escapeHtml(t.term)}</button>`;
        })
        .join("")
    : `<span class="kw-chip">Unassigned outliers</span>`;

  let spotlightHtml = "";
  if (pointIdx >= 0 && tweetsMasked?.text?.[pointIdx] !== undefined) {
    const isHate = umapData.h[pointIdx] === 1;
    const isNews = umapData.n[pointIdx] === 1;
    const ents = tweetsMasked.entities[String(pointIdx)] || [];
    spotlightHtml = `
      <div class="tweet-spotlight">
        <div class="spotlight-head">
          <div class="spotlight-badges">
            <span class="pill-badge ${isHate ? "badge-hate" : "badge-nonhate"}">${isHate ? "HATE (1)" : "NON-HATE (0)"}</span>
            <span class="pill-badge badge-meta">${isNews ? "News-Like" : "Citizen"}</span>
          </div>
          <button type="button" class="mini-btn" id="btn-roll-topic-tweet">🎲 Random in ${topic.display_code}</button>
        </div>
        <p class="spotlight-text">“${escapeHtml(tweetsMasked.text[pointIdx])}”</p>
        ${renderEntityChips(ents)}
      </div>
    `;
  }

  const feedHtml = feedIndices.length
    ? feedIndices
        .map((idx) => {
          const isHate = umapData.h[idx] === 1;
          const isNews = umapData.n[idx] === 1;
          const txt = tweetsMasked.text[idx] || "";
          const shortTxt = txt.length > 108 ? `${txt.slice(0, 107)}…` : txt;
          return `
            <button type="button" class="feed-item ${idx === pointIdx ? "active" : ""}" data-pidx="${idx}">
              <span class="feed-item-top">
                <span style="color:${isHate ? "var(--hate-deep)" : "var(--nonhate-deep)"};font-weight:600">${isHate ? "HATE" : "NON-HATE"}</span>
                <span>${isNews ? "News" : "Citizen"} · #${idx}</span>
              </span>
              <span class="feed-item-text">${escapeHtml(shortTxt)}</span>
            </button>
          `;
        })
        .join("")
    : `<div class="rep-tweet">No tweets match this filter in ${topic.display_code}.</div>`;

  const jumpBtn =
    topic.status === "interpretable"
      ? `<button type="button" class="btn-link" id="btn-jump-language">Inspect Language &amp; Examples for ${topic.display_code} →</button>`
      : "";

  el.innerHTML = `
    <div class="inspector-top">
      <span class="topic-code-pill" style="background:${color}">${escapeHtml(topic.display_code)}</span>
      <span class="inspector-cat">${escapeHtml(THEME_SHORT[topic.category])}</span>
    </div>
    <h3 class="inspector-title">${escapeHtml(topic.topic_name)}</h3>
    <div class="inspector-metrics">
      <div>
        <span class="ins-metric-val">${topic.tweet_count.toLocaleString()}</span>
        <span class="ins-metric-lbl">Tweets (${topic.corpus_share_pct.toFixed(1)}%)</span>
      </div>
      <div>
        <span class="ins-metric-val">${topic.hate_pct.toFixed(1)}%</span>
        <span class="ins-metric-lbl">Hate (${diffStr} vs avg)</span>
      </div>
      <div>
        <span class="ins-metric-val">${topic.non_news_hate_pct.toFixed(1)}%</span>
        <span class="ins-metric-lbl">Citizen (${shiftStr})</span>
      </div>
    </div>
    ${spotlightHtml}
    <div>
      <span class="inspector-section-lbl">Top c-TF-IDF Terms (Click to Filter)</span>
      <div class="keyword-chips">${termsHtml}</div>
    </div>
    <div>
      <div class="feed-header">
        <span class="inspector-section-lbl" style="margin:0">Cluster Tweets (Click to Locate)</span>
        <div class="feed-controls">
          <button type="button" class="mini-btn ${feedFilter === "all" ? "active" : ""}" data-ff="all">All</button>
          <button type="button" class="mini-btn ${feedFilter === "hate" ? "active" : ""}" data-ff="hate">Hate</button>
          <button type="button" class="mini-btn ${feedFilter === "nonhate" ? "active" : ""}" data-ff="nonhate">Non-Hate</button>
          <button type="button" class="mini-btn" id="btn-shuffle-feed" title="Shuffle 5 tweets">↻</button>
        </div>
      </div>
      <div class="feed-list">${feedHtml}</div>
    </div>
    ${jumpBtn}
  `;

  document.getElementById("btn-roll-topic-tweet")?.addEventListener("click", onRollPoint);
  document.getElementById("btn-shuffle-feed")?.addEventListener("click", onShuffleFeed);
  el.querySelectorAll(".mini-btn[data-ff]").forEach((btn) => {
    btn.addEventListener("click", () => onFilterFeed(btn.dataset.ff));
  });
  el.querySelectorAll(".feed-item[data-pidx]").forEach((btn) => {
    btn.addEventListener("click", () => onSelectFeedIdx(Number(btn.dataset.pidx)));
  });
  el.querySelectorAll(".kw-chip-btn[data-term]").forEach((btn) => {
    btn.addEventListener("click", () => onSelectTerm(btn.dataset.term));
  });
  document.getElementById("btn-jump-language")?.addEventListener("click", () => onJumpToLanguage(topic.topic_id));
}

function renderContextualExamples(topic, langEntry) {
  const banner = document.getElementById("lang-topic-banner");
  const color = THEME_COLORS[topic.category];
  banner.innerHTML = `
    <div class="lang-banner-left">
      <span class="topic-code-pill" style="background:${color}">${escapeHtml(topic.display_code)}</span>
      <span class="lang-banner-title">${escapeHtml(topic.topic_name)}</span>
    </div>
    <div class="lang-banner-stats">
      ${topic.tweet_count.toLocaleString()} tweets · ${topic.hate_pct.toFixed(1)}% hate (${topic.hate_count} hate / ${topic.non_hate_count} non-hate)
    </div>
  `;

  const stack = document.getElementById("contextual-examples");
  const examples = langEntry?.examples || [];
  if (!examples.length) {
    stack.innerHTML = `<p class="content-note">No contextual examples recorded for this topic.</p>`;
    return;
  }

  stack.innerHTML = examples
    .map((ex) => {
      const isHate = ex.label === 1;
      return `
        <article class="example-card ${isHate ? "is-hate" : "is-nonhate"}">
          <div class="example-meta">
            <span class="example-badge">${isHate ? "HATE (1)" : "NON-HATE (0)"}</span>
            <span class="example-trigger">${escapeHtml(ex.selection_reason)}: “${escapeHtml(ex.feature)}”</span>
          </div>
          <p class="example-text">${highlightFeature(ex.text, ex.feature)}</p>
        </article>
      `;
    })
    .join("");
}

function renderHyperparameterTable(rows) {
  const tbody = document.querySelector("#hyperparameter-table tbody");
  tbody.innerHTML = rows
    .map(
      (r) => `
      <tr class="${r.selected ? "is-selected" : ""}">
        <td><code>${escapeHtml(r.run_id)}</code>${r.selected ? '<span class="selected-tag">Selected</span>' : ""}</td>
        <td class="num">${r.n_neighbors}</td>
        <td class="num">${r.min_cluster_size}</td>
        <td class="num">${r.min_samples}</td>
        <td class="num">${r.clusters}</td>
        <td class="num">${r.outlier_pct.toFixed(1)}%</td>
        <td class="num">${r.largest_cluster.toLocaleString()}</td>
        <td class="num">${r.unique_top_words_pct.toFixed(1)}%</td>
      </tr>
    `
    )
    .join("");
}

function setupScrollTracking() {
  const progressBar = document.getElementById("reading-progress");
  const navLinks = Array.from(document.querySelectorAll(".site-nav a"));
  const sections = navLinks
    .map((a) => document.querySelector(a.getAttribute("href")))
    .filter(Boolean);

  const onScroll = () => {
    const doc = document.documentElement;
    const maxScroll = Math.max(1, doc.scrollHeight - window.innerHeight);
    const pct = Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100));
    progressBar.style.width = `${pct.toFixed(2)}%`;

    let activeId = sections[0]?.id;
    const triggerY = window.scrollY + 130;
    sections.forEach((sec) => {
      if (sec.offsetTop <= triggerY) activeId = sec.id;
    });
    navLinks.forEach((a) => {
      a.classList.toggle("active", a.getAttribute("href") === `#${activeId}`);
    });
  };

  window.addEventListener("scroll", onScroll, { passive: true });
  onScroll();
}

function setupCitationButtons() {
  const apaText =
    "Dela Cruz, J. B. M., & Rivero, B. G. P. (2026). Political Topics and Forms of Hate Speech in Philippine Social Media. CSCI 161.03 Research Project.";
  const bibText = `@unpublished{delacruz2026political,
  author = {Dela Cruz, Justin Bon M. and Rivero, Bryce Geryk P.},
  title  = {Political Topics and Forms of Hate Speech in Philippine Social Media},
  note   = {CSCI 161.03 Research Study on JCBlaise hatespeech\\_filipino},
  year   = {2026}
}`;

  const bindCopy = (id, text, defaultLabel) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(text);
        btn.textContent = "Copied!";
        setTimeout(() => {
          btn.textContent = defaultLabel;
        }, 1600);
      } catch {
        btn.textContent = defaultLabel;
      }
    });
  };
  bindCopy("copy-apa", apaText, "Copy APA Citation");
  bindCopy("copy-bibtex", bibText, "Copy BibTeX");
}

const QUIZ_DECK = [
  {
    topicCode: "T02",
    topicName: "Binay TV commercials and campaign ads",
    text: "Taray naman commercial ni Binay. Haha! Pala'y Only Binay ??",
    label: 0,
    feature: "only binay",
    explanation: "Amused reaction quoting the campaign jingle ('Only Binay')—non-hate in the dataset despite mentioning the ad.",
  },
  {
    topicCode: "T02",
    topicName: "Binay TV commercials and campaign ads",
    text: "Kabwiset yung Tvc ni binay",
    label: 1,
    feature: "ni",
    explanation: "Direct irritation ('kabwiset') aimed at Binay's television commercial.",
  },
  {
    topicCode: "T06",
    topicName: "Profane anti-Roxas & Binay ad reactions",
    text: "Manalo na lahat wag lng si binay or roxas.",
    label: 0,
    feature: "or",
    explanation: "Negative voting preference without slurs or personal attack—illustrating that critical political speech is not automatically labeled hate.",
  },
  {
    topicCode: "T03",
    topicName: "Mar Roxas & LP 2016 presidential vote",
    text: "Wag ka lang talaga mandaya Mar Roxas! Kaloka ka. #Election2016",
    label: 1,
    feature: "ka",
    explanation: "Direct second-person Tagalog confrontation ('Wag ka...', 'Kaloka ka') accusing the candidate of cheating.",
  },
  {
    topicCode: "T09",
    topicName: "Binay corruption probe, plunder & Senate hearings",
    text: "VP Binay: What created fear is the intensity of allegations",
    label: 0,
    feature: "vp binay",
    explanation: "Attributed quote using the formal title 'VP Binay'—typical of non-hate reporting inside investigative topics.",
  },
  {
    topicCode: "T09",
    topicName: "Binay corruption probe, plunder & Senate hearings",
    text: "NOGNOG. PANDAK. CORRUPT. AYAN SI BINAY",
    label: 1,
    feature: "corrupt",
    explanation: "Drops formal titles for ALL-CAPS slurs ('NOGNOG. PANDAK.') and direct accusation ('CORRUPT').",
  },
  {
    topicCode: "T22",
    topicName: "Junjun Binay SC & Ombudsman ruling",
    text: "CA junking of Junjun Binay’s bid expected, says spokesman [URL] | via INQUIRER",
    label: 0,
    feature: "junjun binay’s",
    explanation: "Attributed news headline ('via INQUIRER')—the main reason legal-ruling clusters carry very few hate labels (1.6%).",
  },
  {
    topicCode: "T22",
    topicName: "Junjun Binay SC & Ombudsman ruling",
    text: "RT [USER]: SC reverses Junjun Binay suspension (and perpetual DQ from office?). Everyone, BE ENRAGED. [USER] ?????? [URL]",
    label: 1,
    feature: "junjun binay",
    explanation: "Same Supreme Court ruling, but framed as an explicit call to outrage ('Everyone, BE ENRAGED').",
  },
];

function buildCandidatePills(containerId, topics, onSelect) {
  const wrap = document.getElementById(containerId);
  if (!wrap) return;
  const candidates = ["Binay", "Roxas", "Poe", "Duterte", "Santiago"];
  let html = `<button type="button" class="cat-pill active" data-cand="ALL">All Candidates</button>`;
  candidates.forEach((c) => {
    const cnt = topics.filter(
      (t) => t.status === "interpretable" && Array.isArray(t.candidates) && t.candidates.includes(c)
    ).length;
    html += `<button type="button" class="cat-pill" data-cand="${c}">${c} (${cnt})</button>`;
  });
  wrap.innerHTML = html;
  wrap.querySelectorAll(".cat-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      wrap.querySelectorAll(".cat-pill").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      onSelect(btn.dataset.cand);
    });
  });
}

function renderComparator(study, topicsById, idA, idB, jumpToLanguage) {
  const grid = document.getElementById("comp-grid");
  const cols = [idA, idB].map((id) => {
    const t = topicsById.get(id);
    const lang = study.language[String(id)];
    const newsPct = t.tweet_count ? (100 * t.news_tweets) / t.tweet_count : 0;
    const color = THEME_COLORS[t.category];
    const kws = t.terms.slice(0, 6).map((x) => `<span class="kw-chip">${escapeHtml(x.term)}</span>`).join("");
    const hateWords = (lang?.unigrams?.hate || []).slice(0, 4).map((w) => `<span>+ ${escapeHtml(w.term)} (z=${w.score.toFixed(1)})</span>`).join("");
    const nonWords = (lang?.unigrams?.non_hate || []).slice(0, 4).map((w) => `<span>− ${escapeHtml(w.term)} (z=${w.score.toFixed(1)})</span>`).join("");
    return `
      <div class="comp-col">
        <div class="inspector-top">
          <span class="topic-code-pill" style="background:${color}">${escapeHtml(t.display_code)}</span>
          <span class="inspector-cat">${escapeHtml(THEME_SHORT[t.category])}</span>
        </div>
        <h4 class="comp-col-title">${escapeHtml(t.topic_name)}</h4>
        <div class="comp-stats">
          <div><span class="ins-metric-val">${t.hate_pct.toFixed(1)}%</span><span class="ins-metric-lbl">All Hate</span></div>
          <div><span class="ins-metric-val">${t.non_news_hate_pct.toFixed(1)}%</span><span class="ins-metric-lbl">Citizen Hate</span></div>
          <div><span class="ins-metric-val">${newsPct.toFixed(0)}%</span><span class="ins-metric-lbl">News Share</span></div>
        </div>
        <div>
          <span class="inspector-section-lbl">Top Topic Keywords</span>
          <div class="keyword-chips">${kws}</div>
        </div>
        <div class="comp-grams">
          <div>
            <span class="inspector-section-lbl">Non-Hate Unigrams</span>
            <div class="comp-gram-list" style="color:var(--nonhate-deep)">${nonWords || "<span>—</span>"}</div>
          </div>
          <div>
            <span class="inspector-section-lbl">Hate Unigrams</span>
            <div class="comp-gram-list" style="color:var(--hate-deep)">${hateWords || "<span>—</span>"}</div>
          </div>
        </div>
        <button type="button" class="btn-link comp-jump" data-tid="${t.topic_id}">Inspect ${t.display_code} Language →</button>
      </div>
    `;
  });
  grid.innerHTML = cols.join("");
  grid.querySelectorAll(".comp-jump").forEach((btn) => {
    btn.addEventListener("click", () => jumpToLanguage(Number(btn.dataset.tid)));
  });
}

function renderEntityDrilldown(entityObj, topicsById, jumpToLanguage) {
  const box = document.getElementById("ner-entity-detail");
  if (!entityObj) {
    box.innerHTML = "";
    return;
  }
  const maxTopicTotal = Math.max(...(entityObj.top_topics || []).map((t) => t.total), 1);
  const noteHtml = entityObj.is_error_note
    ? `<p class="drill-note"><strong>NER Error Pattern:</strong> ${escapeHtml(entityObj.note)}</p>`
    : "";
  const rowsHtml = (entityObj.top_topics || [])
    .map((row) => {
      const topic = topicsById.get(row.topic_id);
      if (!topic) return "";
      const nhW = (row.non_hate / maxTopicTotal) * 100;
      const hW = (row.hate / maxTopicTotal) * 100;
      return `
        <button type="button" class="drill-topic-btn" data-tid="${topic.topic_id}">
          <span class="tt-mono" style="color:var(--ink-2)">${topic.display_code}</span>
          <span>${escapeHtml(topic.short_name)}</span>
          <span class="drill-bar-track">
            <span class="drill-bar-nh" style="width:${nhW.toFixed(1)}%"></span>
            <span class="drill-bar-h" style="width:${hW.toFixed(1)}%"></span>
          </span>
          <span class="tt-mono" style="text-align:right;color:var(--ink-2)">${row.total.toLocaleString()}</span>
        </button>
      `;
    })
    .join("");

  box.innerHTML = `
    <div class="drill-head">
      <span class="drill-name">“${escapeHtml(entityObj.entity)}” — Top Topic Drivers</span>
      <span class="drill-counts">${entityObj.non_hate.toLocaleString()} non-hate · ${entityObj.hate.toLocaleString()} hate</span>
    </div>
    ${noteHtml}
    <div class="drill-topics">${rowsHtml}</div>
  `;

  box.querySelectorAll(".drill-topic-btn").forEach((btn) => {
    btn.addEventListener("click", () => jumpToLanguage(Number(btn.dataset.tid)));
  });
}

function setupPlayground({
  umapData,
  wordIndex,
  tweetsMasked,
  topicsById,
  interpretableTopics,
  cleanPool,
  onLocatePoint,
  onLocateTopic,
}) {
  const body = document.getElementById("playground-body");
  const statsPill = document.getElementById("playground-stats");
  if (!body || !statsPill) return;
  let activeMode = "detective";

  const detState = { streak: 0, best: 0, score: 0, total: 0, targetIdx: -1, options: [], guessedId: null };
  const judgeState = {
    submode: "curated",
    curatedIdx: 0,
    curatedScore: 0,
    curatedAnswered: 0,
    curatedDone: false,
    endlessIdx: -1,
    endlessScore: 0,
    endlessTotal: 0,
    endlessStreak: 0,
    endlessGuess: null,
  };
  let labText = "Kabwiset commercial ni binay";

  function pickDetectiveRound() {
    const idx = cleanPool[Math.floor(Math.random() * cleanPool.length)];
    const trueTid = umapData.t[idx];
    const others = interpretableTopics
      .filter((t) => t.topic_id !== trueTid)
      .sort(() => Math.random() - 0.5)
      .slice(0, 3);
    detState.targetIdx = idx;
    detState.options = [topicsById.get(trueTid), ...others].sort(() => Math.random() - 0.5);
    detState.guessedId = null;
  }

  function pickEndlessJudgeRound() {
    judgeState.endlessIdx = cleanPool[Math.floor(Math.random() * cleanPool.length)];
    judgeState.endlessGuess = null;
  }

  function updateStatsPill() {
    if (activeMode === "detective") {
      statsPill.textContent = `🔥 Streak ${detState.streak} · Best ${detState.best} · Score ${detState.score} / ${detState.total}`;
    } else if (activeMode === "judge") {
      if (judgeState.submode === "curated") {
        const roundDisp = Math.min(judgeState.curatedIdx + 1, QUIZ_DECK.length);
        statsPill.textContent = `Curated ${roundDisp} / ${QUIZ_DECK.length} · Score ${judgeState.curatedScore} / ${judgeState.curatedAnswered}`;
      } else {
        statsPill.textContent = `Endless · 🔥 Streak ${judgeState.endlessStreak} · Score ${judgeState.endlessScore} / ${judgeState.endlessTotal}`;
      }
    } else {
      statsPill.textContent = `Live Lexical & Cluster Matcher · 1,278 words`;
    }
  }

  function renderDetective() {
    if (detState.targetIdx < 0) pickDetectiveRound();
    updateStatsPill();

    const idx = detState.targetIdx;
    const trueTid = umapData.t[idx];
    const trueTopic = topicsById.get(trueTid);
    const isHate = umapData.h[idx] === 1;
    const isNews = umapData.n[idx] === 1;
    const revealed = detState.guessedId !== null;
    const isCorrect = detState.guessedId === trueTid;
    const ents = tweetsMasked.entities[String(idx)] || [];

    const optionsHtml = detState.options
      .map((opt) => {
        let cls = "";
        if (revealed) {
          if (opt.topic_id === trueTid) cls = "is-correct";
          else if (opt.topic_id === detState.guessedId) cls = "is-wrong";
        }
        const kws = opt.terms.slice(0, 3).map((t) => `<span class="kw-chip">${escapeHtml(t.term)}</span>`).join("");
        return `
          <button type="button" class="detective-opt ${cls}" data-opt="${opt.topic_id}" ${revealed ? "disabled" : ""}>
            <div class="detective-opt-head">
              <span class="cat-dot" style="background:${THEME_COLORS[opt.category]}"></span>
              <span>${revealed ? `${opt.display_code} · ` : ""}${escapeHtml(opt.short_name)}</span>
            </div>
            <div class="detective-opt-kws">${kws}</div>
          </button>
        `;
      })
      .join("");

    let revealHtml = "";
    if (revealed) {
      revealHtml = `
        <div class="detective-reveal ${isCorrect ? "is-correct" : "is-wrong"}">
          <strong>${isCorrect ? "Spot on!" : "Close, but different cluster."}</strong>
          True cluster: <strong>${trueTopic.display_code} · ${escapeHtml(trueTopic.topic_name)}</strong> (${trueTopic.hate_pct.toFixed(1)}% cluster hate).
          <div class="spotlight-badges" style="margin-top:8px">
            <span class="pill-badge ${isHate ? "badge-hate" : "badge-nonhate"}">Tweet label: ${isHate ? "HATE (1)" : "NON-HATE (0)"}</span>
            <span class="pill-badge badge-meta">${isNews ? "News-Like" : "Citizen Post"}</span>
          </div>
          ${ents.length ? `<div style="margin-top:8px">${renderEntityChips(ents)}</div>` : ""}
          <div class="reveal-actions">
            <button type="button" class="quiz-next-btn" id="det-next-btn" style="margin:0">Next Mystery Tweet →</button>
            <button type="button" class="btn-outline" id="det-locate-btn">Locate This Tweet on Map ↑</button>
          </div>
        </div>
      `;
    }

    body.innerHTML = `
      <div class="detective-layout">
        <div class="quiz-tweet-box" style="margin:0">
          <span class="quiz-topic-tag">MYSTERY TWEET #${idx} · WHICH 2016 CLUSTER GENERATED THIS?</span>
          <p class="quiz-tweet-text">“${escapeHtml(tweetsMasked.text[idx])}”</p>
        </div>
        <div class="radar-wrap">
          <canvas id="detective-radar"></canvas>
          <span class="radar-caption">${revealed ? `Located in ${trueTopic.display_code}` : "Semantic Beacon (?)"}</span>
        </div>
      </div>
      <div class="detective-options">${optionsHtml}</div>
      ${revealHtml}
    `;

    renderDetectiveRadar(document.getElementById("detective-radar"), umapData, topicsById, idx, revealed);

    body.querySelectorAll(".detective-opt[data-opt]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (detState.guessedId !== null) return;
        const picked = Number(btn.dataset.opt);
        detState.guessedId = picked;
        detState.total++;
        if (picked === trueTid) {
          detState.score++;
          detState.streak++;
          detState.best = Math.max(detState.best, detState.streak);
        } else {
          detState.streak = 0;
        }
        renderDetective();
      });
    });

    document.getElementById("det-next-btn")?.addEventListener("click", () => {
      pickDetectiveRound();
      renderDetective();
    });
    document.getElementById("det-locate-btn")?.addEventListener("click", () => onLocatePoint(idx));
  }

  function bindJudgeSubtabs() {
    document.querySelectorAll("#judge-subtabs .seg-btn").forEach((btn) => {
      btn.addEventListener("click", () => {
        judgeState.submode = btn.dataset.sub;
        renderJudge();
      });
    });
  }

  function renderJudge() {
    updateStatsPill();
    const subTabs = `
      <div class="segmented judge-subtabs" id="judge-subtabs" role="group" aria-label="Judge mode">
        <button type="button" class="seg-btn ${judgeState.submode === "curated" ? "active" : ""}" data-sub="curated">Curated Paper Highlights (8)</button>
        <button type="button" class="seg-btn ${judgeState.submode === "endless" ? "active" : ""}" data-sub="endless">Endless Corpus Shuffle</button>
      </div>
    `;

    if (judgeState.submode === "curated") {
      if (judgeState.curatedIdx >= QUIZ_DECK.length) {
        const pct = Math.round((100 * judgeState.curatedScore) / QUIZ_DECK.length);
        body.innerHTML = `
          ${subTabs}
          <div class="quiz-tweet-box">
            <p class="quiz-tweet-text">You matched <strong>${judgeState.curatedScore} out of ${QUIZ_DECK.length}</strong> dataset labels (${pct}%).</p>
            <p class="content-note" style="margin-top:8px">
              Notice how raw political negativity—like rejecting candidates without profanity or quoting formal legal news—often carries the non-hate label, whereas direct second-person Tagalog address, slurs, or incitement tips the same topic into hate.
            </p>
            <button type="button" class="quiz-next-btn" id="quiz-restart">Play Again</button>
          </div>
        `;
        bindJudgeSubtabs();
        document.getElementById("quiz-restart").addEventListener("click", () => {
          judgeState.curatedIdx = 0;
          judgeState.curatedScore = 0;
          judgeState.curatedAnswered = 0;
          judgeState.curatedDone = false;
          renderJudge();
        });
        return;
      }

      const item = QUIZ_DECK[judgeState.curatedIdx];
      body.innerHTML = `
        ${subTabs}
        <div class="quiz-tweet-box">
          <span class="quiz-topic-tag">${item.topicCode} · ${escapeHtml(item.topicName)}</span>
          <p class="quiz-tweet-text">“${escapeHtml(item.text)}”</p>
        </div>
        <div class="quiz-actions">
          <button type="button" class="quiz-btn quiz-btn-hate" data-guess="1" ${judgeState.curatedDone ? "disabled" : ""}>Hate Label (1)</button>
          <button type="button" class="quiz-btn quiz-btn-nonhate" data-guess="0" ${judgeState.curatedDone ? "disabled" : ""}>Non-Hate (0)</button>
        </div>
        <div id="judge-feedback-slot"></div>
      `;
      bindJudgeSubtabs();

      body.querySelectorAll(".quiz-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (judgeState.curatedDone) return;
          judgeState.curatedDone = true;
          judgeState.curatedAnswered++;
          const guess = Number(btn.dataset.guess);
          const isCorrect = guess === item.label;
          if (isCorrect) judgeState.curatedScore++;
          updateStatsPill();
          body.querySelectorAll(".quiz-btn").forEach((b) => (b.disabled = true));
          document.getElementById("judge-feedback-slot").innerHTML = `
            <div class="quiz-feedback ${isCorrect ? "correct" : "wrong"}">
              <strong>${isCorrect ? "Correct!" : "Not quite."}</strong>
              Dataset label: <strong>${item.label === 1 ? "HATE (1)" : "NON-HATE (0)"}</strong>
              · Trigger feature: <code>${escapeHtml(item.feature)}</code>
              <p style="margin:6px 0 0">${escapeHtml(item.explanation)}</p>
              <button type="button" class="quiz-next-btn" id="quiz-next-btn">${judgeState.curatedIdx + 1 < QUIZ_DECK.length ? "Next Tweet →" : "See Final Score →"}</button>
            </div>
          `;
          document.getElementById("quiz-next-btn").addEventListener("click", () => {
            judgeState.curatedIdx++;
            judgeState.curatedDone = false;
            renderJudge();
          });
        });
      });
    } else {
      if (judgeState.endlessIdx < 0) pickEndlessJudgeRound();
      const idx = judgeState.endlessIdx;
      const tid = umapData.t[idx];
      const topic = topicsById.get(tid);
      const trueLbl = umapData.h[idx];
      const isNews = umapData.n[idx] === 1;
      const revealed = judgeState.endlessGuess !== null;
      const isCorrect = judgeState.endlessGuess === trueLbl;
      const ents = tweetsMasked.entities[String(idx)] || [];

      body.innerHTML = `
        ${subTabs}
        <div class="quiz-tweet-box">
          <span class="quiz-topic-tag">CORPUS TWEET #${idx} · ${revealed ? `${topic.display_code} (${topic.hate_pct.toFixed(1)}% cluster hate)` : "TOPIC HIDDEN UNTIL GUESS"}</span>
          <p class="quiz-tweet-text">“${escapeHtml(tweetsMasked.text[idx])}”</p>
        </div>
        <div class="quiz-actions">
          <button type="button" class="quiz-btn quiz-btn-hate" data-guess="1" ${revealed ? "disabled" : ""}>Hate Label (1)</button>
          <button type="button" class="quiz-btn quiz-btn-nonhate" data-guess="0" ${revealed ? "disabled" : ""}>Non-Hate (0)</button>
        </div>
        <div id="judge-feedback-slot">${
          revealed
            ? `<div class="quiz-feedback ${isCorrect ? "correct" : "wrong"}">
                <strong>${isCorrect ? "Correct!" : "Not quite."}</strong>
                Dataset label: <strong>${trueLbl === 1 ? "HATE (1)" : "NON-HATE (0)"}</strong>
                · Cluster: <strong>${topic.display_code} ${escapeHtml(topic.short_name)}</strong> · ${isNews ? "News-Like" : "Citizen"}
                ${ents.length ? `<div style="margin-top:8px">${renderEntityChips(ents)}</div>` : ""}
                <div class="reveal-actions">
                  <button type="button" class="quiz-next-btn" id="endless-next-btn" style="margin:0">Next Random Tweet →</button>
                  <button type="button" class="btn-outline" id="endless-locate-btn">Locate on Map ↑</button>
                </div>
              </div>`
            : ""
        }</div>
      `;
      bindJudgeSubtabs();

      body.querySelectorAll(".quiz-btn").forEach((btn) => {
        btn.addEventListener("click", () => {
          if (judgeState.endlessGuess !== null) return;
          const guess = Number(btn.dataset.guess);
          judgeState.endlessGuess = guess;
          judgeState.endlessTotal++;
          if (guess === trueLbl) {
            judgeState.endlessScore++;
            judgeState.endlessStreak++;
          } else {
            judgeState.endlessStreak = 0;
          }
          renderJudge();
        });
      });

      document.getElementById("endless-next-btn")?.addEventListener("click", () => {
        pickEndlessJudgeRound();
        renderJudge();
      });
      document.getElementById("endless-locate-btn")?.addEventListener("click", () => onLocatePoint(idx));
    }
  }

  function evaluateTweetLab(text) {
    const tokens = (text.match(/[#@]?[a-z0-9']+/gi) || []).map((t) => t.toLowerCase());
    const bigrams = [];
    for (let i = 0; i < tokens.length - 1; i++) bigrams.push(`${tokens[i]} ${tokens[i + 1]}`);

    const tokenResults = tokens.map((tok) => {
      const entries = wordIndex.words[tok];
      if (!entries || !entries.length) return { tok, seen: false, meanZ: 0, topics: 0 };
      const meanZ = entries.reduce((acc, e) => acc + e[1], 0) / entries.length;
      return { tok, seen: true, meanZ, topics: entries.length };
    });

    const seenTokens = tokenResults.filter((r) => r.seen);
    const avgZ = seenTokens.length
      ? seenTokens.reduce((acc, r) => acc + r.meanZ, 0) / seenTokens.length
      : 0;
    const leanPct = Math.max(4, Math.min(96, 50 + avgZ * 9));

    const topicScores = interpretableTopics
      .map((t) => {
        let score = 0;
        const matched = [];
        t.terms.forEach((termObj) => {
          const term = termObj.term.toLowerCase();
          if (tokens.includes(term) || bigrams.includes(term)) {
            score += termObj.weight * 40 + 0.6;
            matched.push(termObj.term);
          }
        });
        tokens.forEach((tok) => {
          const entries = wordIndex.words[tok];
          const hit = entries?.find((e) => e[0] === t.topic_id);
          if (hit) {
            score += 0.35 + Math.min(0.6, Math.abs(hit[1]) * 0.08);
            if (!matched.includes(tok)) matched.push(tok);
          }
        });
        return { topic: t, score, matched: matched.slice(0, 4) };
      })
      .filter((r) => r.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 3);

    return { tokenResults, avgZ, leanPct, topicScores };
  }

  function renderLabOutput() {
    const out = document.getElementById("lab-output");
    if (!out) return;
    const { tokenResults, avgZ, leanPct, topicScores } = evaluateTweetLab(labText);

    const chipsHtml = tokenResults.length
      ? tokenResults
          .map((r) => {
            if (!r.seen) {
              return `<span class="lab-token" title="Not in min_df >= 5 corpus vocabulary">${escapeHtml(r.tok)} <small style="opacity:0.55">unseen</small></span>`;
            }
            const cls = r.meanZ > 0.5 ? "is-hate" : r.meanZ < -0.5 ? "is-nonhate" : "";
            const zStr = `${r.meanZ >= 0 ? "+" : ""}${r.meanZ.toFixed(1)}`;
            return `<span class="lab-token ${cls}" title="Mean Monroe z = ${zStr} across ${r.topics} topics">${escapeHtml(r.tok)} <small>z=${zStr}</small></span>`;
          })
          .join("")
      : `<span class="content-note">Type a phrase above to tokenize it.</span>`;

    const maxScore = Math.max(...topicScores.map((s) => s.score), 1);
    const clustersHtml = topicScores.length
      ? topicScores
          .map((s) => {
            const pct = Math.min(100, Math.round((s.score / maxScore) * 100));
            const color = THEME_COLORS[s.topic.category];
            return `
              <div class="lab-cluster-row">
                <div class="lab-cluster-top">
                  <span><strong style="font-family:var(--font-mono)">${s.topic.display_code}</strong> · ${escapeHtml(s.topic.short_name)}</span>
                  <button type="button" class="mini-btn lab-loc-btn" data-tid="${s.topic.topic_id}">Locate ↑</button>
                </div>
                <div class="lab-cluster-bar">
                  <div class="lab-cluster-fill" style="width:${pct}%;background:${color}"></div>
                </div>
                <div class="tt-mono" style="color:var(--ink-3);font-size:11px">
                  Cluster hate: ${s.topic.hate_pct.toFixed(1)}% · Matched: ${s.matched.map((m) => `<code>${escapeHtml(m)}</code>`).join(" ")}
                </div>
              </div>
            `;
          })
          .join("")
      : `<p class="content-note">No 2016 election topic keywords matched yet—try words like <code>binay</code>, <code>roxas</code>, <code>commercial</code>, <code>corrupt</code>, or <code>nognog</code>.</p>`;

    out.innerHTML = `
      <div class="lab-grid">
        <div class="lab-panel">
          <h4>Word-by-Word Fightin’ Words Lean</h4>
          <div class="lab-tokens">${chipsHtml}</div>
          <div class="lean-meter-wrap">
            <div class="lean-meter-labels">
              <span style="color:var(--nonhate-deep)">← Non-Hate Lean</span>
              <strong>Mean z = ${avgZ >= 0 ? "+" : ""}${avgZ.toFixed(2)}</strong>
              <span style="color:var(--hate-deep)">Hate Lean →</span>
            </div>
            <div class="lean-meter-track">
              <div class="lean-meter-marker" style="left:${leanPct.toFixed(1)}%"></div>
            </div>
          </div>
        </div>
        <div class="lab-panel">
          <h4>Top Matching 2016 Topic Clusters</h4>
          <div class="lab-clusters">${clustersHtml}</div>
        </div>
      </div>
      <p class="viz-footnote">Exploratory lexical matcher based on corpus c-TF-IDF &amp; Monroe log-odds—not a predictive classifier.</p>
    `;

    out.querySelectorAll(".lab-loc-btn").forEach((btn) => {
      btn.addEventListener("click", () => onLocateTopic(Number(btn.dataset.tid)));
    });
  }

  function renderLab() {
    updateStatsPill();
    const starters = [
      "Kabwiset commercial ni binay",
      "VP Binay affidavit via Inquirer",
      "Wag ka mandaya Mar Roxas",
      "NOGNOG PANDAK CORRUPT",
      "I vote Miriam Santiago #Election2016",
    ];
    body.innerHTML = `
      <div class="lab-input-wrap">
        <input type="text" id="lab-input" value="${escapeHtml(labText)}" placeholder="Type a Taglish or English political tweet…" aria-label="Compose a test tweet">
        <div class="quick-pills" id="lab-starters">
          ${starters.map((s) => `<button type="button" class="quick-pill" data-txt="${escapeHtml(s)}">${escapeHtml(s)}</button>`).join("")}
        </div>
      </div>
      <div id="lab-output"></div>
    `;

    const inputEl = document.getElementById("lab-input");
    inputEl.addEventListener("input", () => {
      labText = inputEl.value;
      renderLabOutput();
    });
    document.querySelectorAll("#lab-starters .quick-pill").forEach((btn) => {
      btn.addEventListener("click", () => {
        labText = btn.dataset.txt;
        inputEl.value = labText;
        renderLabOutput();
      });
    });
    renderLabOutput();
  }

  function drawActiveMode() {
    if (activeMode === "detective") renderDetective();
    else if (activeMode === "judge") renderJudge();
    else renderLab();
  }

  setupSegmented("playground-mode-tabs", "mode", (mode) => {
    activeMode = mode;
    drawActiveMode();
  });
  drawActiveMode();
}

async function init() {
  const [studyResp, umapResp, wordResp, tweetsResp] = await Promise.all([
    fetch("data/study_data.json"),
    fetch("data/umap_points.json"),
    fetch("data/word_index.json"),
    fetch("data/tweets_masked.json"),
  ]);
  const study = await studyResp.json();
  const umapData = await umapResp.json();
  const wordIndex = await wordResp.json();
  const tweetsMasked = await tweetsResp.json();

  const topicsById = new Map(study.topics.map((t) => [t.topic_id, t]));
  const interpretableTopics = study.topics
    .filter((t) => t.status === "interpretable")
    .sort((a, b) => a.topic_id - b.topic_id);

  const topicIndices = new Map();
  const cleanPool = [];
  for (let i = 0; i < umapData.t.length; i++) {
    const tid = umapData.t[i];
    if (!topicIndices.has(tid)) topicIndices.set(tid, []);
    topicIndices.get(tid).push(i);
    if (tid >= 0 && topicsById.get(tid)?.status === "interpretable") {
      const len = tweetsMasked.text[i].length;
      if (len >= 28 && len <= 165) cleanPool.push(i);
    }
  }

  function sampleFeed(tid, filterMode = "all", pinIdx = -1) {
    const arr = topicIndices.get(tid) || [];
    const filtered = arr.filter((i) => {
      if (filterMode === "hate") return umapData.h[i] === 1;
      if (filterMode === "nonhate") return umapData.h[i] === 0;
      return true;
    });
    const out = [];
    if (pinIdx >= 0 && umapData.t[pinIdx] === tid) out.push(pinIdx);
    const maxCount = Math.min(5, filtered.length);
    let tries = 0;
    while (out.length < maxCount && tries < 60) {
      tries++;
      const pick = filtered[Math.floor(Math.random() * filtered.length)];
      if (!out.includes(pick)) out.push(pick);
    }
    return out;
  }

  const tooltip = new TooltipController(document.getElementById("chart-tooltip"));
  const state = {
    selectedMapTopic: 2,
    selectedPointIdx: -1,
    labelFilter: "all",
    activeCtfidfTerm: "",
    feedFilter: "all",
    feedIndices: [],
    spectrumSort: "hate",
    spectrumCategory: "ALL",
    spectrumCandidate: "ALL",
    compA: 22,
    compB: 2,
    newsSort: "shift",
    newsScrubRatio: 1,
    langTopicId: 2,
    langGram: "unigrams",
    activeWord: "ka",
    nerType: "PERSON",
    selectedEntities: { PERSON: "Binay", ORGANIZATION: "NOGNOG", LOCATION: "MAR ROXAS" },
    nerDensityView: "dist",
  };

  state.feedIndices = sampleFeed(2, "all");
  state.selectedPointIdx = state.feedIndices[0] ?? -1;

  const jumpToLanguage = (topicId) => {
    if (!topicsById.has(topicId) || topicsById.get(topicId).status !== "interpretable") return;
    state.langTopicId = topicId;
    document.getElementById("lang-topic-select").value = String(topicId);
    updateQuickPills();
    drawLanguageSection();
    document.getElementById("language").scrollIntoView({ behavior: "smooth" });
  };

  const ctfidfIndex = new Map();
  study.topics.forEach((t) => {
    if (t.topic_id < 0) return;
    t.terms.forEach((termObj) => {
      const key = termObj.term.toLowerCase();
      if (!ctfidfIndex.has(key)) ctfidfIndex.set(key, []);
      ctfidfIndex.get(key).push({ topic_id: t.topic_id, term: termObj.term, weight: termObj.weight });
    });
  });
  ctfidfIndex.forEach((arr) => arr.sort((a, b) => b.weight - a.weight));

  let umapView;

  const syncInspector = () => {
    const topic = topicsById.get(state.selectedMapTopic);
    renderInspector({
      topic,
      corpusAvg: study.corpus.hate_pct,
      pointIdx: state.selectedPointIdx,
      feedIndices: state.feedIndices,
      feedFilter: state.feedFilter,
      activeCtfidfTerm: state.activeCtfidfTerm,
      tweetsMasked,
      umapData,
      onRollPoint: () => {
        const idx = umapView.sampleVisiblePoint(state.selectedMapTopic);
        if (idx >= 0) {
          state.selectedPointIdx = idx;
          state.feedIndices = sampleFeed(state.selectedMapTopic, state.feedFilter, idx);
          umapView.triggerPulse(idx);
          syncInspector();
        }
      },
      onFilterFeed: (ff) => {
        state.feedFilter = ff;
        state.feedIndices = sampleFeed(state.selectedMapTopic, ff);
        syncInspector();
      },
      onShuffleFeed: () => {
        state.feedIndices = sampleFeed(state.selectedMapTopic, state.feedFilter);
        syncInspector();
      },
      onSelectFeedIdx: (idx) => {
        state.selectedPointIdx = idx;
        umapView.focusPoint(idx, Math.max(umapView.zoom, 3.2));
        syncInspector();
      },
      onSelectTerm: (term) => {
        if (state.activeCtfidfTerm && state.activeCtfidfTerm.toLowerCase() === term.toLowerCase()) {
          clearCtfidfTerm();
        } else {
          applyCtfidfTerm(term);
        }
      },
      onJumpToLanguage: jumpToLanguage,
    });
  };

  const locatePointOnMap = (idx) => {
    const tid = umapData.t[idx];
    state.selectedMapTopic = tid;
    state.selectedPointIdx = idx;
    state.feedFilter = "all";
    state.feedIndices = sampleFeed(tid, "all", idx);
    umapView.focusPoint(idx, 3.6);
    syncInspector();
    document.getElementById("map").scrollIntoView({ behavior: "smooth" });
  };

  const locateTopicOnMap = (tid) => {
    state.selectedMapTopic = tid;
    state.feedFilter = "all";
    state.feedIndices = sampleFeed(tid, "all");
    state.selectedPointIdx = state.feedIndices[0] ?? -1;
    umapView.setState({ selectedTopicId: tid, selectedPointIdx: state.selectedPointIdx });
    umapView.focusTopic(tid, 3.2);
    syncInspector();
    document.getElementById("map").scrollIntoView({ behavior: "smooth" });
  };

  // 1. Cluster Map
  const statsBadge = document.getElementById("map-live-stats");
  umapView = new UmapCanvasView(
    document.getElementById("umap-canvas"),
    umapData,
    topicsById,
    tooltip,
    (tid, idx) => {
      const topicChanged = tid !== state.selectedMapTopic;
      state.selectedMapTopic = tid;
      state.selectedPointIdx = idx;
      if (topicChanged) {
        state.feedFilter = state.labelFilter === "all" ? "all" : state.labelFilter;
        state.feedIndices = sampleFeed(tid, state.feedFilter, idx);
      } else if (!state.feedIndices.includes(idx)) {
        state.feedIndices = [idx, ...state.feedIndices.slice(0, 4)];
      }
      umapView.setState({ selectedTopicId: tid, selectedPointIdx: idx });
      syncInspector();
    },
    ({ count, pct }) => {
      statsBadge.textContent = `${count.toLocaleString()} tweets · ${pct.toFixed(1)}% hate`;
    },
    tweetsMasked
  );
  umapView.setState({ selectedPointIdx: state.selectedPointIdx });
  renderMapLegend("theme");
  syncInspector();

  setupSegmented("map-color-group", "color", (mode) => {
    umapView.setState({ colorMode: mode });
    renderMapLegend(mode);
  });
  setupSegmented("map-label-filter", "label", (val) => {
    state.labelFilter = val;
    state.feedFilter = val === "all" ? "all" : val;
    const matchesCurrent =
      state.selectedPointIdx >= 0 &&
      (val === "all" ||
        (val === "hate" && umapData.h[state.selectedPointIdx] === 1) ||
        (val === "nonhate" && umapData.h[state.selectedPointIdx] === 0));
    state.feedIndices = sampleFeed(
      state.selectedMapTopic,
      state.feedFilter,
      matchesCurrent ? state.selectedPointIdx : -1
    );
    if (!matchesCurrent) state.selectedPointIdx = state.feedIndices[0] ?? -1;
    umapView.setState({ labelFilter: val, selectedPointIdx: state.selectedPointIdx });
    syncInspector();
  });
  document.getElementById("toggle-hide-outliers").addEventListener("change", (ev) => {
    umapView.setState({ hideOutliers: ev.target.checked });
  });
  document.getElementById("toggle-non-news").addEventListener("change", (ev) => {
    umapView.setState({ nonNewsOnly: ev.target.checked });
  });
  document.getElementById("toggle-all-labels").addEventListener("change", (ev) => {
    umapView.setState({ showAllLabels: ev.target.checked });
  });
  document.getElementById("map-zoom-in").addEventListener("click", () => umapView.zoomAt(1.35));
  document.getElementById("map-zoom-out").addEventListener("click", () => umapView.zoomAt(1 / 1.35));
  document.getElementById("map-focus-btn").addEventListener("click", () => {
    if (state.selectedMapTopic >= 0) umapView.focusTopic(state.selectedMapTopic);
  });
  document.getElementById("map-random-btn").addEventListener("click", () => {
    const idx = umapView.sampleVisiblePoint();
    if (idx >= 0) {
      const tid = umapData.t[idx];
      state.selectedMapTopic = tid;
      state.selectedPointIdx = idx;
      state.feedFilter = state.labelFilter === "all" ? "all" : state.labelFilter;
      state.feedIndices = sampleFeed(tid, state.feedFilter, idx);
      umapView.focusPoint(idx, 3.6);
      syncInspector();
    }
  });
  document.getElementById("map-zoom-reset").addEventListener("click", () => umapView.resetCamera());
  window.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") umapView.resetCamera();
  });

  const ctfidfQuickTerms = [
    "commercial",
    "corrupt",
    "only binay",
    "makati",
    "ombudsman",
    "robredo",
    "tangina",
    "duterte poe",
  ];
  const ctfidfPillsEl = document.getElementById("map-ctfidf-pills");
  const activeTermEl = document.getElementById("map-active-term");
  const mapSearch = document.getElementById("map-search");
  const mapDropdown = document.getElementById("map-search-results");

  ctfidfPillsEl.innerHTML = ctfidfQuickTerms
    .map((term) => `<button type="button" class="ctfidf-pill" data-term="${escapeHtml(term)}">${escapeHtml(term)}</button>`)
    .join("");

  function syncCtfidfUI(matchedTids = []) {
    ctfidfPillsEl.querySelectorAll(".ctfidf-pill").forEach((b) => {
      b.classList.toggle(
        "active",
        Boolean(state.activeCtfidfTerm) && b.dataset.term.toLowerCase() === state.activeCtfidfTerm.toLowerCase()
      );
    });
    if (!state.activeCtfidfTerm) {
      activeTermEl.hidden = true;
      activeTermEl.innerHTML = "";
      return;
    }
    const codes = matchedTids.map((id) => topicsById.get(id)?.display_code).filter(Boolean).join(", ");
    activeTermEl.hidden = false;
    activeTermEl.innerHTML = `
      <span>c-TF-IDF: <strong>“${escapeHtml(state.activeCtfidfTerm)}”</strong> · ${matchedTids.length} cluster${matchedTids.length === 1 ? "" : "s"} (${codes})</span>
      <button type="button" class="active-term-clear" id="clear-ctfidf-btn" aria-label="Clear term filter">×</button>
    `;
    document.getElementById("clear-ctfidf-btn").addEventListener("click", clearCtfidfTerm);
  }

  function applyCtfidfTerm(rawTerm) {
    const q = rawTerm.trim().toLowerCase();
    if (!q) return;
    let hits = ctfidfIndex.get(q);
    let canonical = hits?.[0]?.term || rawTerm.trim();
    if (!hits) {
      const topicHits = new Map();
      ctfidfIndex.forEach((arr, k) => {
        if (k.includes(q)) {
          arr.forEach((h) => {
            const prev = topicHits.get(h.topic_id);
            if (!prev || h.weight > prev.weight) topicHits.set(h.topic_id, h);
          });
        }
      });
      hits = Array.from(topicHits.values()).sort((a, b) => b.weight - a.weight);
      canonical = rawTerm.trim();
    }
    if (!hits || !hits.length) return;

    const tids = hits.map((h) => h.topic_id);
    const topTid = tids[0];
    state.activeCtfidfTerm = canonical;
    state.selectedMapTopic = topTid;
    state.feedFilter = state.labelFilter === "all" ? "all" : state.labelFilter;
    state.feedIndices = sampleFeed(topTid, state.feedFilter);
    state.selectedPointIdx = state.feedIndices[0] ?? -1;
    mapDropdown.hidden = true;
    mapSearch.value = canonical;
    umapView.setState({
      matchedTopicIds: new Set(tids),
      selectedTopicId: topTid,
      selectedPointIdx: state.selectedPointIdx,
    });
    umapView.focusTopic(topTid, tids.length > 1 ? 2.1 : 3.0);
    syncCtfidfUI(tids);
    syncInspector();
  }

  function clearCtfidfTerm() {
    state.activeCtfidfTerm = "";
    mapSearch.value = "";
    mapDropdown.hidden = true;
    umapView.setState({ matchedTopicIds: null });
    umapView.resetCamera();
    syncCtfidfUI([]);
    syncInspector();
  }

  ctfidfPillsEl.querySelectorAll(".ctfidf-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      const term = btn.dataset.term;
      if (state.activeCtfidfTerm && state.activeCtfidfTerm.toLowerCase() === term.toLowerCase()) {
        clearCtfidfTerm();
      } else {
        applyCtfidfTerm(term);
      }
    });
  });

  let topSearchAction = null;
  mapSearch.addEventListener("input", () => {
    const q = mapSearch.value.trim().toLowerCase();
    if (!q) {
      topSearchAction = null;
      clearCtfidfTerm();
      return;
    }
    state.activeCtfidfTerm = "";
    syncCtfidfUI([]);

    const termMatches = Array.from(ctfidfIndex.entries())
      .filter(([k]) => k.includes(q))
      .map(([k, hits]) => ({ key: k, term: hits[0].term, hits }))
      .sort((a, b) => (a.key.startsWith(q) ? -1 : 1) - (b.key.startsWith(q) ? -1 : 1) || b.hits.length - a.hits.length)
      .slice(0, 5);

    const clusterMatches = study.topics
      .filter((t) => {
        if (t.topic_id < 0) return false;
        const kws = t.terms.map((x) => x.term).join(" ");
        return (
          t.display_code.toLowerCase().includes(q) ||
          t.topic_name.toLowerCase().includes(q) ||
          kws.toLowerCase().includes(q)
        );
      })
      .slice(0, 4);

    const previewTids = new Set([
      ...termMatches.flatMap((m) => m.hits.map((h) => h.topic_id)),
      ...clusterMatches.map((m) => m.topic_id),
    ]);
    umapView.setState({ matchedTopicIds: previewTids });

    if (!termMatches.length && !clusterMatches.length) {
      topSearchAction = null;
      mapDropdown.innerHTML = `<div class="search-item"><span>No matching c-TF-IDF terms or clusters</span></div>`;
    } else {
      let html = "";
      if (termMatches.length) {
        html += `<div class="search-section-hdr">c-TF-IDF Terms</div>`;
        html += termMatches
          .map((m) => {
            const codes = m.hits.map((h) => topicsById.get(h.topic_id)?.display_code).filter(Boolean).join(", ");
            return `
              <button type="button" class="search-item" data-term="${escapeHtml(m.term)}">
                <span><code>${escapeHtml(m.term)}</code></span>
                <span class="search-item-meta">${codes}</span>
              </button>`;
          })
          .join("");
      }
      if (clusterMatches.length) {
        html += `<div class="search-section-hdr">Clusters</div>`;
        html += clusterMatches
          .map(
            (m) => `
            <button type="button" class="search-item" data-tid="${m.topic_id}">
              <span><strong>${m.display_code}</strong> · ${escapeHtml(m.short_name)}</span>
              <span class="search-item-meta">${m.hate_pct.toFixed(1)}% hate</span>
            </button>`
          )
          .join("");
      }
      mapDropdown.innerHTML = html;

      if (termMatches.length) {
        topSearchAction = () => applyCtfidfTerm(termMatches[0].term);
      } else if (clusterMatches.length) {
        topSearchAction = () => {
          const tid = clusterMatches[0].topic_id;
          state.selectedMapTopic = tid;
          state.feedFilter = state.labelFilter === "all" ? "all" : state.labelFilter;
          state.feedIndices = sampleFeed(tid, state.feedFilter);
          state.selectedPointIdx = state.feedIndices[0] ?? -1;
          mapDropdown.hidden = true;
          mapSearch.value = `${topicsById.get(tid).display_code} · ${topicsById.get(tid).short_name}`;
          umapView.setState({ selectedTopicId: tid, selectedPointIdx: state.selectedPointIdx, matchedTopicIds: null });
          umapView.focusTopic(tid);
          syncInspector();
        };
      }

      mapDropdown.querySelectorAll(".search-item[data-term]").forEach((btn) => {
        btn.addEventListener("click", () => applyCtfidfTerm(btn.dataset.term));
      });
      mapDropdown.querySelectorAll(".search-item[data-tid]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const tid = Number(btn.dataset.tid);
          state.selectedMapTopic = tid;
          state.feedFilter = state.labelFilter === "all" ? "all" : state.labelFilter;
          state.feedIndices = sampleFeed(tid, state.feedFilter);
          state.selectedPointIdx = state.feedIndices[0] ?? -1;
          mapDropdown.hidden = true;
          mapSearch.value = `${topicsById.get(tid).display_code} · ${topicsById.get(tid).short_name}`;
          umapView.setState({ selectedTopicId: tid, selectedPointIdx: state.selectedPointIdx, matchedTopicIds: null });
          umapView.focusTopic(tid);
          syncInspector();
        });
      });
    }
    mapDropdown.hidden = false;
  });

  mapSearch.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && topSearchAction) {
      ev.preventDefault();
      topSearchAction();
    }
  });

  document.addEventListener("click", (ev) => {
    if (!ev.target.closest(".map-search-wrap")) mapDropdown.hidden = true;
    if (!ev.target.closest(".word-search-wrap")) {
      const wd = document.getElementById("word-search-results");
      if (wd) wd.hidden = true;
    }
  });

  buildCategoryPills("map-category-pills", study.topics, true, (cat) => {
    umapView.setState({ categoryFilter: cat });
  });

  // 2. Hate-Label Spectrum + Candidate Spotlight + Topic Comparator
  const drawSpectrum = () => {
    renderSpectrumChart(document.getElementById("spectrum-chart"), study.topics, {
      sortMode: state.spectrumSort,
      categoryFilter: state.spectrumCategory,
      candidateFilter: state.spectrumCandidate,
      corpusAvg: study.corpus.hate_pct,
      tooltip,
      onSelectTopic: jumpToLanguage,
    });
  };
  buildCategoryPills("spectrum-category-pills", study.topics, false, (cat) => {
    state.spectrumCategory = cat;
    drawSpectrum();
  });
  buildCandidatePills("spectrum-candidate-pills", study.topics, (cand) => {
    state.spectrumCandidate = cand;
    drawSpectrum();
  });
  setupSegmented("spectrum-sort", "sort", (sortMode) => {
    state.spectrumSort = sortMode;
    drawSpectrum();
  });
  document.querySelectorAll(".contrast-card[data-jump-topic]").forEach((card) => {
    card.addEventListener("click", () => jumpToLanguage(Number(card.dataset.jumpTopic)));
  });
  drawSpectrum();

  const compA = document.getElementById("comp-select-a");
  const compB = document.getElementById("comp-select-b");
  const compOpts = interpretableTopics
    .map((t) => `<option value="${t.topic_id}">${t.display_code}: ${escapeHtml(t.short_name)} (${t.hate_pct.toFixed(1)}%)</option>`)
    .join("");
  compA.innerHTML = compOpts;
  compB.innerHTML = compOpts;
  const syncComparator = () => {
    compA.value = String(state.compA);
    compB.value = String(state.compB);
    renderComparator(study, topicsById, state.compA, state.compB, jumpToLanguage);
    document.querySelectorAll("#comp-presets .quick-pill").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.a) === state.compA && Number(b.dataset.b) === state.compB);
    });
  };
  compA.addEventListener("change", () => { state.compA = Number(compA.value); syncComparator(); });
  compB.addEventListener("change", () => { state.compB = Number(compB.value); syncComparator(); });
  document.getElementById("comp-swap-btn").addEventListener("click", () => {
    [state.compA, state.compB] = [state.compB, state.compA];
    syncComparator();
  });
  document.querySelectorAll("#comp-presets .quick-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.compA = Number(btn.dataset.a);
      state.compB = Number(btn.dataset.b);
      syncComparator();
    });
  });
  syncComparator();

  // 3. News Filter Dumbbell + Scrubber Animation
  const scrubber = document.getElementById("news-scrubber");
  const scrubPctEl = document.getElementById("news-scrubber-pct");
  const scrubReadout = document.getElementById("news-scrubber-readout");
  const playBtn = document.getElementById("news-play-btn");
  let scrubAnimRaf = null;

  const drawNews = () => {
    const r = state.newsScrubRatio;
    const removed = Math.round(study.corpus.news_tweets * r);
    const remainingTotal = study.corpus.clean_tweets - removed;
    const remainingHate = study.corpus.hate_tweets - (study.corpus.hate_tweets - study.corpus.non_news_hate_tweets) * r;
    const liveHatePct = (100 * remainingHate) / remainingTotal;
    scrubPctEl.textContent = `${Math.round(r * 100)}%`;
    scrubReadout.innerHTML = `<span>Removed: <strong>${removed.toLocaleString()}</strong> / ${study.corpus.news_tweets.toLocaleString()} news</span><span class="meta-sep">·</span><span>Corpus hate: <strong>${liveHatePct.toFixed(2)}%</strong></span>`;

    renderNewsDumbbellChart(document.getElementById("news-dumbbell-chart"), study.topics, {
      sortMode: state.newsSort,
      scrubRatio: r,
      tooltip,
      onSelectTopic: jumpToLanguage,
    });
  };

  scrubber.addEventListener("input", () => {
    if (scrubAnimRaf) {
      cancelAnimationFrame(scrubAnimRaf);
      scrubAnimRaf = null;
      playBtn.textContent = "▶ Play Shift";
    }
    state.newsScrubRatio = Number(scrubber.value) / 100;
    drawNews();
  });

  playBtn.addEventListener("click", () => {
    if (scrubAnimRaf) {
      cancelAnimationFrame(scrubAnimRaf);
      scrubAnimRaf = null;
      playBtn.textContent = "▶ Play Shift";
      return;
    }
    playBtn.textContent = "❚❚ Playing";
    const start = performance.now();
    const duration = 1800;
    const easeInOut = (p) => (p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2);
    const step = (now) => {
      const p = Math.min(1, (now - start) / duration);
      const val = easeInOut(p);
      state.newsScrubRatio = val;
      scrubber.value = String(Math.round(val * 100));
      drawNews();
      if (p < 1) scrubAnimRaf = requestAnimationFrame(step);
      else {
        scrubAnimRaf = null;
        playBtn.textContent = "▶ Replay Shift";
      }
    };
    scrubAnimRaf = requestAnimationFrame(step);
  });

  setupSegmented("news-sort", "sort", (sortMode) => {
    state.newsSort = sortMode;
    drawNews();
  });
  drawNews();

  // 4. Language Explorer + Cross-Topic Word Tracker
  const featuredIds = [
    { id: 2, label: "T02 · TV Ads" },
    { id: 6, label: "T06 · Profane Ads" },
    { id: 9, label: "T09 · Corruption Probe" },
    { id: 12, label: "T12 · Roxas–Robredo" },
    { id: 3, label: "T03 · Roxas Vote" },
  ];
  const quickPillsWrap = document.getElementById("lang-quick-pills");
  quickPillsWrap.innerHTML = featuredIds
    .map((f) => `<button type="button" class="quick-pill ${f.id === state.langTopicId ? "active" : ""}" data-tid="${f.id}">${f.label}</button>`)
    .join("");

  const selectEl = document.getElementById("lang-topic-select");
  selectEl.innerHTML = interpretableTopics
    .map((t) => `<option value="${t.topic_id}">${t.display_code}: ${escapeHtml(t.short_name)} (${t.hate_pct.toFixed(1)}%)</option>`)
    .join("");
  selectEl.value = String(state.langTopicId);

  function updateQuickPills() {
    quickPillsWrap.querySelectorAll(".quick-pill").forEach((b) => {
      b.classList.toggle("active", Number(b.dataset.tid) === state.langTopicId);
    });
  }

  function drawLanguageSection() {
    const topic = topicsById.get(state.langTopicId);
    const langEntry = study.language[String(state.langTopicId)];
    renderLanguageChart(document.getElementById("language-bar-chart"), langEntry, state.langGram, tooltip);
    renderContextualExamples(topic, langEntry);
    document.getElementById("lang-metric-note").textContent =
      state.langGram === "unigrams"
        ? "Monroe Fightin' Words log-odds z-score (α₀ = 1,000, min_df ≥ 5). Negative favors Non-Hate; positive favors Hate."
        : "Tweet-share difference (Hate % minus Non-Hate %) across bounded n-grams (min_df ≥ 5).";
  }

  quickPillsWrap.querySelectorAll(".quick-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.langTopicId = Number(btn.dataset.tid);
      selectEl.value = String(state.langTopicId);
      updateQuickPills();
      drawLanguageSection();
    });
  });

  selectEl.addEventListener("change", (ev) => {
    state.langTopicId = Number(ev.target.value);
    updateQuickPills();
    drawLanguageSection();
  });

  setupSegmented("lang-gram-group", "gram", (gram) => {
    state.langGram = gram;
    drawLanguageSection();
  });
  drawLanguageSection();

  const allWords = Object.keys(wordIndex.words);
  const presetWords = ["ka", "nognog", "mo", "corrupt", "vp", "via", "tangina", "only", "makati", "vote"];
  const wordPresetsEl = document.getElementById("word-presets");
  const wordSearch = document.getElementById("word-search");
  const wordDropdown = document.getElementById("word-search-results");
  const wordSummary = document.getElementById("word-summary");

  wordPresetsEl.innerHTML = presetWords
    .map((w) => `<button type="button" class="quick-pill ${w === state.activeWord ? "active" : ""}" data-word="${w}">${w}</button>`)
    .join("");

  function selectWord(word) {
    if (!wordIndex.words[word]) return;
    state.activeWord = word;
    const entries = wordIndex.words[word];
    const hateTopics = entries.filter((e) => e[1] > 0).length;
    const nonTopics = entries.filter((e) => e[1] < 0).length;
    const maxEntry = entries[0];
    const topTopic = topicsById.get(maxEntry[0]);
    wordSummary.innerHTML = `<strong>“${escapeHtml(word)}”</strong> appears in <strong>${entries.length}</strong> topics (${hateTopics} hate-leaning, ${nonTopics} non-hate-leaning) · Peak |z| in <strong>${topTopic.display_code}</strong> (z = ${maxEntry[1] >= 0 ? "+" : ""}${maxEntry[1].toFixed(2)}) · Click any bar to inspect that topic`;

    wordPresetsEl.querySelectorAll(".quick-pill").forEach((b) => {
      b.classList.toggle("active", b.dataset.word === word);
    });
    renderWordTrackerChart(document.getElementById("word-tracker-chart"), word, entries, topicsById, tooltip, jumpToLanguage);
  }

  wordPresetsEl.querySelectorAll(".quick-pill").forEach((btn) => {
    btn.addEventListener("click", () => {
      wordSearch.value = "";
      selectWord(btn.dataset.word);
    });
  });

  wordSearch.addEventListener("input", () => {
    const q = wordSearch.value.trim().toLowerCase();
    if (!q) {
      wordDropdown.hidden = true;
      return;
    }
    const matches = allWords
      .filter((w) => w.includes(q))
      .sort((a, b) => (a.startsWith(q) ? -1 : 1) - (b.startsWith(q) ? -1 : 1) || wordIndex.words[b].length - wordIndex.words[a].length)
      .slice(0, 10);

    if (!matches.length) {
      wordDropdown.innerHTML = `<div class="search-item"><span>No word with min_df ≥ 5 found</span></div>`;
    } else {
      wordDropdown.innerHTML = matches
        .map(
          (w) => `
          <button type="button" class="search-item" data-word="${escapeHtml(w)}">
            <span><code>${escapeHtml(w)}</code></span>
            <span class="search-item-meta">${wordIndex.words[w].length} topics</span>
          </button>`
        )
        .join("");
      wordDropdown.querySelectorAll(".search-item[data-word]").forEach((btn) => {
        btn.addEventListener("click", () => {
          const w = btn.dataset.word;
          wordSearch.value = w;
          wordDropdown.hidden = true;
          selectWord(w);
        });
      });
    }
    wordDropdown.hidden = false;
  });

  wordSearch.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      const q = wordSearch.value.trim().toLowerCase();
      if (wordIndex.words[q]) {
        wordDropdown.hidden = true;
        selectWord(q);
      }
    }
  });
  selectWord(state.activeWord);

  // 5. Interactive Playground
  setupPlayground({
    umapData,
    wordIndex,
    tweetsMasked,
    topicsById,
    interpretableTopics,
    cleanPool,
    onLocatePoint: locatePointOnMap,
    onLocateTopic: locateTopicOnMap,
  });

  // 6. Named Entities
  const drawNerTop = () => {
    const rows = study.ner.top_entities[state.nerType];
    const selectedName = state.selectedEntities[state.nerType] || rows[0]?.entity;
    const selectedObj = rows.find((r) => r.entity === selectedName) || rows[0];
    renderNerTopChart(document.getElementById("ner-top-chart"), rows, tooltip, {
      selectedEntity: selectedObj?.entity,
      onSelectEntity: (entName) => {
        state.selectedEntities[state.nerType] = entName;
        drawNerTop();
      },
    });
    renderEntityDrilldown(selectedObj, topicsById, jumpToLanguage);
  };
  const drawNerDensity = () => {
    renderNerDensityChart(document.getElementById("ner-density-chart"), study.ner, state.nerDensityView, tooltip, topicsById);
  };
  setupSegmented("ner-type-tabs", "etype", (etype) => {
    state.nerType = etype;
    drawNerTop();
  });
  setupSegmented("ner-density-tabs", "dview", (dview) => {
    state.nerDensityView = dview;
    drawNerDensity();
  });
  drawNerTop();
  drawNerDensity();

  // 7. Hyperparameters + Navigation + Citation
  renderHyperparameterTable(study.hyperparameters);
  setupScrollTracking();
  setupCitationButtons();
}

init().catch((err) => {
  console.error("Failed to initialize study visualization:", err);
});
