// Twin Flame show engine v3: ОДНО кольцо светодиодов (две ленты как одна). Все вращения против часовой стрелки.
// frame(t, L) -> цвета L пикселей по кругу. Зависит только от времени t (без состояния).
(function (root) {
  // Палитра для светодиодной ленты: без синего канала (иначе жёлтый выглядит белым).
  const C = { ruby: [235, 0, 22], ember: [255, 64, 0], amber: [255, 135, 0], spark: [255, 196, 10], hot: [255, 214, 40], black: [0, 0, 0] };
  const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  const mul = (c, k) => [c[0] * k, c[1] * k, c[2] * k];
  const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
  const frac = x => x - Math.floor(x);
  const hash = n => frac(Math.sin(n * 127.1 + 311.7) * 43758.5453);
  const smooth = x => { x = clamp(x); return x * x * (3 - 2 * x); };
  const heat = h => { h = clamp(h); return h < 1 / 3 ? mix(C.ruby, C.ember, h * 3) : h < 2 / 3 ? mix(C.ember, C.amber, h * 3 - 1) : mix(C.amber, C.spark, h * 3 - 2); };
  const STEP = [0, 1 / 3, 2 / 3, 1]; // рубин, эмбер, янтарь, искра
  const wd = (a, b) => frac(a - b + 0.5) - 0.5;
  const adist = (a, b) => Math.abs(wd(a, b));

  const PAL = { soft: { ruby: [235, 0, 22], ember: [255, 64, 0], amber: [255, 135, 0], spark: [255, 196, 10], hot: [255, 214, 40] },
    vivid: { ruby: [255, 0, 6], ember: [255, 38, 0], amber: [255, 105, 0], spark: [255, 170, 0], hot: [255, 200, 0] },
    deep: { ruby: [255, 0, 0], ember: [255, 18, 0], amber: [255, 48, 0], spark: [255, 95, 0], hot: [255, 125, 0] } };
  let GG = 1;
  function setStyle(n) { Object.assign(C, PAL[n] || PAL.soft); GG = n === 'vivid' ? 1.35 : n === 'deep' ? 1.7 : 1; }
  let D = null, SEC = null;
  function init(data) { D = data; SEC = null; }
  function bis(a, t) { let lo = 0, hi = a.length - 1, k = -1; while (lo <= hi) { const m = (lo + hi) >> 1; if (a[m] <= t) { k = m; lo = m + 1; } else hi = m - 1; } return k; }
  function beatPos(t) {
    const b = D.beats, n = b.length, i = bis(b, t);
    if (i < 0) return (t - b[0]) / 0.4;
    if (i >= n - 1) return i + (t - b[n - 1]) / 0.4;
    return i + (t - b[i]) / (b[i + 1] - b[i]);
  }
  function kick(t, decay) {
    let k = bis(D.kicks, t), m = 0;
    for (let j = k; j >= 0 && j > k - 3; j--) { const dt = t - D.kicks[j]; if (dt > decay * 5) break; m = Math.max(m, D.kstr[j] * Math.exp(-dt / decay)); }
    return m;
  }

  // ----- части трека по вашему таймингу -----
  const NAMES = {
    intro: 'Вступление: волны и проявления', build1: 'Нагнетание 1: волны и бегущая лента', build2: 'Нагнетание 2: бит под бэквокал',
    reset: 'Сброс и плавный подъём', hit1: 'Гром после «I need a hero»', climax1: 'Кульминация: трюки', chorus1: 'Припев: спокойнее',
    rise1: 'Рост интенсивности', hit2: 'Гром после «I need a hero»', climax2: 'Кульминация: трюки', chorus2: 'Припев: спокойнее',
    rise2: 'Рост интенсивности', hit3: 'Гром после «I need a hero»', climax3: 'Кульминация: трюки', bridge1: 'Бридж: приглушено', bridge2: 'Бридж: величественно',
    climax4: 'Кульминация: трюки', danger: 'САМЫЙ ОПАСНЫЙ ТРЮК', hero: 'Финальное «I need a hero»: гром и кометы', chord: 'Последний аккорд: максимум',
    final: 'ФИНАЛ: точка, держим наши цвета', pulse: 'Аплодисменты: пульсация',
  };
  const IDS = ['intro', 'build1', 'build2', 'reset', 'hit1', 'climax1', 'chorus1', 'rise1', 'hit2', 'climax2', 'chorus2', 'rise2', 'hit3', 'climax3', 'bridge1', 'bridge2', 'climax4', 'danger', 'hero', 'chord', 'final', 'pulse'];
  const sections = () => { if (!SEC) { const c = D.cues; SEC = IDS.map((id, i) => ({ id, name: NAMES[id], t0: c[id], t1: i + 1 < IDS.length ? c[IDS[i + 1]] : c.end })); } return SEC; };
  function sectionAt(t) { const s = sections(); for (let i = s.length - 1; i >= 0; i--) if (t >= s[i].t0) return s[i]; return s[0]; }

  // ----- кирпичи (направление «вперёд» = против часовой стрелки после общего отражения) -----
  const waves = (th, t, n, speed, p) => Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (n * th - speed * t)), p || 1);
  const comet = (th, pos, len) => { const d = frac(pos - th); return d < len ? Math.pow(1 - d / len, 1.6) : 0; };
  const spot = (th, pos, w) => Math.exp(-Math.pow(wd(th, pos) / w, 2));
  const thunder = tau => tau < 0 ? 0 : tau < 0.07 ? 1 : tau < 0.13 ? 0.1 : tau < 0.22 ? 1 : Math.exp(-(tau - 0.22) / 0.4);
  const beatPulse = (t, decay) => Math.exp(-frac(beatPos(t)) * 0.4 / decay);

  // ----- паттерны кульминации (всё контрастнее: вспышки в такт, тёмные паузы) -----
  const PNAMES = {
    kickflash: 'Вспышка цветом на каждую долю', altHalves: 'Две стороны по очереди', comets4: 'Четыре кометы по кругу', cometsFast: 'Быстрые кометы',
    spotsDance: 'Прожекторы-танцоры', quarters: 'Четверти по кругу', checker: 'Шашки: сегменты на бит', sparks: 'Искры на каждую восьмую',
    spiral: 'Заполнение по кругу', colorWave: 'Огненная радуга по кольцу', strobe: 'Строб (короткий)',
  };
  function pattern(nm, X) {
    const { bp, t, kk, bpu, c0 } = X, idx = Math.floor(bp), ph = frac(bp), ph2 = frac(bp * 2), idx2 = Math.floor(bp * 2), sp = 1 + 0.5 * (X.bar % 2);
    const dark = C.black, bg = mul(C.ruby, 0.14 + 0.2 * bpu);
    switch (nm) {
      case 'kickflash': { const col = heat(STEP[(idx + c0) % 4]), v = Math.max(0.12 + 0.88 * Math.exp(-ph * 4.5), 0.1 + 0.4 * Math.exp(-ph2 * 6) * (ph >= 0.5 ? 1 : 0)); return () => mul(col, v); }
      case 'altHalves': { const a = heat(STEP[(c0) % 4]), b = heat(STEP[(c0 + 2) % 4]), onA = idx % 2 === 0, v = 0.25 + 0.75 * Math.exp(-ph * 3.2); return th => { const A = th < 0.5, e = Math.min(frac(th * 2), 1 - frac(th * 2)); if (e < 0.02) return dark; return (A === onA) ? mul(A ? a : b, v) : mul(C.ruby, 0.1); }; }
      case 'comets4': { const pos = frac(bp / 2 * sp * 0.75); return th => { let s = 0; for (let k = 0; k < 4; k++) s += comet(th, pos + k / 4, 0.2); s = Math.min(1, s); return add(bg, mul(mix(heat(0.45 + 0.1 * c0), C.hot, s * s), s)); }; }
      case 'cometsFast': { const pos = frac(bp * sp * 0.8); const col = heat(STEP[(idx + c0) % 3] * 0.8); return th => { const s = Math.min(1, comet(th, pos, 0.32) + comet(th, pos + 0.5, 0.32)); return add(mul(col, 0.18 + 0.16 * bpu), mul(mix(C.amber, C.hot, s), s)); }; }
      case 'spotsDance': { const w = 0.04 + 0.04 * bpu; return th => { let col = mul(heat(0.1 + 0.1 * (c0 % 3)), 0.22 + 0.2 * bpu); for (let k = 0; k < 4; k++) { const pos = frac(k / 4 + bp * 0.07 * sp + 0.05 * Math.sin(bp * Math.PI)); col = add(col, mul(heat(k % 2 ? 0.95 : 0.65), spot(th, pos, w) * (0.6 + 0.4 * bpu))); } return col; }; }
      case 'quarters': { const q = idx % 4, col = heat(0.5 + 0.17 * (c0 % 3)), v = 0.35 + 0.65 * Math.exp(-ph * 2.8); return th => { const k = Math.floor(th * 4); if (k === q) return mul(col, v); if (k === (q + 3) % 4) return mul(col, 0.18 * v); return mul(C.ruby, 0.12); }; }
      case 'checker': { const on = heat(STEP[(c0 + 1) % 4] * 0.85 + 0.05), off = mul(C.ruby, 0.12), v = 0.5 + 0.5 * Math.exp(-ph2 * 4); return th => (((Math.floor(th * 8) + idx2) % 2 === 0) ? mul(on, v) : off); }
      case 'sparks': { return th => { let v = 0; for (let k = 0; k < 22; k++) { const pos = hash(idx2 * 13.1 + k * 7.7); v = Math.max(v, spot(th, pos, 0.026) * Math.exp(-ph2 * 2.2)); } return add(mul(heat(0.28 + 0.25 * waves(th, t, 2, 0.25, 1)), 0.3 + 0.25 * bpu), mul(C.hot, v)); }; }
      case 'spiral': { const f = (X.rb % 4) / 4 + 0.01, col = heat(0.55 + 0.4 * (X.rb % 4) / 4); return th => { const lit = th < f, head = Math.exp(-Math.pow((th - f) / 0.03, 2)); return add(lit ? mul(col, 0.8 + 0.2 * bpu) : mul(C.ruby, 0.14), mul(C.hot, head)); }; }
      case 'colorWave': return th => { const h = 0.5 + 0.5 * Math.sin(2 * Math.PI * (th * 2 - bp / 4 * sp)); return mul(heat(0.2 + 0.8 * h), 0.45 + 0.55 * Math.max(bpu, kk)); };
      case 'strobe': { const on = ph < 0.3; return () => (on ? C.hot : dark); }
    }
    return () => dark;
  }
  const CLIMAX_SEQ = {
    climax1: ['comets4', 'kickflash', 'altHalves', 'spotsDance', 'quarters', 'colorWave', 'sparks', 'cometsFast'],
    climax2: ['spotsDance', 'altHalves', 'cometsFast', 'kickflash', 'checker', 'comets4', 'quarters', 'sparks'],
    climax3: ['kickflash', 'sparks', 'colorWave', 'altHalves', 'cometsFast', 'checker', 'spotsDance', 'quarters'],
    climax4: ['quarters', 'cometsFast', 'kickflash', 'spotsDance', 'altHalves', 'sparks', 'comets4', 'colorWave', 'checker'],
  };
  function climaxScene(sec, t, X) {
    const half = Math.floor(X.rb / 16), seq = CLIMAX_SEQ[sec.id], base = seq[half % seq.length];
    const inSq = X.rb % 16, strobe = inSq >= 13.2 && inSq < 15.6; // последние 2 доли квадрата
    const nm = strobe ? 'strobe' : base;
    X.bar = Math.floor(X.rb / 4); X.c0 = X.bar;
    X.label = PNAMES[nm] + ' · смена каждые 4 такта';
    const fn = pattern(nm, X);
    const rb = X.rb, barFlash = (rb % 4 < 0.5 ? Math.exp(-(rb % 4) / 0.14) * 0.18 : 0), big = rb < 1.2 ? Math.exp(-rb / 0.3) * 0.55 : 0;
    const f = Math.max(barFlash, big);
    return th => { const c = fn(th); return f > 0.01 ? mix(c, C.hot, f) : c; };
  }
  const DANGER_SEQ = ['cometsFast', 'kickflash', 'quarters', 'sparks', 'comets4', 'altHalves', 'colorWave', 'spotsDance'];
  function dangerScene(sec, t, X, tight) {
    const u = clamp((t - sec.t0) / (sec.t1 - sec.t0)), bar = Math.floor(X.rb / 4), inBar = X.rb % 4;
    const strobe = !tight && bar % 2 === 1 && inBar >= 2.0 && inBar < 3.7 && u > 0.15;
    const nm = strobe ? 'strobe' : DANGER_SEQ[bar % DANGER_SEQ.length];
    X.bar = bar; X.c0 = bar + 1; X.label = PNAMES[nm] + ' · максимум ' + Math.round(55 + 45 * u) + '%';
    const fn = pattern(nm, X), f = inBar < 0.5 ? Math.exp(-inBar / 0.14) * 0.3 : 0;
    return th => { const c = fn(th); return f > 0.01 ? mix(c, C.hot, f) : c; };
  }
  function chorusScene(sec, t, X, isRise) {
    const bar = Math.floor(X.rb / 4), half = Math.floor(X.rb / 16), bp = X.bp, bpu = X.bpu;
    const u = clamp((t - sec.t0) / (sec.t1 - sec.t0)), seq = ['waves', 'bands', 'breath', 'bandsFast'], nm = isRise ? 'rise' : seq[half % 4];
    const lvl = isRise ? 0.4 + 0.5 * smooth(u) : 0.34 + 0.1 * (half % 2), depth = isRise ? 0.5 + 0.4 * u : 0.55, bands = isRise ? 3 + Math.round(3 * u) : 3, spd = isRise ? 1 + 2 * u : 1;
    X.label = isRise ? 'Рост: ярче и чаще, бегущие полосы' : { waves: 'Волны под бит', bands: 'Бегущие полосы', breath: 'Дыхание на бит', bandsFast: 'Бегущие полосы быстрее' }[nm] + ' · смена каждые 4 такта';
    return th => {
      let band;
      if (nm === 'waves') band = waves(th, t, 2, 0.12, 1.3);
      else if (nm === 'breath') band = 0.55 + 0.45 * waves(th, t, 1, 0.04, 1);
      else band = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (bands * th - bp / 4 * (nm === 'bandsFast' ? 1.5 : 1) * spd * 0.5)), 1.5);
      if (isRise) band = Math.pow(0.5 + 0.5 * Math.sin(2 * Math.PI * (bands * th - bp / 4 * spd * 0.5)), 1.4);
      const hh = isRise ? 0.3 + 0.65 * u : 0.22 + 0.3 * (half % 3) / 2 + 0.1 * band;
      return mul(heat(hh + 0.12 * band), clamp(lvl * (0.45 + 0.55 * band) + depth * bpu * 0.55 * (0.5 + 0.5 * band)));
    };
  }

  // гром: двойная вспышка, затем сжимается в ДВЕ точки с противоположных сторон
  function thunderFn(tau, t) {
    const th0 = thunder(tau), contract = tau < 0.55 ? 1 : Math.max(0.03, 1 - (tau - 0.55) * 1.1), fadeP = tau < 1.2 ? 1 : Math.max(0, 1 - (tau - 1.2) / 0.5);
    return th => {
      const inside = Math.min(adist(th, 0.25), adist(th, 0.75)) <= contract * 0.25 ? 1 : 0;
      const flash = th0 * (0.5 + 0.5 * inside), pt = tau >= 0.55 ? (spot(th, 0.25, 0.03 + contract * 0.06) + spot(th, 0.75, 0.03 + contract * 0.06)) * fadeP : 0;
      const rumble = 0.25 * Math.exp(-tau / 0.7) * waves(th, t, 5, 6, 2);
      return add(mul(mix(C.amber, C.hot, th0), Math.min(1, flash + rumble)), mul(C.hot, Math.min(1, pt) * 0.9));
    };
  }
  // нагнетание 1: бегущие/плавные рисунки меняются каждые 8 счётов
  const B1SEQ = ['run', 'bloom', 'swell', 'run2', 'breath', 'bloom', 'swell', 'run'];
  function build1Var(nm, k, th, t, u, bp, rel8, bpu) {
    const lvl = 0.3 + 0.4 * u, pump = (0.06 + 0.2 * u) * bpu;
    switch (nm) {
      case 'run': { const cm = comet(th, frac(t * (0.1 + 0.15 * u)), 0.4); return add(mul(heat(0.2 + 0.3 * u), lvl * 0.45 + pump), mul(heat(0.55 + 0.35 * u), cm * 0.95)); }
      case 'run2': { const p = frac(t * (0.16 + 0.15 * u)), cm = Math.min(1, comet(th, p, 0.22) + comet(th, p + 0.5, 0.22)); return add(mul(heat(0.25 + 0.3 * u), lvl * 0.4 + pump), mul(heat(0.7 + 0.25 * u), cm)); }
      case 'swell': { const w = waves(th, t, 1, 0.1 + 0.15 * u, 1.3); return mul(heat(0.2 + 0.35 * u + 0.25 * w), lvl * (0.35 + 0.65 * w) + pump); }
      case 'bloom': { const e = Math.pow(Math.sin(Math.PI * rel8), 2); let c = mul(heat(0.2 + 0.3 * u), lvl * 0.35 + pump); for (let j = 0; j < 3; j++) c = add(c, mul(heat(0.55 + 0.4 * hash(k + j)), spot(th, hash(k * 3.1 + j * 5.3), 0.07 + 0.04 * j) * e * 0.95)); return c; }
      case 'breath': { const b = 0.5 + 0.5 * Math.sin(Math.PI * bp / 2 - Math.PI / 2), g = 0.5 + 0.5 * Math.sin(2 * Math.PI * (th + t * 0.05)); return mul(heat(0.2 + 0.4 * g * (0.4 + u)), lvl * (0.3 + 0.7 * b) * (0.7 + 0.3 * g) + pump); }
    }
    return C.black;
  }
  // ----- сцены остальных частей. SYM2 = рисунок повторяется на обеих половинах кольца -----
  const SYM2 = new Set(['intro', 'build1', 'build2', 'reset', 'chorus1', 'chorus2', 'rise1', 'rise2', 'bridge1', 'bridge2', 'final', 'pulse']);
  function sceneFor(sec, t, X) {
    const u = clamp((t - sec.t0) / (sec.t1 - sec.t0)), rel = t - sec.t0, bp = X.bp, kk = X.kk, bpu = X.bpu;
    switch (sec.id) {
      case 'intro': {
        const slot = 3.5, k1 = Math.floor(t / slot), fade = Math.min(1, t / 2.5), blooms = [];
        for (let k = k1 - 1; k <= k1; k++) { const loc = (t - k * slot) / (slot * 1.7); if (loc > 0 && loc < 1) blooms.push({ pos: hash(k * 7.3), w: 0.07 + 0.06 * hash(k + 3), e: Math.pow(Math.sin(Math.PI * loc), 2), h: 0.5 + 0.3 * hash(k + 9) }); }
        return th => {
          const w = Math.pow(waves(th, t, 1, 0.05, 1) * (0.4 + 0.6 * waves(th, t, 2, -0.03, 1)), 1.2);
          let col = mul(heat(0.08 + 0.3 * waves(th, t, 1, 0.02, 1)), (0.1 + 0.35 * w * (0.7 + 0.5 * u)) * fade);
          for (const b of blooms) col = add(col, mul(heat(b.h), spot(th, b.pos, b.w) * b.e * 0.8 * fade));
          return col;
        };
      }
      case 'build1': {
        const r8 = X.rb / 8, k = Math.floor(r8), rel8 = r8 - k, nm = B1SEQ[k % B1SEQ.length], pv = B1SEQ[(k + B1SEQ.length - 1) % B1SEQ.length];
        const xf = k > 0 ? smooth(rel8 * 8 / 1.5) : 1; // плавный переход ~1.5 доли
        X.label = { run: 'Бегущая лента', run2: 'Две бегущие ленты', swell: 'Плавные волны', bloom: 'Мягкие проявления', breath: 'Дыхание' }[nm] + ' · смена каждые 8 счётов';
        return th => { const a = build1Var(nm, k, th, t, u, bp, rel8, bpu); if (xf >= 1) return a; return mix(build1Var(pv, k - 1, th, t, u, bp, 1, bpu), a, xf); };
      }
      case 'build2': {
        const lvl = 0.38 + 0.2 * u, p = frac(bp / 4), pump = 0.5 * bpu + 0.25 * kk;
        return th => {
          const cm = comet(th, p, 0.4) + comet(th, p + 0.5, 0.4), w = waves(th, t, 1, 0.15, 1.2);
          return add(mul(heat(0.4 + 0.3 * u + 0.2 * w), lvl * (0.4 + 0.6 * w) + pump * 0.5), mul(heat(0.7 + 0.25 * u), Math.min(1, cm) * 0.9));
        };
      }
      case 'reset': {
        const dark = rel < 0.45, v = Math.pow(smooth((rel - 0.45) / (sec.t1 - sec.t0 - 0.6)), 1.4);
        return th => dark ? C.black : mul(heat(0.1 + 0.7 * v + 0.12 * waves(th, t, 1, 0.4, 1)), 0.1 + 0.9 * v * (0.8 + 0.2 * waves(th, t, 2, 0.5, 1)));
      }
      case 'hit1': case 'hit2': case 'hit3': return thunderFn(rel, t);
      case 'climax1': case 'climax2': case 'climax3': case 'climax4': return climaxScene(sec, t, X);
      case 'chorus1': case 'chorus2': return chorusScene(sec, t, X, 0);
      case 'rise1': case 'rise2': return chorusScene(sec, t, X, 1);
      case 'bridge1': {
        const br = 0.5 + 0.5 * Math.sin(Math.PI * bp / 2 - Math.PI / 2);
        return th => mul(heat(0.12 + 0.3 * waves(th, t, 1, 0.05, 1)), 0.1 + 0.2 * waves(th, t, 1, 0.06, 1.3) + 0.25 * br * (0.6 + 0.4 * waves(th, t, 1, 0.03, 1)));
      }
      case 'bridge2': {
        const lvl = 0.38 + 0.38 * smooth(u), pumpv = 0.22 * bpu * (0.5 + 0.5 * u), p = frac(bp / 8);
        return th => {
          const g = 0.5 + 0.5 * Math.sin(2 * Math.PI * (th + t * 0.04)), cm = comet(th, p, 0.5) + comet(th, p + 0.5, 0.5);
          return mul(heat(0.25 + 0.5 * g * (0.6 + 0.4 * u) + 0.15 * Math.min(1, cm)), clamp(lvl * (0.65 + 0.35 * g) + pumpv + 0.2 * Math.min(1, cm)));
        };
      }
      case 'danger': return dangerScene(sec, t, X, false);
      case 'hero': { // финальное «I need a hero»: гром, затем кометы
        if (rel < 1.7) { X.label = 'Гром'; return thunderFn(rel, t); }
        X.bar = Math.floor(X.rb); X.c0 = X.bar; X.label = 'Кометы нарастают';
        const fn = pattern('cometsFast', X); return th => fn(th);
      }
      case 'chord': { // последний аккорд: всё на максимум до самого обрыва музыки
        const rr = X.rb; X.bar = Math.floor(rr); X.c0 = X.bar + 1; X.label = 'Быстрые кометы · максимум 100%';
        const fn = pattern('cometsFast', X), f = (rr % 1) < 0.3 ? Math.exp(-(rr % 1) / 0.1) * 0.35 : 0;
        return th => { const c = mul(fn(th), 1.0); return mix(c, C.hot, f); };
      }
      case 'final': { // точка: вспышка и держим наши цвета (две гряды огня по кольцу)
        const burst = rel < 0.6 ? Math.exp(-rel / 0.2) : 0, breath = 0.93 + 0.07 * Math.sin(2 * Math.PI * rel / 3);
        return th => { const hh = 0.5 + 0.5 * Math.sin(2 * Math.PI * (th * 2 + rel * 0.02)); return mix(mul(heat(0.05 + 0.95 * hh), 0.92 * breath), C.hot, clamp(burst * 1.05)); };
      }
      case 'pulse': {
        const fadeOut = t > D.cues.end - 4 ? clamp((D.cues.end - t) / 4) : 1;
        return th => { const hh = 0.5 + 0.5 * Math.sin(2 * Math.PI * (th * 2 + 0.02 * (t - 275))), w = waves(th, t, 1, 0.25, 1.5); return mul(heat(0.05 + 0.95 * hh), (0.35 + 0.6 * w) * fadeOut); };
      }
    }
    return () => C.black;
  }

  function frame(t, L) {
    const sec = sectionAt(t), bp = beatPos(t), sb = Math.round(beatPos(sec.t0));
    const X = { t, bp, rb: bp - sb, kk: kick(t, 0.13), bpu: beatPulse(t, 0.13), label: '', bar: 0, c0: 0 };
    const fn = sceneFor(sec, t, X), sym = SYM2.has(sec.id), out = new Float32Array(L * 3);
    for (let i = 0; i < L; i++) {
      let th = 1 - i / L; if (th >= 1) th -= 1; // отражение: «вперёд» = против часовой
      if (sym) th = frac(th * 2);
      const c = fn(th); out[i * 3] = clamp(c[0], 0, 255); out[i * 3 + 1] = GG === 1 ? clamp(c[1], 0, 255) : 255 * Math.pow(clamp(c[1], 0, 255) / 255, GG); out[i * 3 + 2] = clamp(c[2], 0, 255);
    }
    return { rgb: out, section: sec, label: X.label };
  }
  const api = { setStyle, init, frame, sections, sectionAt, beatPos, C, heat };
  if (typeof module !== 'undefined') module.exports = api; else root.TFShow = api;
})(typeof window !== 'undefined' ? window : globalThis);
