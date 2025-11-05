// OKLCH Lightness Scale Generator
// Uses culori v3 (loaded via CDN) for color conversions.
(function () {
  const {
    parse, formatHex, converter, formatCss, oklch: toOKLCHModel
  } = window.culori || {};

  if (!window.culori) {
    console.error('Culori is not loaded.');
    return;
  }

  // DOM
  const baseHexInput = document.getElementById('base-hex');
  const stepsInput = document.getElementById('steps');
  const toggleCssVars = document.getElementById('toggle-css-vars');
  const toggleP3 = document.getElementById('toggle-p3');
  const tilesEl = document.getElementById('tiles');
  const form = document.getElementById('controls-form');
  const supportInfo = document.getElementById('support-info');
  const cssPreviewCode = document.getElementById('css-preview-code');
  const jsonPreviewCode = document.getElementById('json-preview-code');
  const exportJsonBtn = document.getElementById('export-json');
  const exportCssBtn = document.getElementById('export-css');

  // Config
  const L_MIN = 0.06;
  const L_MAX = 0.96;
  const EPS = 1e-4;

  // Converters
  const toRgb = converter('rgb'); // sRGB
  const toP3 = converter('p3'); // Display-P3 in culori
  const toOKLCH = converter('oklch');

  // Feature detection
  const supportsOKLCH = CSS && CSS.supports && CSS.supports('color', 'oklch(0.5 0 0)');
  const supportsP3 = CSS && CSS.supports && CSS.supports('color', 'color(display-p3 1 0 0)');

  function clamp01(x) { return Math.min(1, Math.max(0, x)); }

  function inGamutSRGB(color) {
    const rgb = toRgb(color);
    if (!rgb || isNaN(rgb.r) || isNaN(rgb.g) || isNaN(rgb.b)) return false;
    return rgb.r >= 0 - 1e-6 && rgb.r <= 1 + 1e-6 &&
           rgb.g >= 0 - 1e-6 && rgb.g <= 1 + 1e-6 &&
           rgb.b >= 0 - 1e-6 && rgb.b <= 1 + 1e-6;
  }

  function inGamutP3(color) {
    const p3 = toP3(color);
    if (!p3 || isNaN(p3.r) || isNaN(p3.g) || isNaN(p3.b)) return false;
    return p3.r >= 0 - 1e-6 && p3.r <= 1 + 1e-6 &&
           p3.g >= 0 - 1e-6 && p3.g <= 1 + 1e-6 &&
           p3.b >= 0 - 1e-6 && p3.b <= 1 + 1e-6;
  }

  function hexToOKLCH(hex) {
    const parsed = parse(hex);
    const o = toOKLCH(parsed);
    return o; // { mode: 'oklch', l, c, h }
  }

  function oklchColor(l, c, h) {
    return { mode: 'oklch', l, c, h };
  }

  function oklchString(l, c, h) {
    // Use degrees for hue per CSS syntax
    return `oklch(${round(l, 4)} ${round(c, 4)} ${round(h, 2)}deg)`;
  }

  function round(n, p = 3) {
    return Math.round(n * Math.pow(10, p)) / Math.pow(10, p);
  }

  function lerp(a, b, t) { return a + (b - a) * t; }

  function generateLightnessSteps(n) {
    if (n <= 1) return [L_MIN];
    const arr = [];
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1);
      arr.push(lerp(L_MIN, L_MAX, t));
    }
    return arr;
  }

  // Binary search for maximum chroma that keeps color in gamut for given space
  function maxChromaInGamut(l, h, targetC, space) {
    const inGamut = space === 'p3' ? inGamutP3 : inGamutSRGB;
    // Reasonable upper bounds for chroma in OKLCH
    let hi = Math.min(targetC, space === 'p3' ? 0.6 : 0.4);
    // If even hi is in gamut and targetC > hi, try to expand slightly up to hard cap
    const hardCap = space === 'p3' ? 0.7 : 0.45;
    if (targetC > hi) hi = Math.min(targetC, hardCap);
    let lo = 0;
    // If targetC itself is in gamut, we can early return targetC
    const targetOk = inGamut(oklchColor(l, targetC, h));
    if (targetOk) return targetC;
    // If hi not in gamut, lower it until in gamut
    if (!inGamut(oklchColor(l, hi, h))) {
      // Bring hi down by halves until inside or very small
      while (hi - lo > EPS && !inGamut(oklchColor(l, hi, h))) {
        hi = (hi + lo) / 2;
      }
    }
    // Binary search between lo and hi
    for (let i = 0; i < 22; i++) { // ~2^-22 precision
      const mid = (lo + hi) / 2;
      if (inGamut(oklchColor(l, mid, h))) {
        lo = mid;
      } else {
        hi = mid;
      }
    }
    return lo;
  }

  function toHex(color) {
    // Clamp to sRGB and format
    try {
      return formatHex(toRgb(color));
    } catch (e) {
      return '#000000';
    }
  }

  function toDisplayP3Css(color) {
    const p3 = toP3(color);
    if (!p3) return null;
    const r = clamp01(p3.r), g = clamp01(p3.g), b = clamp01(p3.b);
    // Use 6 decimals for precision
    return `color(display-p3 ${round(r, 6)} ${round(g, 6)} ${round(b, 6)})`;
  }

  function labelForTile(item, useCssVars) {
    // item: { key, l, c, h, hex, cssOklch, cssP3? }
    if (useCssVars) {
      const k = item.key;
      const varHex = `var(--${k})`;
      const varL = `var(--${k}-l)`;
      const varC = `var(--${k}-c)`;
      const varH = `var(--h)`; // shared hue var
      const css = `oklch(${varL} ${varC} ${varH})`;
      return `${css}  /* ${item.hex} */`;
    } else {
      return `${item.cssOklch}  •  ${item.hex}`;
    }
  }

  function buildTokens(baseName, stepsData) {
    // Build JSON tokens: for each step include hex, oklch, displayP3 (if present)
    const tokens = { name: baseName, hue: stepsData.h.toFixed(2), steps: {} };
    for (const s of stepsData.items) {
      tokens.steps[s.key] = {
        l: round(s.l, 4), c: round(s.c, 4), h: round(s.h, 2),
        hex: s.hex,
        oklch: s.cssOklch
      };
      if (s.cssP3) tokens.steps[s.key].p3 = s.cssP3;
    }
    return tokens;
  }

  function buildCss(baseName, stepsData, includeP3) {
    const lines = [];
    const name = baseName.toLowerCase();
    // Fallback hex variables
    lines.push(`:root {`);
    lines.push(`  --${name}-h: ${round(stepsData.h, 2)}deg;`);
    for (const s of stepsData.items) {
      lines.push(`  --${s.key}: ${s.hex};`);
      lines.push(`  --${s.key}-l: ${round(s.l, 4)};`);
      lines.push(`  --${s.key}-c: ${round(s.c, 4)};`);
    }
    lines.push(`}`);

    // oklch variable override
    lines.push(`@supports (color: oklch(0 0 0)) {`);
    lines.push(`  :root {`);
    for (const s of stepsData.items) {
      lines.push(`    --${s.key}: oklch(var(--${s.key}-l) var(--${s.key}-c) var(--${name}-h));`);
    }
    lines.push(`  }`);
    lines.push(`}`);

    if (includeP3 && stepsData.items.some(i => i.cssP3)) {
      lines.push(`@supports (color: color(display-p3 1 0 0)) {`);
      lines.push(`  :root {`);
      for (const s of stepsData.items) {
        if (s.cssP3) {
          lines.push(`    --${s.key}: ${s.cssP3};`);
        }
      }
      lines.push(`  }`);
      lines.push(`}`);
    }

    return lines.join('\n');
  }

  function downloadText(filename, text) {
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  function keyForIndex(baseName, index, total) {
    // Create common scale names (e.g., 0..10 -> 50..950)
    // Map i in [0..n-1] to weight values like 0..n-1 => 0..1000 step 100? We want 11 -> 50..950.
    const weights = [50,100,200,300,400,500,600,700,800,900,950];
    if (total === 11) {
      return `${baseName}-${weights[index]}`;
    }
    // Otherwise use l% as suffix
    return `${baseName}-${Math.round(lerp(5, 95, index/(total-1)))*1}`;
  }

  function generateScale(baseHex, stepsCount, tryP3) {
    const base = hexToOKLCH(baseHex);
    if (!base || isNaN(base.l) || isNaN(base.c) || isNaN(base.h)) {
      throw new Error('Invalid base color');
    }
    const Ls = generateLightnessSteps(stepsCount);
    const h = base.h;
    const c0 = base.c;

    const baseName = 'brand';
    const items = [];

    for (let i = 0; i < Ls.length; i++) {
      const l = Ls[i];
      const key = keyForIndex(baseName, i, Ls.length);
      // Max chroma that fits sRGB
      const c_srgb = maxChromaInGamut(l, h, c0, 'srgb');
      const col_srgb = oklchColor(l, c_srgb, h);
      const hex = toHex(col_srgb);
      const cssOklch = oklchString(l, c_srgb, h);

      let cssP3 = null;
      if (tryP3 && supportsP3) {
        // Find slightly higher chroma if possible in P3
        const c_target = Math.max(c0, c_srgb + 0.01);
        const c_p3 = maxChromaInGamut(l, h, Math.min(c_target, 0.65), 'p3');
        if (c_p3 > c_srgb + 0.002) {
          cssP3 = toDisplayP3Css(oklchColor(l, c_p3, h));
        }
      }

      items.push({ key, l, c: c_srgb, h, hex, cssOklch, cssP3 });
    }

    return { h, items };
  }

  function render(stepsData) {
    tilesEl.innerHTML = '';
    const useCssVars = !!toggleCssVars.checked;

    for (const item of stepsData.items) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      tile.style.background = item.hex; // set background; visually OK even if P3 exists

      const btn = document.createElement('button');
      btn.className = 'copy';
      btn.title = 'Click to copy HEX';
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        navigator.clipboard?.writeText(item.hex).then(() => {
          btn.textContent = `Copied ${item.hex}`;
          setTimeout(() => btn.textContent = '', 900);
        });
      });

      const labels = document.createElement('div');
      labels.className = 'labels';

      const oBadge = document.createElement('div');
      oBadge.className = 'badge';
      oBadge.textContent = labelForTile(item, useCssVars);
      labels.appendChild(oBadge);

      if (item.cssP3 && toggleP3.checked && supportsP3) {
        const p3Badge = document.createElement('div');
        p3Badge.className = 'badge';
        p3Badge.textContent = `P3: ${item.cssP3}`;
        labels.appendChild(p3Badge);
        // Prefer P3 paint when supported and requested (visual)
        tile.style.background = item.cssP3;
      }

      btn.appendChild(labels);
      tile.appendChild(btn);
      tilesEl.appendChild(tile);
    }

    // Build previews
    const baseName = 'brand';
    const tokens = buildTokens(baseName, stepsData);
    jsonPreviewCode.textContent = JSON.stringify(tokens, null, 2);

    const css = buildCss(baseName, stepsData, toggleP3.checked);
    cssPreviewCode.textContent = css;
  }

  function updateSupportInfo() {
    const parts = [];
    parts.push(`OKLCH ${supportsOKLCH ? '✓' : '✗'}`);
    parts.push(`Display-P3 ${supportsP3 ? '✓' : '✗'}`);
    supportInfo.textContent = parts.join(' • ');
  }

  function onGenerate(e) {
    e && e.preventDefault();
    const baseHex = normalizeHex(baseHexInput.value.trim());
    const stepsCount = Math.max(2, Math.min(31, parseInt(stepsInput.value, 10) || 11));
    try {
      const data = generateScale(baseHex, stepsCount, toggleP3.checked);
      render(data);
    } catch (err) {
      console.error(err);
      tilesEl.innerHTML = `<p style="color: tomato">${err.message || 'Failed to generate palette.'}</p>`;
    }
  }

  function normalizeHex(s) {
    if (!s) return '#000000';
    s = s.toLowerCase();
    if (s.startsWith('#')) return s;
    return `#${s}`;
  }

  // Exports
  exportJsonBtn.addEventListener('click', () => {
    const stepsCount = Math.max(2, Math.min(31, parseInt(stepsInput.value, 10) || 11));
    const data = generateScale(normalizeHex(baseHexInput.value.trim()), stepsCount, toggleP3.checked);
    const json = JSON.stringify(buildTokens('brand', data), null, 2);
    downloadText('palette.json', json);
  });

  exportCssBtn.addEventListener('click', () => {
    const stepsCount = Math.max(2, Math.min(31, parseInt(stepsInput.value, 10) || 11));
    const data = generateScale(normalizeHex(baseHexInput.value.trim()), stepsCount, toggleP3.checked);
    const css = buildCss('brand', data, toggleP3.checked);
    downloadText('palette.css', css);
  });

  form.addEventListener('submit', onGenerate);
  toggleCssVars.addEventListener('change', () => onGenerate());
  toggleP3.addEventListener('change', () => onGenerate());

  updateSupportInfo();
  onGenerate();
})();
