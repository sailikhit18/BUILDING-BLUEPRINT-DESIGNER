/* Blueprint Designer – homepage motion (v8).
 * Everything is driven by the normal page scroll (no scroll-jacking): each frame reads the scroll position,
 * eases towards it, and updates the story layers, the 3D build and the small touches. Reduced-motion users get
 * the same content without the movement. */
(() => {
  "use strict";
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => Array.from(r.querySelectorAll(s));
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const finePointer = matchMedia("(pointer: fine)").matches;

  document.addEventListener("DOMContentLoaded", () => {
    const header = $("[data-header]");
    const story = $("[data-story]");
    const build = $("[data-build]");

    /* ---------- story: five chapters, one sticky screen ---------- */
    const layers = $$("[data-layer]", story);
    const chapters = $$("[data-chapters] li", story).map((li) => ({
      kicker: li.dataset.kicker, title: li.dataset.title, text: li.textContent.trim(), tel: JSON.parse(li.dataset.tel || "[]"), plan: li.dataset.plan,
    }));
    const kicker = $("[data-chapter-kicker]"), title = $("[data-chapter-title]"), text = $("[data-chapter-text]");
    const tels = $$("[data-tel]"), rails = $$("[data-chapter]"), fill = $("[data-rail-fill]"), cue = $(".hx-scrollcue");
    const planRooms = $$("[data-plan-room]"), planLabel = $("[data-plan-label]");
    let chapter = 0, smooth = 0;

    function setTitle(el, raw) {
      const [a, b] = raw.split("|");
      const em = document.createElement("em"); em.textContent = b || "";
      el.replaceChildren(document.createTextNode(a), em);
    }
    function showChapter(i) {
      if (i === chapter) return;
      chapter = i;
      const c = chapters[i];
      const swap = (el, fn) => {
        if (reduced) { fn(); return; }
        el.classList.remove("hx-swap"); el.classList.add("hx-swap-out");
        setTimeout(() => { fn(); el.classList.remove("hx-swap-out"); void el.offsetWidth; el.classList.add("hx-swap"); }, 260);
      };
      swap(kicker.parentElement, () => { kicker.textContent = c.kicker; });
      swap(title, () => setTitle(title, c.title));
      swap(text, () => { text.textContent = c.text; });
      tels.forEach((el, k) => { el.textContent = c.tel[k] ?? el.textContent; });
      rails.forEach((b, k) => { if (k === i) b.setAttribute("aria-current", "step"); else b.removeAttribute("aria-current"); });
      const lit = Math.round((i / 3) * planRooms.length);
      planRooms.forEach((r, k) => r.classList.toggle("lit", k < lit));
      if (planLabel) planLabel.textContent = c.plan;
    }
    const storyProgress = () => {
      const r = story.getBoundingClientRect();
      return clamp(-r.top / Math.max(1, r.height - innerHeight), 0, 1);
    };
    rails.forEach((b) => b.addEventListener("click", () => {
      const i = Number(b.dataset.chapter);
      const top = story.offsetTop + ((i + 0.5) / chapters.length) * (story.offsetHeight - innerHeight);
      scrollTo({ top, behavior: reduced ? "auto" : "smooth" });
    }));
    function paintStory(p) {
      const pos = p * chapters.length - 0.5; // -0.5 … 4.5
      layers.forEach((layer, i) => {
        const d = Math.abs(pos - i);
        const o = i === 0 && pos < 0 ? 1 : i === layers.length - 1 && pos > i ? 1 : clamp(1 - (d - 0.32) / 0.36, 0, 1);
        layer.style.opacity = o.toFixed(3);
        if (!reduced) {
          const local = clamp(pos - i + 0.5, 0, 1);
          layer.style.setProperty("--s", (1.12 - 0.08 * local).toFixed(4));
          layer.style.setProperty("--y", `${(-2.2 * local).toFixed(2)}%`);
        }
      });
      showChapter(clamp(Math.round(pos), 0, chapters.length - 1));
      fill?.style.setProperty("--p", p.toFixed(4));
      if (cue) cue.style.opacity = p > 0.02 ? 0 : 1;
    }

    /* ---------- 3D: a real plan builds itself as you scroll ---------- */
    let viewer = null, buildReady = false, baseView = null, smoothB = 0;
    const steps = $$("[data-build-steps] li"), stepAt = [0, 0.12, 0.24, 0.45, 0.56, 0.8];
    const progressEl = $("[data-build-progress]");
    function initBuild() {
      if (buildReady) return;
      buildReady = true;
      const canvas = $("[data-build-canvas]");
      try {
        const T = window.BPTemplates;
        const t = T.TEMPLATES.find((x) => x.id === "T085") || T.TEMPLATES[0];
        const { project } = T.instantiate(t, T.footprintFt(t), {});
        $("[data-build-name]").textContent = t.title;
        viewer = window.BP3D?.create(canvas, null, { interactive: false, ground: "dusk" });
        if (!viewer) throw new Error("no WebGL");
        viewer.setOptions({ cutaway: false, furniture: true, labels: false, roof: true });
        viewer.setProject(project);
        baseView = viewer.view;
        viewer.setBuild(0.03);
        addEventListener("resize", () => viewer.resize(), { passive: true });
      } catch (err) {
        viewer = null;
        canvas.hidden = true;
        $("[data-build-fallback]").hidden = false;
      }
    }
    const buildProgress = () => {
      const r = build.getBoundingClientRect();
      return clamp(-r.top / Math.max(1, r.height - innerHeight), 0, 1);
    };
    function paintBuild(p) {
      const b = clamp(0.02 + p * 0.96, 0, 1);
      if (viewer && baseView) {
        viewer.setBuild(b);
        viewer.setView({ yaw: 24 + p * 100, pitch: 52 - p * 22, dist: baseView.dist * (1.62 - p * 0.3), target: baseView.target });
      }
      let on = 0;
      stepAt.forEach((s, i) => { if (b >= s) on = i; });
      steps.forEach((li, i) => { li.classList.toggle("on", i === on); li.classList.toggle("done", i < on); });
      if (progressEl) progressEl.textContent = `${Math.round(p * 100)}% built`;
    }
    if ("IntersectionObserver" in window) new IntersectionObserver((e) => { if (e[0].isIntersecting) initBuild(); }, { rootMargin: "800px 0px" }).observe(build);
    else initBuild();

    /* ---------- one loop for everything scroll-linked ---------- */
    let ticking = false, lastY = -1;
    function frame() {
      ticking = false;
      const y = scrollY;
      header?.classList.toggle("is-solid", y > 40);
      const target = storyProgress();
      smooth = reduced ? target : smooth + (target - smooth) * 0.14;
      paintStory(smooth);
      if (build.getBoundingClientRect().bottom > 0 && build.getBoundingClientRect().top < innerHeight) {
        const tb = buildProgress();
        smoothB = reduced ? tb : smoothB + (tb - smoothB) * 0.12;
        paintBuild(smoothB);
        if (Math.abs(tb - smoothB) > 0.0005) request();
      }
      parallax();
      if (Math.abs(target - smooth) > 0.0005 || y !== lastY) request();
      lastY = y;
    }
    function request() { if (!ticking) { ticking = true; requestAnimationFrame(frame); } }
    addEventListener("scroll", request, { passive: true });
    addEventListener("resize", request, { passive: true });
    request();

    /* ---------- parallax on a couple of images ---------- */
    const para = [[$(".hx-keys-art img"), 40], [$(".hx-numbers-bg"), 80]].filter(([el]) => el);
    function parallax() {
      if (reduced) return;
      para.forEach(([el, amt]) => {
        const r = el.parentElement.getBoundingClientRect();
        if (r.bottom < 0 || r.top > innerHeight) return;
        const k = (r.top + r.height / 2 - innerHeight / 2) / innerHeight;
        el.style.setProperty("--py", `${(-k * amt).toFixed(1)}px`);
      });
    }

    /* ---------- coverflow carousel ---------- */
    const flow = $("[data-coverflow]");
    if (flow) {
      const cards = $$(".cf-card", flow), count = $("[data-cf-count]");
      let idx = 0, timer = 0, hover = false;
      const n = cards.length;
      function layout() {
        cards.forEach((c, i) => {
          let o = i - idx;
          if (o > n / 2) o -= n; if (o < -n / 2) o += n; // wrap around
          const a = Math.abs(o);
          c.style.setProperty("--o", o); c.style.setProperty("--a", Math.min(a, 3)); c.style.setProperty("--ai", a);
          c.style.visibility = a > 2.5 ? "hidden" : "visible";
          c.classList.toggle("is-center", o === 0);
          c.setAttribute("aria-hidden", String(o !== 0));
        });
        if (count) count.value = `${String(idx + 1).padStart(2, "0")} / ${String(n).padStart(2, "0")}`;
      }
      const go = (d) => { idx = (idx + d + n) % n; layout(); };
      $$("[data-cf]").forEach((b) => b.addEventListener("click", () => { go(Number(b.dataset.cf)); restart(); }));
      flow.addEventListener("keydown", (e) => { if (e.key === "ArrowRight") { go(1); restart(); } if (e.key === "ArrowLeft") { go(-1); restart(); } });
      cards.forEach((c, i) => c.addEventListener("click", () => { if (i !== idx) { idx = i; layout(); restart(); } }));
      let sx = null;
      flow.addEventListener("pointerdown", (e) => { sx = e.clientX; });
      addEventListener("pointerup", (e) => { if (sx === null) return; const dx = e.clientX - sx; sx = null; if (Math.abs(dx) > 40) { go(dx < 0 ? 1 : -1); restart(); } });
      flow.addEventListener("pointerenter", () => { hover = true; });
      flow.addEventListener("pointerleave", () => { hover = false; });
      function restart() { clearInterval(timer); if (!reduced) timer = setInterval(() => { if (!hover && !document.hidden && inView(flow)) go(1); }, 4200); }
      layout(); restart();
    }
    function inView(el) { const r = el.getBoundingClientRect(); return r.bottom > 0 && r.top < innerHeight; }

    /* ---------- tilt on hover ---------- */
    if (finePointer && !reduced) $$("[data-tilt]").forEach((el) => {
      el.addEventListener("pointermove", (e) => {
        const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
        el.style.setProperty("--ry", `${(x * 8).toFixed(2)}deg`); el.style.setProperty("--rx", `${(-y * 6).toFixed(2)}deg`);
      });
      el.addEventListener("pointerleave", () => { el.style.setProperty("--ry", "0deg"); el.style.setProperty("--rx", "0deg"); });
    });

    /* ---------- reveal on scroll + counters ---------- */
    $$(".reveal-group").forEach((g) => Array.from(g.children).forEach((c, i) => c.style.setProperty("--i", i)));
    const counters = $$("[data-count]");
    const countUp = (el) => {
      const to = Number(el.dataset.count), from = to > 1000 ? to - 40 : 0, t0 = performance.now(), ms = 1400;
      const step = (t) => { const k = clamp((t - t0) / ms, 0, 1), e = 1 - Math.pow(1 - k, 3); el.textContent = Math.round(from + (to - from) * e).toLocaleString("en-IN").replace(/,/g, to > 1000 && to < 3000 ? "" : ","); if (k < 1) requestAnimationFrame(step); };
      requestAnimationFrame(step);
    };
    if ("IntersectionObserver" in window && !reduced) {
      const io = new IntersectionObserver((entries) => entries.forEach((e) => {
        if (!e.isIntersecting) return;
        e.target.classList.add("in");
        $$("[data-count]", e.target).forEach(countUp);
        io.unobserve(e.target);
      }), { threshold: 0.18 });
      $$(".reveal-group").forEach((g) => io.observe(g));
    } else $$(".reveal-group").forEach((g) => g.classList.add("in"));
    void counters;
  });
})();
