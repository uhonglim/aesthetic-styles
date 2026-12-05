(function () {
  const S = window.STYLES;
  const $ = (q, el = document) => el.querySelector(q);

  // ---------- 可复现的随机数 ----------
  function rng(seed) {
    let s = seed >>> 0;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }
  const P = (st, i) => st.palette[i % st.palette.length].hex;
  const svgURL = (w, h, body) =>
    `url("data:image/svg+xml;utf8,${encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}' viewBox='0 0 ${w} ${h}'>${body}</svg>`
    )}")`;

  // ---------- 纹样 ----------
  const patterns = {
    // 青海波
    seigaiha(st) {
      const bg = "#FBFAF5", ln = "#165E83";
      const wave = (cx, cy) =>
        [20, 15.5, 11, 6.5, 2].map(r =>
          `<circle cx='${cx}' cy='${cy}' r='${r}' fill='${bg}' stroke='${ln}' stroke-width='1.4'/>`).join("");
      return { image: svgURL(40, 20, `<rect width='40' height='20' fill='${bg}'/>` + wave(0, 0) + wave(40, 0) + wave(20, 10) + wave(0, 20) + wave(40, 20)), size: "56px 28px" };
    },
    // 조각보 拼布
    jogakbo(st) {
      const r = rng(7), cols = ["#BFD8CC", "#E8A6A1", "#E2B43E", "#5B9A8B", "#F3EEE3", "#C8432F", "#2C4F7C", "#F3EEE3", "#BFD8CC"];
      let out = "";
      (function split(x, y, w, h, d) {
        if (d > 3 || (w < 40 && h < 40) || (d > 1 && r() < 0.25)) {
          out += `<rect x='${x}' y='${y}' width='${w}' height='${h}' fill='${cols[Math.floor(r() * cols.length)]}' stroke='#F3EEE3' stroke-width='2.5'/>`;
          return;
        }
        const t = 0.3 + r() * 0.4;
        if (w > h) { const a = Math.round(w * t); split(x, y, a, h, d + 1); split(x + a, y, w - a, h, d + 1); }
        else { const a = Math.round(h * t); split(x, y, w, a, d + 1); split(x, y + a, w, h - a, d + 1); }
      })(0, 0, 200, 200, 0);
      return { image: svgURL(200, 200, out), size: "200px 200px" };
    },
    // 红砖
    brick(st) {
      const r = rng(11), W = 240, H = 120, bw = 38, bh = 13, g = 2;
      let out = `<rect width='${W}' height='${H}' fill='#E8E1D6'/>`;
      for (let row = 0; row * (bh + g) < H; row++) {
        const off = row % 2 ? -(bw + g) / 2 : 0;
        for (let x = off; x < W; x += bw + g) {
          const v = r();
          const c = v < 0.18 ? "#7A3B2E" : v < 0.6 ? "#A94432" : v < 0.85 ? "#B4513C" : "#9B3D2C";
          out += `<rect x='${x}' y='${row * (bh + g)}' width='${bw}' height='${bh}' fill='${c}'/>`;
          if (v < 0.18) out += `<rect x='${x + bw * 0.3}' y='${row * (bh + g) + 3}' width='${bw * 0.4}' height='${bh - 6}' fill='#4A241C' opacity='.5'/>`;
        }
      }
      return { image: svgURL(W, H, out), size: `${W}px ${H}px` };
    },
    // 冰裂纹
    icecrack(st) {
      const r = rng(23), N = 160;
      // 以抖动网格的点为节点，连接成不规则多边形
      const pts = [], n = 5, c = N / n;
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
        const edge = i === 0 || j === 0 || i === n || j === n;
        pts.push([i * c + (edge ? 0 : (r() - 0.5) * c * 0.8), j * c + (edge ? 0 : (r() - 0.5) * c * 0.8)]);
      }
      const id = (i, j) => pts[i * (n + 1) + j];
      let d = "";
      for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) {
        const p = id(i, j);
        if (i < n) { const q = id(i + 1, j); d += `M${p[0]} ${p[1]}L${q[0]} ${q[1]}`; }
        if (j < n) { const q = id(i, j + 1); d += `M${p[0]} ${p[1]}L${q[0]} ${q[1]}`; }
        if (i < n && j < n && r() < 0.5) { const q = r() < 0.5 ? id(i + 1, j + 1) : null; if (q) d += `M${p[0]} ${p[1]}L${q[0]} ${q[1]}`; else { const a = id(i + 1, j), b = id(i, j + 1); d += `M${a[0]} ${a[1]}L${b[0]} ${b[1]}`; } }
      }
      return { image: svgURL(N, N, `<rect width='${N}' height='${N}' fill='#F1EEE6'/><path d='${d}' stroke='#4B4F55' stroke-width='3' stroke-linecap='square' fill='none'/>`), size: `${N}px ${N}px` };
    },
    // 满洲窗
    manchu(st) {
      const glass = ["#1D4E9E", "#B3263A", "#2B8A57", "#E2A229", "#EFE9DD"];
      const map = [
        [0, 3, 3, 0],
        [3, 1, 1, 3],
        [3, 1, 1, 3],
        [0, 3, 3, 0]
      ];
      let out = `<rect width='120' height='120' fill='#5A2E22'/>`;
      const cell = 27, gap = 3;
      map.forEach((row, y) => row.forEach((k, x) => {
        out += `<rect x='${gap + x * (cell + gap)}' y='${gap + y * (cell + gap)}' width='${cell}' height='${cell}' fill='${glass[k]}' opacity='.92'/>`;
      }));
      out += `<path d='M60 30 L90 60 L60 90 L30 60Z' fill='none' stroke='#5A2E22' stroke-width='4'/>`;
      out += `<path d='M60 44 L76 60 L60 76 L44 60Z' fill='#2B8A57' stroke='#5A2E22' stroke-width='3'/>`;
      out += `<circle cx='60' cy='60' r='5' fill='#E2A229'/>`;
      return { image: svgURL(120, 120, out), size: "120px 120px" };
    },
    // 马头墙
    horsewall(st) {
      const W = 340, H = 160;
      let out = `<rect width='${W}' height='${H}' fill='#E4E2DC'/>`;
      // 阶梯山墙：先升 n 级再降 n 级，每级顶上压一条黛瓦
      const wall = (x, base, sw, sh, n, body, win) => {
        const segs = 2 * n + 1, lvl = i => Math.min(i, 2 * n - i);
        const pts = [[x, H]];
        for (let i = 0; i < segs; i++) {
          const y = base - lvl(i) * sh;
          pts.push([x + i * sw, y], [x + (i + 1) * sw, y]);
        }
        pts.push([x + segs * sw, H]);
        let s = `<polygon points='${pts.map(p => p.join(",")).join(" ")}' fill='${body}' stroke='#B9B6AE' stroke-width='.8'/>`;
        for (let i = 0; i < segs; i++) {
          const y = base - lvl(i) * sh, x0 = x + i * sw - 4;
          s += `<rect x='${x0}' y='${y - 7}' width='${sw + 8}' height='7' fill='#2E3135'/>`;
          s += `<path d='M${x0} ${y - 7}l-3 -4M${x0 + sw + 8} ${y - 7}l3 -4' stroke='#2E3135' stroke-width='2.4'/>`;
          s += `<rect x='${x0 + 4}' y='${y}' width='${sw}' height='3' fill='#2E3135' opacity='.15'/>`;
        }
        if (win) s += `<rect x='${x + segs * sw / 2 - 7}' y='${base + 18}' width='14' height='18' fill='#2E3135'/>`;
        return s;
      };
      out += wall(0, 62, 30, 16, 2, "#D2D0C9", false);
      out += wall(160, 54, 34, 16, 2, "#D2D0C9", false);
      out += wall(60, 92, 28, 14, 2, "#F6F4EF", true);
      out += wall(220, 104, 30, 14, 1, "#F6F4EF", true);
      out += `<rect x='0' y='${H - 6}' width='${W}' height='6' fill='#6E7B57' opacity='.55'/>`;
      return { image: svgURL(W, H, out), size: "auto 100%", repeat: "repeat-x", position: "bottom left" };
    },
    // 回纹
    huiwen(st) {
      const out = `<rect width='40' height='40' fill='#B9272A'/><path d='M4 36V4H36V32H12V12H28V24H20' fill='none' stroke='#E5A823' stroke-width='3.2' stroke-linecap='square'/>`;
      return { image: svgURL(40, 40, out), size: "44px 44px" };
    },
    // 开片
    crackle(st) {
      const r = rng(5), N = 220;
      let d = "";
      for (let k = 0; k < 26; k++) {
        let x = r() * N, y = r() * N, a = r() * Math.PI * 2;
        d += `M${x.toFixed(1)} ${y.toFixed(1)}`;
        const segs = 2 + Math.floor(r() * 4);
        for (let s = 0; s < segs; s++) { a += (r() - 0.5) * 1.4; x += Math.cos(a) * (14 + r() * 22); y += Math.sin(a) * (14 + r() * 22); d += `L${x.toFixed(1)} ${y.toFixed(1)}`; }
      }
      return { image: svgURL(N, N, `<rect width='${N}' height='${N}' fill='#A8C3BF'/><path d='${d}' stroke='#5E7772' stroke-width='.8' fill='none' opacity='.55'/>`), size: `${N}px ${N}px` };
    },
    // 邦典
    pangden(st) {
      const seq = [["#7B2D26", 10], ["#E8B849", 6], ["#3B9C9C", 8], ["#F5F1E8", 3], ["#1F3A6B", 10], ["#C99A2E", 4], ["#B3263A", 8], ["#2B8A57", 6], ["#F5F1E8", 3], ["#E8B849", 8], ["#1E1B19", 4], ["#3B9C9C", 6]];
      let x = 0, out = "";
      seq.forEach(([c, w]) => { out += `<rect x='${x}' y='0' width='${w}' height='10' fill='${c}'/>`; x += w; });
      return { image: svgURL(x, 10, out), size: `${x * 1.6}px 16px` };
    }
  };

  function applyPattern(el, st) {
    const p = patterns[st.pattern](st);
    el.style.backgroundImage = p.image;
    el.style.backgroundSize = p.size;
    el.style.backgroundRepeat = p.repeat || "repeat";
    el.style.backgroundPosition = p.position || "center";
    el.style.backgroundColor = st.bg;
  }

  // ---------- 色值工具 ----------
  const rgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
  const lum = h => { const [r, g, b] = rgb(h).map(v => { v /= 255; return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4); }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const textOn = h => (lum(h) > 0.4 ? "#1d1b18" : "#fbf9f4");

  let toastTimer;
  function copy(text) {
    const done = () => {
      const t = $("#toast");
      t.textContent = `已复制 ${text}`;
      t.classList.add("on");
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => t.classList.remove("on"), 1400);
    };
    if (navigator.clipboard) navigator.clipboard.writeText(text).then(done, done);
    else done();
  }

  function swatch(c, big) {
    const b = document.createElement("button");
    b.className = big ? "sw big" : "sw";
    b.style.background = c.hex;
    b.style.color = textOn(c.hex);
    b.title = `${c.name} ${c.hex}`;
    b.innerHTML = big
      ? `<span class="sw-name">${c.name}</span><span class="sw-hex">${c.hex}</span><span class="sw-rgb">RGB ${rgb(c.hex).join(" ")}</span>${c.note ? `<span class="sw-note">${c.note}</span>` : ""}`
      : "";
    b.addEventListener("click", e => { e.preventDefault(); e.stopPropagation(); copy(c.hex); });
    return b;
  }

  // ---------- 首页 ----------
  function renderNav() {
    const nav = $("#nav");
    nav.innerHTML = `<a href="#" class="nav-home">全部</a>` + S.map(s => `<a href="#${s.id}" data-id="${s.id}">${s.name}</a>`).join("") + `<a href="#colors" data-id="colors">色谱</a><a href="building.html">建筑</a><a href="district.html">街区</a><a href="city.html">城市</a><a href="gulangyu.html">鼓浪屿</a>`;
  }

  function renderGrid() {
    const g = $("#grid");
    g.innerHTML = "";
    S.forEach((s, i) => {
      const a = document.createElement("a");
      a.className = "card";
      a.href = `#${s.id}`;
      a.innerHTML = `
        <div class="card-art"></div>
        <div class="card-body">
          <div class="card-idx">${String(i + 1).padStart(2, "0")}</div>
          <h3 style="font-family:${s.font}">${s.name}</h3>
          <div class="card-latin">${s.latin}</div>
          <p>${s.essence}</p>
          <div class="card-strip"></div>
        </div>`;
      applyPattern($(".card-art", a), s);
      const strip = $(".card-strip", a);
      s.palette.forEach(c => strip.appendChild(swatch(c)));
      g.appendChild(a);
    });
  }

  // ---------- 详情 ----------
  function renderDetail(s) {
    const d = $("#detail");
    const i = S.indexOf(s);
    const prev = S[(i - 1 + S.length) % S.length], next = S[(i + 1) % S.length];
    d.style.setProperty("--d-bg", s.bg);
    d.style.setProperty("--d-ink", s.ink);
    d.style.setProperty("--d-accent", s.accent);
    d.innerHTML = `
      <div class="d-hero"><div class="d-hero-inner">
        <div class="d-region">${s.region}</div>
        <h2 style="font-family:${s.font}">${s.name}</h2>
        <div class="d-latin">${s.latin}</div>
      </div></div>
      <div class="d-wrap">
        <p class="d-essence">${s.essence}</p>
        <blockquote class="d-sample" style="font-family:${s.font}">${s.sample}${s.sampleNote ? `<cite>${s.sampleNote}</cite>` : ""}</blockquote>

        <h4>色卡 <small>点击复制色值</small></h4>
        <div class="d-palette"></div>

        <h4>配色比例 <small>主 60 · 辅 30 · 点缀 10</small></h4>
        <div class="d-combos"></div>

        <div class="d-cols">
          <div><h4>元素</h4><ul class="d-tags">${s.elements.map(e => `<li>${e}</li>`).join("")}</ul></div>
          <div><h4>关键词</h4><ul class="d-tags kw">${s.keywords.map(e => `<li>${e}</li>`).join("")}</ul></div>
        </div>

        <h4>纹样</h4>
        <div class="d-pattern"></div>

        <nav class="d-pager">
          <a href="#${prev.id}">← ${prev.name}</a>
          <a href="#">全部风格</a>
          <a href="#${next.id}">${next.name} →</a>
        </nav>
      </div>`;
    applyPattern($(".d-hero", d), s);
    applyPattern($(".d-pattern", d), s);
    const pal = $(".d-palette", d);
    s.palette.forEach(c => pal.appendChild(swatch(c, true)));
    const combos = $(".d-combos", d);
    s.combos.forEach(cb => {
      const row = document.createElement("div");
      row.className = "combo";
      [60, 30, 10].forEach((w, k) => {
        const c = s.palette.find(p => p.hex === cb[k]) || { name: "", hex: cb[k] };
        const b = swatch(c);
        b.style.flex = w;
        b.innerHTML = `<span>${c.name}</span>`;
        row.appendChild(b);
      });
      combos.appendChild(row);
    });
  }

  // ---------- 全部色谱 ----------
  function renderColors() {
    const d = $("#colors");
    d.innerHTML = `<div class="c-wrap"><h2>色谱</h2><p class="c-lead">${S.reduce((n, s) => n + s.palette.length, 0)} 种颜色，按风格排列。点击任一色块复制色值。</p><div class="c-list"></div></div>`;
    const list = $(".c-list", d);
    S.forEach(s => {
      const row = document.createElement("section");
      row.className = "c-row";
      row.innerHTML = `<a class="c-name" href="#${s.id}" style="font-family:${s.font}">${s.name}</a><div class="c-sws"></div>`;
      const box = $(".c-sws", row);
      s.palette.forEach(c => {
        const sw = swatch(c);
        sw.innerHTML = `<span>${c.name}</span><span>${c.hex}</span>`;
        sw.className = "sw mid";
        box.appendChild(sw);
      });
      list.appendChild(row);
    });
  }

  // ---------- 路由 ----------
  function route() {
    const id = location.hash.slice(1);
    const s = S.find(x => x.id === id);
    document.body.dataset.view = s ? "detail" : id === "colors" ? "colors" : "home";
    document.querySelectorAll("#nav a").forEach(a => a.classList.toggle("on", (a.dataset.id || "") === id));
    if (s) { renderDetail(s); document.title = `${s.name} · 风物`; }
    else if (id === "colors") { renderColors(); document.title = "色谱 · 风物"; }
    else document.title = "风物 · 东方审美图谱";
    window.scrollTo(0, 0);
  }

  renderNav();
  renderGrid();
  window.addEventListener("hashchange", route);
  route();
})();
