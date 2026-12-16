/**
 * Interactive SVG and Canvas charts for the CSCI 161.03 portfolio site.
 */

export const THEME_ORDER = [
  "Ad Backlash, Slogans & Mockery",
  "Voting, Debates & Comparisons",
  "Investigative & News Coverage",
  "Campaign Outreach",
  "Unclear Mixed Clusters",
  "Outliers",
];

export const THEME_COLORS = {
  "Ad Backlash, Slogans & Mockery": "#C44E52",
  "Voting, Debates & Comparisons": "#3B5998",
  "Investigative & News Coverage": "#C98216",
  "Campaign Outreach": "#2A9D8F",
  "Unclear Mixed Clusters": "#9A8F85",
  Outliers: "#D6D3CE",
};

export const THEME_SHORT = {
  "Ad Backlash, Slogans & Mockery": "Ad Backlash & Mockery",
  "Voting, Debates & Comparisons": "Voting & Debates",
  "Investigative & News Coverage": "Investigative & News",
  "Campaign Outreach": "Campaign Outreach",
  "Unclear Mixed Clusters": "Unclear Mixed",
  Outliers: "Outliers",
};

const SVG_NS = "http://www.w3.org/2000/svg";

function svgEl(tag, attrs = {}, textContent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v !== null && v !== undefined) {
      node.setAttribute(k, String(v));
    }
  }
  if (textContent !== null) {
    node.textContent = textContent;
  }
  return node;
}

export function rateToColor(pct) {
  const clamped = Math.max(0, Math.min(80, pct));
  const t = clamped / 80;
  let r, g, b;
  if (t < 0.5) {
    const u = t * 2;
    r = Math.round(42 + (217 - 42) * u);
    g = Math.round(157 + (180 - 157) * u);
    b = Math.round(143 + (90 - 143) * u);
  } else {
    const u = (t - 0.5) * 2;
    r = Math.round(217 + (196 - 217) * u);
    g = Math.round(180 + (78 - 180) * u);
    b = Math.round(90 + (82 - 90) * u);
  }
  return `rgb(${r}, ${g}, ${b})`;
}

export class TooltipController {
  constructor(el) {
    this.el = el;
    window.addEventListener("scroll", () => this.hide(), { passive: true });
  }

  show(event, html) {
    this.el.innerHTML = html;
    this.el.classList.add("visible");
    this.el.setAttribute("aria-hidden", "false");
    this.move(event);
  }

  move(event) {
    const pad = 14;
    const rect = this.el.getBoundingClientRect();
    let x = event.clientX + pad;
    let y = event.clientY + pad;
    if (x + rect.width > window.innerWidth - 12) {
      x = Math.max(12, event.clientX - rect.width - pad);
    }
    if (y + rect.height > window.innerHeight - 12) {
      y = Math.max(12, event.clientY - rect.height - pad);
    }
    this.el.style.left = `${x}px`;
    this.el.style.top = `${y}px`;
  }

  hide() {
    this.el.classList.remove("visible");
    this.el.setAttribute("aria-hidden", "true");
  }
}

/* =========================================================================
   1. Interactive Canvas Cluster Map (17,596 points)
   ========================================================================= */
export class UmapCanvasView {
  constructor(canvas, umapData, topicsById, tooltip, onSelectPoint, onStatsChange, tweetsMasked = null) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.umap = umapData;
    this.topicsById = topicsById;
    this.tooltip = tooltip;
    this.onSelectPoint = onSelectPoint;
    this.onStatsChange = onStatsChange;
    this.tweetsMasked = tweetsMasked;

    this.colorMode = "theme"; // theme | hate | rate
    this.labelFilter = "all"; // all | hate | nonhate
    this.hideOutliers = false;
    this.nonNewsOnly = false;
    this.showAllLabels = false;
    this.categoryFilter = "ALL";
    this.matchedTopicIds = null;
    this.selectedTopicId = 2;
    this.selectedPointIdx = -1;
    this.hoverIdx = -1;

    this.zoom = 1;
    this.panX = 0;
    this.panY = 0;
    this.animRaf = null;
    this.pulseRaf = null;
    this.pulseStart = 0;
    this.isDragging = false;
    this.dragMoved = 0;

    this.screenX = new Float32Array(umapData.x.length);
    this.screenY = new Float32Array(umapData.y.length);
    this.visibleMask = new Uint8Array(umapData.x.length);

    this.resize();
    this.draw();
    requestAnimationFrame(() => {
      this.resize();
      this.draw();
    });
    window.addEventListener("resize", () => {
      this.resize();
      this.draw();
    });
    this.bindEvents();
  }

  baseCoords(nx, ny) {
    const padX = 28;
    const padY = 26;
    const spanX = this.width - padX * 2;
    const spanY = this.height - padY * 2;
    return [padX + nx * spanX, padY + (1 - ny) * spanY];
  }

  toViewX(bx) {
    return this.width / 2 + (bx - this.width / 2) * this.zoom + this.panX;
  }

  toViewY(by) {
    return this.height / 2 + (by - this.height / 2) * this.zoom + this.panY;
  }

  recomputeScreenCoords() {
    const { x, y } = this.umap;
    for (let i = 0; i < x.length; i++) {
      const [bx, by] = this.baseCoords(x[i], y[i]);
      this.screenX[i] = this.toViewX(bx);
      this.screenY[i] = this.toViewY(by);
    }
  }

  resize() {
    const rect = this.canvas.parentElement.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(320, Math.floor(rect.width));
    this.height = Math.max(320, Math.floor(rect.height));
    this.canvas.width = this.width * dpr;
    this.canvas.height = this.height * dpr;
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.recomputeScreenCoords();
  }

  animateCamera(targetZoom, targetPanX, targetPanY, duration = 420) {
    if (this.animRaf) cancelAnimationFrame(this.animRaf);
    const startZ = this.zoom;
    const startX = this.panX;
    const startY = this.panY;
    const t0 = performance.now();
    const ease = (p) => 1 - Math.pow(1 - p, 3);

    const step = (now) => {
      const p = Math.min(1, (now - t0) / duration);
      const k = ease(p);
      this.zoom = startZ + (targetZoom - startZ) * k;
      this.panX = startX + (targetPanX - startX) * k;
      this.panY = startY + (targetPanY - startY) * k;
      this.recomputeScreenCoords();
      this.draw();
      if (p < 1) {
        this.animRaf = requestAnimationFrame(step);
      } else {
        this.animRaf = null;
      }
    };
    this.animRaf = requestAnimationFrame(step);
  }

  zoomAt(factor, cx = this.width / 2, cy = this.height / 2) {
    if (this.animRaf) {
      cancelAnimationFrame(this.animRaf);
      this.animRaf = null;
    }
    const nextZoom = Math.max(1, Math.min(8, this.zoom * factor));
    const ratio = nextZoom / this.zoom;
    if (nextZoom <= 1.01) {
      this.zoom = 1;
      this.panX = 0;
      this.panY = 0;
    } else {
      this.panX = cx - (cx - (this.width / 2 + this.panX)) * ratio - this.width / 2;
      this.panY = cy - (cy - (this.height / 2 + this.panY)) * ratio - this.height / 2;
      this.zoom = nextZoom;
    }
    this.recomputeScreenCoords();
    this.draw();
  }

  focusTopic(tid, targetZoom = 3.2) {
    const c = this.umap.centroids[String(tid)];
    if (!c) {
      this.resetCamera();
      return;
    }
    const [bx, by] = this.baseCoords(c.x, c.y);
    const targetPanX = -(bx - this.width / 2) * targetZoom;
    const targetPanY = -(by - this.height / 2) * targetZoom;
    this.animateCamera(targetZoom, targetPanX, targetPanY, 420);
  }

  triggerPulse(idx) {
    this.selectedPointIdx = idx;
    if (this.pulseRaf) cancelAnimationFrame(this.pulseRaf);
    this.pulseStart = performance.now();
    const step = (now) => {
      this.draw();
      if (now - this.pulseStart < 1200) {
        this.pulseRaf = requestAnimationFrame(step);
      } else {
        this.pulseRaf = null;
      }
    };
    this.pulseRaf = requestAnimationFrame(step);
  }

  focusPoint(idx, targetZoom = 3.6) {
    if (idx < 0 || idx >= this.umap.x.length) return;
    this.selectedTopicId = this.umap.t[idx];
    const [bx, by] = this.baseCoords(this.umap.x[idx], this.umap.y[idx]);
    const targetPanX = -(bx - this.width / 2) * targetZoom;
    const targetPanY = -(by - this.height / 2) * targetZoom;
    this.triggerPulse(idx);
    this.animateCamera(targetZoom, targetPanX, targetPanY, 450);
  }

  matchesLabel(hateFlag) {
    if (this.labelFilter === "hate") return hateFlag === 1;
    if (this.labelFilter === "nonhate") return hateFlag === 0;
    return true;
  }

  sampleVisiblePoint(topicFilter = null) {
    const { t, h, n } = this.umap;
    const hasCatFilter = this.categoryFilter !== "ALL";
    const hasSearchFilter = this.matchedTopicIds !== null;
    const pool = [];
    for (let i = 0; i < t.length; i++) {
      const tid = t[i];
      if (!this.matchesLabel(h[i])) continue;
      if (this.nonNewsOnly && n[i] === 1) continue;
      if (topicFilter !== null) {
        if (tid !== topicFilter) continue;
      } else {
        if (tid === -1 && this.hideOutliers) continue;
        if (hasCatFilter) {
          const topic = this.topicsById.get(tid);
          if (!topic || topic.category !== this.categoryFilter) continue;
        }
        if (hasSearchFilter && !this.matchedTopicIds.has(tid)) continue;
      }
      pool.push(i);
    }
    if (!pool.length) return -1;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  resetCamera() {
    this.animateCamera(1, 0, 0, 340);
  }

  setState(partial) {
    Object.assign(this, partial);
    this.draw();
  }

  pointColor(topicId, hateFlag) {
    if (this.colorMode === "hate") {
      return hateFlag === 1 ? "#C44E52" : "#2A9D8F";
    }
    const topic = this.topicsById.get(topicId);
    if (!topic) return "#D6D3CE";
    if (this.colorMode === "rate") {
      if (topicId === -1) return "#D6D3CE";
      return rateToColor(topic.hate_pct);
    }
    return THEME_COLORS[topic.category] || "#D6D3CE";
  }

  draw() {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    const { t, h, n, centroids } = this.umap;
    const hasCatFilter = this.categoryFilter !== "ALL";
    const hasSearchFilter = this.matchedTopicIds !== null;
    const rScale = Math.min(1.6, 1 + (this.zoom - 1) * 0.14);

    let activeCount = 0;
    let activeHate = 0;

    // Pass 1: outliers
    for (let i = 0; i < t.length; i++) {
      const tid = t[i];
      if (tid !== -1) continue;
      if (this.hideOutliers || (this.nonNewsOnly && n[i] === 1) || !this.matchesLabel(h[i])) {
        this.visibleMask[i] = 0;
        continue;
      }
      this.visibleMask[i] = 1;
      const inSlice = (!hasCatFilter || this.categoryFilter === "Outliers") && !hasSearchFilter;
      if (inSlice) {
        activeCount++;
        if (h[i] === 1) activeHate++;
      }
      if (
        this.screenX[i] < -8 || this.screenX[i] > this.width + 8 ||
        this.screenY[i] < -8 || this.screenY[i] > this.height + 8
      ) continue;
      ctx.globalAlpha = inSlice ? (this.colorMode === "hate" ? 0.25 : 0.32) : 0.08;
      ctx.fillStyle = this.colorMode === "hate" ? (h[i] === 1 ? "#C44E52" : "#2A9D8F") : "#CFCBC4";
      ctx.beginPath();
      ctx.arc(this.screenX[i], this.screenY[i], 1.5 * rScale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pass 2: clustered non-selected points
    for (let i = 0; i < t.length; i++) {
      const tid = t[i];
      if (tid === -1) continue;
      if ((this.nonNewsOnly && n[i] === 1) || !this.matchesLabel(h[i])) {
        this.visibleMask[i] = 0;
        continue;
      }
      this.visibleMask[i] = 1;

      const topic = this.topicsById.get(tid);
      const catMatch = !hasCatFilter || (topic && topic.category === this.categoryFilter);
      const searchMatch = !hasSearchFilter || this.matchedTopicIds.has(tid);
      const inSlice = catMatch && searchMatch;
      if (inSlice) {
        activeCount++;
        if (h[i] === 1) activeHate++;
      }
      if (tid === this.selectedTopicId) continue;
      if (
        this.screenX[i] < -8 || this.screenX[i] > this.width + 8 ||
        this.screenY[i] < -8 || this.screenY[i] > this.height + 8
      ) continue;

      ctx.globalAlpha = inSlice ? 0.74 : 0.1;
      ctx.fillStyle = this.pointColor(tid, h[i]);
      ctx.beginPath();
      ctx.arc(this.screenX[i], this.screenY[i], (inSlice ? 2.1 : 1.5) * rScale, 0, Math.PI * 2);
      ctx.fill();
    }

    // Pass 3: selected cluster highlighted
    if (this.selectedTopicId !== null && this.selectedTopicId !== undefined) {
      for (let i = 0; i < t.length; i++) {
        if (t[i] !== this.selectedTopicId || !this.visibleMask[i]) continue;
        if (
          this.screenX[i] < -8 || this.screenX[i] > this.width + 8 ||
          this.screenY[i] < -8 || this.screenY[i] > this.height + 8
        ) continue;
        ctx.globalAlpha = 0.94;
        ctx.fillStyle = this.pointColor(t[i], h[i]);
        ctx.beginPath();
        ctx.arc(this.screenX[i], this.screenY[i], 2.7 * rScale, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    if (this.onStatsChange) {
      this.onStatsChange({
        count: activeCount,
        hateCount: activeHate,
        pct: activeCount > 0 ? (100 * activeHate) / activeCount : 0,
      });
    }

    // Pass 4: centroid badges
    ctx.globalAlpha = 1;
    const showAll = this.showAllLabels || this.zoom >= 1.5;
    const badgeIds = showAll
      ? Array.from({ length: 25 }, (_, i) => i)
      : [0, 1, 2, 9, 12, 22, this.selectedTopicId];

    for (const tid of new Set(badgeIds)) {
      if (tid < 0 || !centroids[String(tid)]) continue;
      const topic = this.topicsById.get(tid);
      if (!topic) continue;
      if (hasCatFilter && topic.category !== this.categoryFilter && tid !== this.selectedTopicId) {
        continue;
      }
      if (hasSearchFilter && !this.matchedTopicIds.has(tid) && tid !== this.selectedTopicId) {
        continue;
      }
      const c = centroids[String(tid)];
      const [bx, by] = this.baseCoords(c.x, c.y);
      const cx = this.toViewX(bx);
      const cy = this.toViewY(by);
      if (cx < -24 || cx > this.width + 24 || cy < -16 || cy > this.height + 16) continue;

      const isSelected = tid === this.selectedTopicId;
      const label = `${topic.display_code}`;

      ctx.font = isSelected ? "600 11px 'JetBrains Mono', monospace" : "500 10px 'JetBrains Mono', monospace";
      const tw = ctx.measureText(label).width;
      const bw = tw + 10;
      const bh = 18;
      ctx.fillStyle = isSelected ? "#141413" : "rgba(255, 255, 255, 0.92)";
      ctx.strokeStyle = isSelected ? "#141413" : "#D6D3CE";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.roundRect(cx - bw / 2, cy - bh / 2, bw, bh, 4);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = isSelected ? "#FFFFFF" : "#141413";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, cx, cy + 0.5);
    }

    // Selected tweet beacon ring + optional active pulse
    if (this.selectedPointIdx >= 0 && this.visibleMask[this.selectedPointIdx]) {
      const sx = this.screenX[this.selectedPointIdx];
      const sy = this.screenY[this.selectedPointIdx];
      const elapsed = performance.now() - this.pulseStart;
      if (elapsed >= 0 && elapsed < 1200) {
        const p = elapsed / 1200;
        ctx.strokeStyle = "#141413";
        ctx.globalAlpha = Math.max(0, 1 - p);
        ctx.lineWidth = 2.2;
        ctx.beginPath();
        ctx.arc(sx, sy, 6 + p * 22, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      ctx.fillStyle = "#141413";
      ctx.beginPath();
      ctx.arc(sx, sy, 4.6, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = "#FFFFFF";
      ctx.lineWidth = 1.6;
      ctx.stroke();
    }

    // Hover ring
    if (this.hoverIdx >= 0 && this.visibleMask[this.hoverIdx]) {
      ctx.globalAlpha = 1;
      ctx.strokeStyle = "#141413";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(this.screenX[this.hoverIdx], this.screenY[this.hoverIdx], 5.5, 0, Math.PI * 2);
      ctx.stroke();
    }
  }

  findNearest(mx, my) {
    let bestIdx = -1;
    let bestDist = 144;
    let bestClustered = false;
    const { t } = this.umap;

    for (let i = 0; i < t.length; i++) {
      if (!this.visibleMask[i]) continue;
      const dx = this.screenX[i] - mx;
      const dy = this.screenY[i] - my;
      const d2 = dx * dx + dy * dy;
      const isClustered = t[i] !== -1;
      if (d2 < bestDist || (isClustered && !bestClustered && d2 < 144)) {
        if (!bestClustered || isClustered || d2 < bestDist * 0.4) {
          bestDist = d2;
          bestIdx = i;
          bestClustered = isClustered;
        }
      }
    }
    return bestIdx;
  }

  bindEvents() {
    let startX = 0;
    let startY = 0;
    let startPanX = 0;
    let startPanY = 0;

    this.canvas.addEventListener("mousedown", (ev) => {
      this.isDragging = true;
      this.dragMoved = 0;
      startX = ev.clientX;
      startY = ev.clientY;
      startPanX = this.panX;
      startPanY = this.panY;
      this.canvas.style.cursor = "grabbing";
    });

    window.addEventListener("mousemove", (ev) => {
      if (!this.isDragging) return;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      this.dragMoved = Math.max(this.dragMoved, Math.hypot(dx, dy));
      if (this.zoom > 1.01) {
        this.panX = startPanX + dx;
        this.panY = startPanY + dy;
        this.recomputeScreenCoords();
        this.draw();
      }
    });

    window.addEventListener("mouseup", () => {
      if (this.isDragging) {
        this.isDragging = false;
        this.canvas.style.cursor = "crosshair";
      }
    });

    this.canvas.addEventListener("mousemove", (ev) => {
      if (this.isDragging) {
        this.tooltip.hide();
        return;
      }
      const rect = this.canvas.getBoundingClientRect();
      const mx = ev.clientX - rect.left;
      const my = ev.clientY - rect.top;
      const idx = this.findNearest(mx, my);
      if (idx !== this.hoverIdx) {
        this.hoverIdx = idx;
        this.draw();
      }
      if (idx >= 0) {
        const tid = this.umap.t[idx];
        const hate = this.umap.h[idx] === 1;
        const isNews = this.umap.n[idx] === 1;
        const topic = this.topicsById.get(tid);
        const rawTweet = this.tweetsMasked?.text?.[idx] || "";
        const snippet = rawTweet.length > 115 ? `${rawTweet.slice(0, 114)}…` : rawTweet;
        const safeSnippet = snippet
          .replaceAll("&", "&amp;")
          .replaceAll("<", "&lt;")
          .replaceAll(">", "&gt;");
        this.canvas.style.cursor = "pointer";
        this.tooltip.show(
          ev,
          `<div class="tt-title">${topic.display_code}: ${topic.short_name}</div>
           ${safeSnippet ? `<div style="margin:4px 0;color:#FAF9F6;">“${safeSnippet}”</div>` : ""}
           <div class="tt-mono">${hate ? "HATE (1)" : "NON-HATE (0)"} · ${isNews ? "News-like" : "Citizen"} · Click to inspect</div>`
        );
      } else {
        this.canvas.style.cursor = this.zoom > 1.01 ? "grab" : "crosshair";
        this.tooltip.hide();
      }
    });

    this.canvas.addEventListener("mouseleave", () => {
      this.hoverIdx = -1;
      this.draw();
      this.tooltip.hide();
    });

    this.canvas.addEventListener("click", (ev) => {
      if (this.dragMoved >= 4) return;
      const rect = this.canvas.getBoundingClientRect();
      const idx = this.findNearest(ev.clientX - rect.left, ev.clientY - rect.top);
      if (idx >= 0) {
        this.triggerPulse(idx);
        this.onSelectPoint(this.umap.t[idx], idx);
      }
    });

    this.canvas.addEventListener(
      "wheel",
      (ev) => {
        ev.preventDefault();
        const rect = this.canvas.getBoundingClientRect();
        const factor = ev.deltaY < 0 ? 1.18 : 1 / 1.18;
        this.zoomAt(factor, ev.clientX - rect.left, ev.clientY - rect.top);
      },
      { passive: false }
    );
  }
}

/* =========================================================================
   2. Hate-Label Spectrum Horizontal Bar Chart (21 Interpretable Topics)
   ========================================================================= */
export function renderSpectrumChart(container, topics, { sortMode, categoryFilter, candidateFilter = "ALL", corpusAvg, tooltip, onSelectTopic }) {
  container.innerHTML = "";
  let rows = topics.filter((t) => t.status === "interpretable");
  if (categoryFilter !== "ALL") {
    rows = rows.filter((t) => t.category === categoryFilter);
  }
  if (candidateFilter !== "ALL") {
    rows = rows.filter((t) => Array.isArray(t.candidates) && t.candidates.includes(candidateFilter));
  }

  if (sortMode === "volume") {
    rows.sort((a, b) => b.tweet_count - a.tweet_count);
  } else if (sortMode === "category") {
    rows.sort((a, b) => {
      const ca = THEME_ORDER.indexOf(a.category);
      const cb = THEME_ORDER.indexOf(b.category);
      return ca !== cb ? ca - cb : b.hate_pct - a.hate_pct;
    });
  } else {
    rows.sort((a, b) => b.hate_pct - a.hate_pct);
  }

  const width = 980;
  const margin = { top: 34, right: 86, bottom: 28, left: 304 };
  const rowH = 29;
  const height = margin.top + rows.length * rowH + margin.bottom;
  const innerW = width - margin.left - margin.right;

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}` });
  const xScale = (pct) => margin.left + (pct / 85) * innerW;

  [0, 20, 40, 60, 80].forEach((tick) => {
    const gx = xScale(tick);
    svg.appendChild(svgEl("line", {
      x1: gx, y1: margin.top - 6, x2: gx, y2: height - margin.bottom,
      stroke: "#ECE9E2", "stroke-width": 1,
    }));
    svg.appendChild(svgEl("text", {
      x: gx, y: height - 8, "text-anchor": "middle",
      fill: "#78716C", "font-size": 11, "font-family": "JetBrains Mono, monospace",
    }, `${tick}%`));
  });

  const avgX = xScale(corpusAvg);
  svg.appendChild(svgEl("line", {
    x1: avgX, y1: margin.top - 10, x2: avgX, y2: height - margin.bottom,
    stroke: "#141413", "stroke-width": 1.3, "stroke-dasharray": "4 3", opacity: 0.75,
  }));
  svg.appendChild(svgEl("text", {
    x: avgX, y: margin.top - 16, "text-anchor": "middle",
    fill: "#141413", "font-size": 11, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
  }, `Corpus avg ${corpusAvg.toFixed(2)}%`));

  rows.forEach((t, idx) => {
    const y = margin.top + idx * rowH;
    const barY = y + 6;
    const barH = 16;
    const color = THEME_COLORS[t.category];

    const g = svgEl("g", { class: "svg-row", style: "cursor:pointer" });
    g.appendChild(svgEl("rect", {
      x: 4, y, width: width - 8, height: rowH, rx: 4,
      fill: "transparent", class: "row-hover-bg",
    }));
    g.appendChild(svgEl("circle", { cx: 16, cy: y + rowH / 2, r: 4.5, fill: color }));
    g.appendChild(svgEl("text", {
      x: 28, y: y + rowH / 2 + 4,
      fill: "#57534E", "font-size": 11, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
    }, t.display_code));
    g.appendChild(svgEl("text", {
      x: 60, y: y + rowH / 2 + 4,
      fill: "#141413", "font-size": 12.5, "font-weight": 500,
    }, t.short_name));

    const bw = Math.max(2, xScale(t.hate_pct) - margin.left);
    g.appendChild(svgEl("rect", {
      x: margin.left, y: barY, width: bw, height: barH, rx: 3,
      fill: color, opacity: 0.9,
    }));
    g.appendChild(svgEl("text", {
      x: margin.left + bw + 8, y: y + rowH / 2 + 4,
      fill: "#141413", "font-size": 11.5, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
      style: "paint-order: stroke; stroke: #FFFFFF; stroke-width: 5px; stroke-linejoin: round;",
    }, `${t.hate_pct.toFixed(1)}%`));

    g.addEventListener("mouseenter", (ev) => {
      g.querySelector(".row-hover-bg").setAttribute("fill", "#F4F2ED");
      const note = t.small_label_group
        ? `<div class="tt-note">Small hate sample (n = ${t.hate_count})</div>`
        : "";
      tooltip.show(
        ev,
        `<div class="tt-title">${t.display_code}: ${t.topic_name}</div>
         <div class="tt-mono">${t.hate_pct.toFixed(2)}% hate (${t.hate_count.toLocaleString()} / ${t.tweet_count.toLocaleString()})</div>
         <div class="tt-mono">Theme: ${THEME_SHORT[t.category]}</div>
         ${note}`
      );
    });
    g.addEventListener("mousemove", (ev) => tooltip.move(ev));
    g.addEventListener("mouseleave", () => {
      g.querySelector(".row-hover-bg").setAttribute("fill", "transparent");
      tooltip.hide();
    });
    g.addEventListener("click", () => onSelectTopic(t.topic_id));

    svg.appendChild(g);
  });

  container.appendChild(svg);
}

/* =========================================================================
   3. News vs. Citizen-Only Connected Dumbbell Shift Chart
   ========================================================================= */
export function renderNewsDumbbellChart(container, topics, { sortMode, scrubRatio = 1, tooltip, onSelectTopic }) {
  container.innerHTML = "";
  const rows = topics.filter((t) => t.status === "interpretable");
  if (sortMode === "nonnews") {
    rows.sort((a, b) => b.non_news_hate_pct - a.non_news_hate_pct);
  } else {
    rows.sort((a, b) => b.hate_shift_pp - a.hate_shift_pp);
  }

  const width = 980;
  const margin = { top: 42, right: 94, bottom: 30, left: 308 };
  const rowH = 29;
  const height = margin.top + rows.length * rowH + margin.bottom;
  const innerW = width - margin.left - margin.right;

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}` });
  const xScale = (pct) => margin.left + (pct / 88) * innerW;

  [0, 20, 40, 60, 80].forEach((tick) => {
    const gx = xScale(tick);
    svg.appendChild(svgEl("line", {
      x1: gx, y1: margin.top - 8, x2: gx, y2: height - margin.bottom,
      stroke: "#ECE9E2", "stroke-width": 1,
    }));
    svg.appendChild(svgEl("text", {
      x: gx, y: height - 8, "text-anchor": "middle",
      fill: "#78716C", "font-size": 11, "font-family": "JetBrains Mono, monospace",
    }, `${tick}%`));
  });

  const avgAllX = xScale(46.87);
  const curAvgPct = 46.87 + (56.10 - 46.87) * scrubRatio;
  const avgCitizenX = xScale(curAvgPct);
  svg.appendChild(svgEl("line", {
    x1: avgAllX, y1: margin.top - 10, x2: avgAllX, y2: height - margin.bottom,
    stroke: "#78716C", "stroke-width": 1.2, "stroke-dasharray": "4 3",
  }));
  svg.appendChild(svgEl("text", {
    x: avgAllX - 4, y: margin.top - 16, "text-anchor": "end",
    fill: "#57534E", "font-size": 10.5, "font-family": "JetBrains Mono, monospace",
  }, "All 46.9%"));

  if (scrubRatio > 0.02) {
    svg.appendChild(svgEl("line", {
      x1: avgCitizenX, y1: margin.top - 10, x2: avgCitizenX, y2: height - margin.bottom,
      stroke: "#141413", "stroke-width": 1.3, "stroke-dasharray": "4 3",
    }));
    svg.appendChild(svgEl("text", {
      x: avgCitizenX + 4, y: margin.top - 16, "text-anchor": "start",
      fill: "#141413", "font-size": 10.5, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
    }, `Slice ${curAvgPct.toFixed(1)}%`));
  }

  rows.forEach((t, idx) => {
    const y = margin.top + idx * rowH;
    const cy = y + rowH / 2;
    const curPct = t.hate_pct + (t.non_news_hate_pct - t.hate_pct) * scrubRatio;
    const curShift = curPct - t.hate_pct;
    const x1 = xScale(t.hate_pct);
    const x2 = xScale(curPct);
    const color = THEME_COLORS[t.category];
    const shiftStr = `${curShift >= 0 ? "+" : ""}${curShift.toFixed(1)} pp`;
    const star = t.small_non_news ? " *" : "";

    const g = svgEl("g", { style: "cursor:pointer" });
    g.appendChild(svgEl("rect", {
      x: 4, y, width: width - 8, height: rowH, rx: 4, fill: "transparent", class: "row-hover-bg",
    }));
    g.appendChild(svgEl("circle", { cx: 16, cy, r: 4.2, fill: color }));
    g.appendChild(svgEl("text", {
      x: 28, y: cy + 4, fill: "#57534E", "font-size": 11, "font-weight": 600,
      "font-family": "JetBrains Mono, monospace",
    }, t.display_code));
    g.appendChild(svgEl("text", {
      x: 60, y: cy + 4, fill: "#141413", "font-size": 12.5, "font-weight": 500,
    }, `${t.short_name}${star}`));

    g.appendChild(svgEl("line", {
      x1, y1: cy, x2, y2: cy,
      stroke: color, "stroke-width": 2.4, opacity: 0.78,
    }));
    g.appendChild(svgEl("circle", {
      cx: x1, cy, r: 4.5, fill: "#FFFFFF", stroke: color, "stroke-width": 2,
    }));
    g.appendChild(svgEl("circle", {
      cx: x2, cy, r: 5.2, fill: color,
    }));

    g.appendChild(svgEl("text", {
      x: width - 14, y: cy + 4, "text-anchor": "end",
      fill: curShift >= 5 ? "#A63438" : "#57534E",
      "font-size": 11.5, "font-weight": curShift >= 5 ? 600 : 500,
      "font-family": "JetBrains Mono, monospace",
    }, shiftStr));

    g.addEventListener("mouseenter", (ev) => {
      g.querySelector(".row-hover-bg").setAttribute("fill", "#F4F2ED");
      const warn = t.small_non_news
        ? `<div class="tt-note">Small citizen sample: only ${t.non_news_tweets} non-news tweets</div>`
        : "";
      tooltip.show(
        ev,
        `<div class="tt-title">${t.display_code}: ${t.short_name}</div>
         <div class="tt-mono">All tweets: ${t.hate_pct.toFixed(1)}% (n = ${t.tweet_count.toLocaleString()})</div>
         <div class="tt-mono">Citizen only: ${t.non_news_hate_pct.toFixed(1)}% (n = ${t.non_news_tweets.toLocaleString()})</div>
         <div class="tt-mono">Full shift: ${t.hate_shift_pp >= 0 ? "+" : ""}${t.hate_shift_pp.toFixed(1)} pp (${t.news_tweets} news removed)</div>
         ${warn}`
      );
    });
    g.addEventListener("mousemove", (ev) => tooltip.move(ev));
    g.addEventListener("mouseleave", () => {
      g.querySelector(".row-hover-bg").setAttribute("fill", "transparent");
      tooltip.hide();
    });
    g.addEventListener("click", () => onSelectTopic(t.topic_id));

    svg.appendChild(g);
  });

  container.appendChild(svg);
}

/* =========================================================================
   4. Diverging Within-Topic Language Chart + Cross-Topic Word Tracker
   ========================================================================= */
export function renderLanguageChart(container, langEntry, gramType, tooltip) {
  container.innerHTML = "";
  const bucket = langEntry[gramType];
  const nonHate = (bucket?.non_hate || []).slice(0, 6);
  const hate = (bucket?.hate || []).slice(0, 6);
  const maxRows = Math.max(nonHate.length, hate.length, 1);

  const width = 620;
  const margin = { top: 34, right: 16, bottom: 20, left: 16 };
  const rowH = 34;
  const height = margin.top + maxRows * rowH + margin.bottom;
  const midX = width / 2;
  const halfSpan = (width - margin.left - margin.right) / 2 - 12;

  const allScores = [
    ...nonHate.map((d) => Math.abs(d.score)),
    ...hate.map((d) => Math.abs(d.score)),
  ];
  const maxVal = Math.max(...allScores, 1);

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}` });

  svg.appendChild(svgEl("text", {
    x: midX - 10, y: 18, "text-anchor": "end",
    fill: "#1F7A6E", "font-size": 11, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
  }, "← NON-HATE LEANING"));
  svg.appendChild(svgEl("text", {
    x: midX + 10, y: 18, "text-anchor": "start",
    fill: "#A63438", "font-size": 11, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
  }, "HATE LEANING →"));

  svg.appendChild(svgEl("line", {
    x1: midX, y1: margin.top - 4, x2: midX, y2: height - 8,
    stroke: "#D6D3CE", "stroke-width": 1.2,
  }));

  const formatScore = (val) =>
    gramType === "unigrams" ? `z=${val.toFixed(1)}` : `${val > 0 ? "+" : ""}${val.toFixed(1)} pp`;

  for (let i = 0; i < maxRows; i++) {
    const y = margin.top + i * rowH;

    if (nonHate[i]) {
      const d = nonHate[i];
      const mag = Math.abs(d.score);
      const bw = Math.max(8, (mag / maxVal) * (halfSpan - 54));
      const g = svgEl("g", { style: "cursor:default" });
      g.appendChild(svgEl("rect", {
        x: midX - bw, y: y + 6, width: bw, height: 20, rx: 3, fill: "#2A9D8F", opacity: 0.85,
      }));
      const labelInside = bw > 110;
      g.appendChild(svgEl("text", {
        x: labelInside ? midX - 8 : midX - bw - 6,
        y: y + 20,
        "text-anchor": "end",
        fill: labelInside ? "#FFFFFF" : "#141413",
        "font-size": 12,
        "font-weight": 500,
      }, `${d.term} (${formatScore(d.score)})`));

      g.addEventListener("mouseenter", (ev) => {
        tooltip.show(
          ev,
          `<div class="tt-title">"${d.term}" (Non-hate leaning)</div>
           <div class="tt-mono">Score: ${formatScore(d.score)}</div>
           <div class="tt-mono">Non-hate tweets: ${d.non_hate_df} · Hate tweets: ${d.hate_df}</div>`
        );
      });
      g.addEventListener("mousemove", (ev) => tooltip.move(ev));
      g.addEventListener("mouseleave", () => tooltip.hide());
      svg.appendChild(g);
    }

    if (hate[i]) {
      const d = hate[i];
      const mag = Math.abs(d.score);
      const bw = Math.max(8, (mag / maxVal) * (halfSpan - 54));
      const g = svgEl("g", { style: "cursor:default" });
      g.appendChild(svgEl("rect", {
        x: midX, y: y + 6, width: bw, height: 20, rx: 3, fill: "#C44E52", opacity: 0.88,
      }));
      const labelInside = bw > 110;
      g.appendChild(svgEl("text", {
        x: labelInside ? midX + 8 : midX + bw + 6,
        y: y + 20,
        "text-anchor": "start",
        fill: labelInside ? "#FFFFFF" : "#141413",
        "font-size": 12,
        "font-weight": 500,
      }, `${d.term} (${formatScore(d.score)})`));

      g.addEventListener("mouseenter", (ev) => {
        tooltip.show(
          ev,
          `<div class="tt-title">"${d.term}" (Hate leaning)</div>
           <div class="tt-mono">Score: ${formatScore(d.score)}</div>
           <div class="tt-mono">Hate tweets: ${d.hate_df} · Non-hate tweets: ${d.non_hate_df}</div>`
        );
      });
      g.addEventListener("mousemove", (ev) => tooltip.move(ev));
      g.addEventListener("mouseleave", () => tooltip.hide());
      svg.appendChild(g);
    }
  }

  if (nonHate.length === 0 && hate.length === 0) {
    svg.appendChild(svgEl("text", {
      x: midX, y: height / 2, "text-anchor": "middle", fill: "#78716C", "font-size": 13,
    }, "No phrases met the min_df ≥ 5 threshold in this topic."));
  }

  container.appendChild(svg);
}

export function renderWordTrackerChart(container, word, entries, topicsById, tooltip, onSelectTopic) {
  container.innerHTML = "";
  const sorted = [...entries].sort((a, b) => b[1] - a[1]);

  const width = 980;
  const margin = { top: 34, right: 32, bottom: 26, left: 296 };
  const rowH = 28;
  const height = margin.top + sorted.length * rowH + margin.bottom;
  const innerW = width - margin.left - margin.right;
  const midX = margin.left + innerW / 2;
  const halfSpan = innerW / 2 - 42;
  const maxAbs = Math.max(...sorted.map((e) => Math.abs(e[1])), 2);

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}` });

  svg.appendChild(svgEl("text", {
    x: midX - 10, y: 18, "text-anchor": "end",
    fill: "#1F7A6E", "font-size": 11, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
  }, "← NON-HATE LEANING (z < 0)"));
  svg.appendChild(svgEl("text", {
    x: midX + 10, y: 18, "text-anchor": "start",
    fill: "#A63438", "font-size": 11, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
  }, "HATE LEANING (z > 0) →"));

  svg.appendChild(svgEl("line", {
    x1: midX, y1: margin.top - 4, x2: midX, y2: height - margin.bottom + 4,
    stroke: "#D6D3CE", "stroke-width": 1.2,
  }));

  sorted.forEach(([tid, z, hDf, nhDf], idx) => {
    const topic = topicsById.get(tid);
    if (!topic) return;
    const y = margin.top + idx * rowH;
    const cy = y + rowH / 2;
    const bw = Math.max(4, (Math.abs(z) / maxAbs) * halfSpan);
    const isHate = z >= 0;

    const g = svgEl("g", { style: "cursor:pointer" });
    g.appendChild(svgEl("rect", {
      x: 4, y, width: width - 8, height: rowH, rx: 4, fill: "transparent", class: "row-hover-bg",
    }));
    g.appendChild(svgEl("circle", { cx: 16, cy, r: 4, fill: THEME_COLORS[topic.category] }));
    g.appendChild(svgEl("text", {
      x: 28, y: cy + 4, fill: "#57534E", "font-size": 11, "font-weight": 600,
      "font-family": "JetBrains Mono, monospace",
    }, topic.display_code));
    g.appendChild(svgEl("text", {
      x: 60, y: cy + 4, fill: "#141413", "font-size": 12.5, "font-weight": 500,
    }, topic.short_name));

    g.appendChild(svgEl("rect", {
      x: isHate ? midX : midX - bw,
      y: y + 6,
      width: bw,
      height: 16,
      rx: 3,
      fill: isHate ? "#C44E52" : "#2A9D8F",
      opacity: 0.88,
    }));

    g.appendChild(svgEl("text", {
      x: isHate ? midX + bw + 6 : midX - bw - 6,
      y: cy + 4,
      "text-anchor": isHate ? "start" : "end",
      fill: "#141413",
      "font-size": 11,
      "font-weight": 600,
      "font-family": "JetBrains Mono, monospace",
    }, `${z >= 0 ? "+" : ""}${z.toFixed(1)}`));

    g.addEventListener("mouseenter", (ev) => {
      g.querySelector(".row-hover-bg").setAttribute("fill", "#F4F2ED");
      tooltip.show(
        ev,
        `<div class="tt-title">“${word}” in ${topic.display_code}: ${topic.short_name}</div>
         <div class="tt-mono">Log-odds z = ${z >= 0 ? "+" : ""}${z.toFixed(2)}</div>
         <div class="tt-mono">Hate tweets: ${hDf} · Non-hate tweets: ${nhDf}</div>`
      );
    });
    g.addEventListener("mousemove", (ev) => tooltip.move(ev));
    g.addEventListener("mouseleave", () => {
      g.querySelector(".row-hover-bg").setAttribute("fill", "transparent");
      tooltip.hide();
    });
    g.addEventListener("click", () => onSelectTopic(tid));

    svg.appendChild(g);
  });

  container.appendChild(svg);
}

/* =========================================================================
   5A. Top Predicted Entity Strings (Stacked Non-Hate + Hate)
   ========================================================================= */
export function renderNerTopChart(container, rows, tooltip, { selectedEntity, onSelectEntity } = {}) {
  container.innerHTML = "";
  const width = 520;
  const margin = { top: 26, right: 64, bottom: 24, left: 124 };
  const rowH = 30;
  const height = margin.top + rows.length * rowH + margin.bottom;
  const innerW = width - margin.left - margin.right;
  const maxTot = Math.max(...rows.map((r) => r.total), 1);

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}` });

  svg.appendChild(svgEl("rect", { x: margin.left, y: 6, width: 10, height: 10, rx: 2, fill: "#2A9D8F" }));
  svg.appendChild(svgEl("text", { x: margin.left + 15, y: 15, fill: "#57534E", "font-size": 11 }, "Non-hate"));
  svg.appendChild(svgEl("rect", { x: margin.left + 84, y: 6, width: 10, height: 10, rx: 2, fill: "#C44E52" }));
  svg.appendChild(svgEl("text", { x: margin.left + 99, y: 15, fill: "#57534E", "font-size": 11 }, "Hate"));

  rows.forEach((r, idx) => {
    const y = margin.top + idx * rowH;
    const wNon = (r.non_hate / maxTot) * innerW;
    const wHate = (r.hate / maxTot) * innerW;
    const isSelected = r.entity === selectedEntity;

    const g = svgEl("g", { style: "cursor:pointer" });
    g.appendChild(svgEl("rect", {
      x: 0, y, width, height: rowH, rx: 4,
      fill: isSelected ? "#F4F2ED" : "transparent", class: "row-hover-bg",
    }));
    if (isSelected) {
      g.appendChild(svgEl("rect", {
        x: 0, y: y + 4, width: 3, height: rowH - 8, rx: 1.5, fill: "#141413",
      }));
    }

    g.appendChild(svgEl("text", {
      x: margin.left - 8, y: y + 19, "text-anchor": "end",
      fill: "#141413", "font-size": 12, "font-weight": isSelected ? 600 : 500,
    }, r.entity));

    g.appendChild(svgEl("rect", {
      x: margin.left, y: y + 6, width: wNon, height: 17, fill: "#2A9D8F", opacity: 0.88,
    }));
    g.appendChild(svgEl("rect", {
      x: margin.left + wNon, y: y + 6, width: wHate, height: 17, fill: "#C44E52", opacity: 0.88,
    }));

    const endX = margin.left + wNon + wHate + 6;
    g.appendChild(svgEl("text", {
      x: endX, y: y + 19, fill: "#57534E", "font-size": 11, "font-family": "JetBrains Mono, monospace",
    }, r.total.toLocaleString()));

    if (r.is_error_note) {
      const badgeX = endX + String(r.total.toLocaleString()).length * 7 + 8;
      if (badgeX + 40 < width) {
        g.appendChild(svgEl("rect", {
          x: badgeX, y: y + 7, width: 34, height: 15, rx: 3, fill: "#FEF3C7", stroke: "#F59E0B",
        }));
        g.appendChild(svgEl("text", {
          x: badgeX + 17, y: y + 17.5, "text-anchor": "middle",
          fill: "#92400E", "font-size": 9, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
        }, "ERR"));
      }
    }

    g.addEventListener("mouseenter", (ev) => {
      if (!isSelected) g.querySelector(".row-hover-bg").setAttribute("fill", "#F4F2ED");
      const errHtml = r.is_error_note ? `<div class="tt-note">${r.note}</div>` : "";
      tooltip.show(
        ev,
        `<div class="tt-title">${r.entity}</div>
         <div class="tt-mono">Total: ${r.total.toLocaleString()} mentions</div>
         <div class="tt-mono">Non-hate: ${r.non_hate.toLocaleString()} · Hate: ${r.hate.toLocaleString()}</div>
         ${errHtml}`
      );
    });
    g.addEventListener("mousemove", (ev) => tooltip.move(ev));
    g.addEventListener("mouseleave", () => {
      if (!isSelected) g.querySelector(".row-hover-bg").setAttribute("fill", "transparent");
      tooltip.hide();
    });
    g.addEventListener("click", () => {
      if (onSelectEntity) onSelectEntity(r.entity);
    });

    svg.appendChild(g);
  });

  container.appendChild(svg);
}

/* =========================================================================
   5B. Entity Density & News Effect Chart
   ========================================================================= */
export function renderNerDensityChart(container, ner, viewMode, tooltip, topicsById = null) {
  container.innerHTML = "";
  const isTopicView = viewMode === "topics";
  const width = isTopicView ? 540 : 520;
  const height = isTopicView ? 520 : 340;
  const margin = isTopicView
    ? { top: 32, right: 24, bottom: 30, left: 224 }
    : { top: 36, right: 24, bottom: 48, left: 48 };
  const innerW = width - margin.left - margin.right;
  const innerH = height - margin.top - margin.bottom;

  const svg = svgEl("svg", { viewBox: `0 0 ${width} ${height}` });

  svg.appendChild(svgEl("rect", { x: margin.left, y: 8, width: 10, height: 10, rx: 2, fill: "#2A9D8F" }));
  svg.appendChild(svgEl("text", { x: margin.left + 15, y: 17, fill: "#57534E", "font-size": 11 }, "Non-hate (0)"));
  svg.appendChild(svgEl("rect", { x: margin.left + 104, y: 8, width: 10, height: 10, rx: 2, fill: "#C44E52" }));
  svg.appendChild(svgEl("text", { x: margin.left + 119, y: 17, fill: "#57534E", "font-size": 11 }, "Hate (1)"));

  if (isTopicView) {
    const rows = Object.values(ner.person_by_topic)
      .map((entry) => ({ ...entry, topic: topicsById?.get(entry.topic_id) }))
      .filter((r) => r.topic)
      .sort((a, b) => (b.non_hate_per_100 || 0) - (a.non_hate_per_100 || 0));

    const maxRate = 240;
    const xScale = (val) => margin.left + (val / maxRate) * innerW;
    const rowH = innerH / rows.length;

    [0, 60, 120, 180, 240].forEach((tick) => {
      const gx = xScale(tick);
      svg.appendChild(svgEl("line", {
        x1: gx, y1: margin.top - 4, x2: gx, y2: height - margin.bottom,
        stroke: "#ECE9E2", "stroke-width": 1,
      }));
      svg.appendChild(svgEl("text", {
        x: gx, y: height - 10, "text-anchor": "middle",
        fill: "#78716C", "font-size": 10, "font-family": "JetBrains Mono, monospace",
      }, `${tick}`));
    });

    rows.forEach((r, i) => {
      const cy = margin.top + i * rowH + rowH / 2;
      const nh = r.non_hate_per_100 || 0;
      const h = r.hate_per_100 || 0;
      const short = r.topic.short_name.length > 23
        ? `${r.topic.short_name.slice(0, 22)}…`
        : r.topic.short_name;

      const g = svgEl("g", { style: "cursor:default" });
      g.appendChild(svgEl("rect", {
        x: 0, y: margin.top + i * rowH, width, height: rowH, rx: 3, fill: "transparent", class: "row-hover-bg",
      }));
      g.appendChild(svgEl("text", {
        x: 8, y: cy + 3.5, fill: "#57534E", "font-size": 10, "font-weight": 600,
        "font-family": "JetBrains Mono, monospace",
      }, r.topic.display_code));
      g.appendChild(svgEl("text", {
        x: 38, y: cy + 3.5, fill: "#141413", "font-size": 11, "font-weight": 500,
      }, short));

      g.appendChild(svgEl("line", {
        x1: xScale(h), y1: cy, x2: xScale(nh), y2: cy,
        stroke: "#D6D3CE", "stroke-width": 1.8,
      }));
      g.appendChild(svgEl("circle", { cx: xScale(h), cy, r: 4, fill: "#C44E52" }));
      g.appendChild(svgEl("circle", { cx: xScale(nh), cy, r: 4, fill: "#2A9D8F" }));

      g.addEventListener("mouseenter", (ev) => {
        g.querySelector(".row-hover-bg").setAttribute("fill", "#F4F2ED");
        tooltip.show(
          ev,
          `<div class="tt-title">${r.topic.display_code}: ${r.topic.short_name}</div>
           <div class="tt-mono">Non-hate: ${nh.toFixed(1)} PERSON / 100 tweets</div>
           <div class="tt-mono">Hate: ${h.toFixed(1)} PERSON / 100 tweets</div>`
        );
      });
      g.addEventListener("mousemove", (ev) => tooltip.move(ev));
      g.addEventListener("mouseleave", () => {
        g.querySelector(".row-hover-bg").setAttribute("fill", "transparent");
        tooltip.hide();
      });

      svg.appendChild(g);
    });

    container.appendChild(svg);
    return;
  }

  if (viewMode === "dist") {
    const nh = ner.mentions_per_tweet_dist.find((d) => d.label === 0).bins;
    const h = ner.mentions_per_tweet_dist.find((d) => d.label === 1).bins;
    const maxPct = 52;
    const yScale = (pct) => margin.top + innerH - (pct / maxPct) * innerH;

    [0, 15, 30, 45].forEach((tick) => {
      const gy = yScale(tick);
      svg.appendChild(svgEl("line", {
        x1: margin.left, y1: gy, x2: width - margin.right, y2: gy,
        stroke: "#ECE9E2", "stroke-width": 1,
      }));
      svg.appendChild(svgEl("text", {
        x: margin.left - 8, y: gy + 4, "text-anchor": "end",
        fill: "#78716C", "font-size": 10.5, "font-family": "JetBrains Mono, monospace",
      }, `${tick}%`));
    });

    const groupW = innerW / nh.length;
    const barW = Math.min(28, groupW * 0.34);

    nh.forEach((b, i) => {
      const hb = h[i];
      const cx = margin.left + i * groupW + groupW / 2;

      [
        { item: b, color: "#2A9D8F", dx: -barW - 2, lbl: "Non-hate" },
        { item: hb, color: "#C44E52", dx: 2, lbl: "Hate" },
      ].forEach(({ item, color, dx, lbl }) => {
        const topY = yScale(item.pct);
        const rect = svgEl("rect", {
          x: cx + dx, y: topY, width: barW, height: margin.top + innerH - topY,
          rx: 3, fill: color, opacity: 0.88, style: "cursor:default",
        });
        rect.addEventListener("mouseenter", (ev) => {
          tooltip.show(
            ev,
            `<div class="tt-title">${item.bucket} predicted entities (${lbl})</div>
             <div class="tt-mono">${item.pct.toFixed(1)}% of ${lbl.toLowerCase()} tweets</div>
             <div class="tt-mono">${item.count.toLocaleString()} tweets</div>`
          );
        });
        rect.addEventListener("mousemove", (ev) => tooltip.move(ev));
        rect.addEventListener("mouseleave", () => tooltip.hide());
        svg.appendChild(rect);

        svg.appendChild(svgEl("text", {
          x: cx + dx + barW / 2, y: topY - 5, "text-anchor": "middle",
          fill: "#141413", "font-size": 10, "font-family": "JetBrains Mono, monospace",
        }, `${item.pct.toFixed(1)}%`));
      });

      svg.appendChild(svgEl("text", {
        x: cx, y: height - 20, "text-anchor": "middle",
        fill: "#141413", "font-size": 12, "font-weight": 500, "font-family": "JetBrains Mono, monospace",
      }, `${b.bucket}`));
    });

    svg.appendChild(svgEl("text", {
      x: margin.left + innerW / 2, y: height - 4, "text-anchor": "middle",
      fill: "#78716C", "font-size": 11,
    }, "Predicted Entities per Tweet"));
  } else {
    const subsets = ["All tweets", "News-like only", "Non-news only"];
    const labels = ["All Tweets", "News-Like Only", "Citizen Only"];
    const maxRate = 160;
    const yScale = (val) => margin.top + innerH - (val / maxRate) * innerH;

    [0, 50, 100, 150].forEach((tick) => {
      const gy = yScale(tick);
      svg.appendChild(svgEl("line", {
        x1: margin.left, y1: gy, x2: width - margin.right, y2: gy,
        stroke: "#ECE9E2", "stroke-width": 1,
      }));
      svg.appendChild(svgEl("text", {
        x: margin.left - 8, y: gy + 4, "text-anchor": "end",
        fill: "#78716C", "font-size": 10.5, "font-family": "JetBrains Mono, monospace",
      }, `${tick}`));
    });

    const groupW = innerW / subsets.length;
    const barW = 36;

    subsets.forEach((subName, i) => {
      const nhRow = ner.non_news_summary.find((r) => r.subset === subName && r.label_group === "Non-hate (0)");
      const hRow = ner.non_news_summary.find((r) => r.subset === subName && r.label_group === "Hate (1)");
      const cx = margin.left + i * groupW + groupW / 2;

      [
        { row: nhRow, color: "#2A9D8F", dx: -barW - 3 },
        { row: hRow, color: "#C44E52", dx: 3 },
      ].forEach(({ row, color, dx }) => {
        const topY = yScale(row.total_per_100);
        const rect = svgEl("rect", {
          x: cx + dx, y: topY, width: barW, height: margin.top + innerH - topY,
          rx: 3, fill: color, opacity: 0.88, style: "cursor:default",
        });
        rect.addEventListener("mouseenter", (ev) => {
          tooltip.show(
            ev,
            `<div class="tt-title">${labels[i]} · ${row.label_group}</div>
             <div class="tt-mono">${row.total_per_100.toFixed(1)} entities per 100 tweets</div>
             <div class="tt-mono">Person: ${row.person_per_100} · Zero-entity: ${row.zero_entity_pct}%</div>
             <div class="tt-mono">${row.tweets.toLocaleString()} tweets</div>`
          );
        });
        rect.addEventListener("mousemove", (ev) => tooltip.move(ev));
        rect.addEventListener("mouseleave", () => tooltip.hide());
        svg.appendChild(rect);

        svg.appendChild(svgEl("text", {
          x: cx + dx + barW / 2, y: topY - 5, "text-anchor": "middle",
          fill: "#141413", "font-size": 10.5, "font-weight": 600, "font-family": "JetBrains Mono, monospace",
        }, row.total_per_100.toFixed(1)));
      });

      svg.appendChild(svgEl("text", {
        x: cx, y: height - 20, "text-anchor": "middle",
        fill: "#141413", "font-size": 11.5, "font-weight": 500,
      }, labels[i]));
    });

    svg.appendChild(svgEl("text", {
      x: margin.left + innerW / 2, y: height - 4, "text-anchor": "middle",
      fill: "#78716C", "font-size": 11,
    }, "Entities per 100 Tweets"));
  }

  container.appendChild(svg);
}

/* =========================================================================
   6. Mini UMAP Radar for Cluster Detective Game
   ========================================================================= */
export function renderDetectiveRadar(canvas, umapData, topicsById, targetIdx, revealed) {
  if (!canvas || targetIdx < 0) return;
  const ctx = canvas.getContext("2d");
  const w = 210;
  const h = 150;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * dpr;
  canvas.height = h * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);

  const pad = 12;
  const spanX = w - pad * 2;
  const spanY = h - pad * 2;
  const { x, y, t } = umapData;
  const targetTopicId = t[targetIdx];

  for (let i = 0; i < x.length; i += 4) {
    const tid = t[i];
    if (tid < 0) continue;
    const px = pad + x[i] * spanX;
    const py = pad + (1 - y[i]) * spanY;
    const isTargetCluster = revealed && tid === targetTopicId;
    const topic = topicsById.get(tid);
    ctx.globalAlpha = isTargetCluster ? 0.88 : 0.25;
    ctx.fillStyle = isTargetCluster && topic ? THEME_COLORS[topic.category] : "#BDB7AE";
    ctx.beginPath();
    ctx.arc(px, py, isTargetCluster ? 1.8 : 1.1, 0, Math.PI * 2);
    ctx.fill();
  }

  const tx = pad + x[targetIdx] * spanX;
  const ty = pad + (1 - y[targetIdx]) * spanY;
  const targetTopic = topicsById.get(targetTopicId);
  const beaconColor = revealed && targetTopic ? THEME_COLORS[targetTopic.category] : "#141413";

  ctx.globalAlpha = 0.2;
  ctx.fillStyle = beaconColor;
  ctx.beginPath();
  ctx.arc(tx, ty, 13, 0, Math.PI * 2);
  ctx.fill();

  ctx.globalAlpha = 1;
  ctx.fillStyle = beaconColor;
  ctx.beginPath();
  ctx.arc(tx, ty, 7.5, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "#FFFFFF";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = "#FFFFFF";
  ctx.font = "700 9px 'JetBrains Mono', monospace";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(revealed && targetTopic ? targetTopic.code : "?", tx, ty + 0.5);
}
