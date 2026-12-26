import {
  choices,
  defaults,
  frameStats,
  keys,
  preferences,
  resolveEffects,
  safe,
  type Effect,
  type Preferences,
  type State,
  type Tier,
} from './effectPolicy';

const storageKey = 'firestone-effect-settings';
const sessionKey = 'firestone-effects-v2';
declare global {
  interface Window {
    __firestoneEffects?: ReturnType<typeof createController>;
    __firestoneBoot?: {
      tier: Tier;
      staticHero: boolean;
      signature: string;
      saved: string | null;
      cached: string | null;
      detect: () => Tier;
    };
  }
}

function parse(raw?: string | null) {
  try {
    return JSON.parse(raw || 'null');
  } catch {
    return null;
  }
}

function createController() {
  const root = document.documentElement;
  const boot = window.__firestoneBoot;
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const blur =
    CSS.supports('backdrop-filter', 'blur(1px)') ||
    CSS.supports('-webkit-backdrop-filter', 'blur(1px)');
  let tier = boot?.tier ?? 'constrained';
  let signature = boot?.signature;
  let prefs = preferences(parse(boot?.saved));
  let automatic = defaults(tier);
  let actual = { ...safe };
  let gpu = !!navigator.gpu;
  let phase: 'checking' | 'activating' | 'ready' = 'checking';
  let generation = 0;
  let interval = 1000 / 60;
  let sampling = false;
  let cooldown = 0;
  let failures = 0;
  let stable = 0;
  let lastChange = 0;
  let monitorTimer = 0;

  function publish(next: State) {
    actual = next;
    const data = root.dataset;
    const values = {
      performanceTier: tier,
      effectsPhase: phase,
      effectHero: next.heroGradient === 'static' ? 'static' : 'dynamic',
      effectHeroQuality: next.heroGradient,
      effectHeaderBlur: next.headerBlur,
      effectVariableFont: next.variableFont,
      effectSmoothScroll: next.smoothScroll,
      effectScrollMotion: next.scrollMotion,
      effectDecorations: next.decorations,
      effectFooter: next.footerGradient,
      effectFooterQuality: next.footerGradientQuality,
    };
    for (const [key, value] of Object.entries(values)) if (data[key] !== value) data[key] = value;
    window.dispatchEvent(
      new CustomEvent('firestone-effects-change', {
        detail: { ...next, heroQuality: next.heroGradient, heroGradient: values.effectHero },
      })
    );
  }
  const resolve = () => resolveEffects(automatic, prefs, motion.matches, gpu, blur);
  const remember = () => {
    try {
      sessionStorage.setItem(sessionKey, JSON.stringify({ signature, automatic, interval }));
    } catch {
      /* Storage is optional. */
    }
  };

  // Cancel stale samples when settings change or the document goes into the background.
  function sample(duration: number, done: (times: number[]) => void) {
    const token = generation;
    const times: number[] = [];
    let start = 0,
      previous = 0;
    sampling = true;
    const frame = (now: number) => {
      if (token !== generation) return;
      if (document.hidden) {
        sampling = false;
        return;
      }
      if (previous) times.push(now - previous);
      else start = now;
      previous = now;
      if (now - start < duration) requestAnimationFrame(frame);
      else {
        sampling = false;
        done(times);
      }
    };
    requestAnimationFrame(frame);
  }

  function visibleEffects(): Effect[] {
    const list: Effect[] = [];
    if (root.querySelector('footer[data-aurora-in-view]')) {
      if (actual.footerGradient === 'dynamic') list.push('footerGradientQuality');
      list.push('footerGradient');
    }
    if (root.querySelector('header[data-scrolled]')) list.push('headerBlur');
    if (root.querySelector('[data-hero-effect-1][data-in-view]')) list.push('heroGradient');
    if (root.querySelector('[data-decoration-visible]')) list.push('decorations');
    if (root.querySelector('[data-about-active]')) list.push('scrollMotion');
    if (scrollY > 0) list.push('smoothScroll');
    return list;
  }

  function adjust(recover: boolean) {
    const baseline = defaults(tier);
    for (const key of visibleEffects()) {
      if (prefs[key] !== 'auto' || automatic[key] !== actual[key]) continue;
      const levels: readonly string[] = choices[key];
      const i = levels.indexOf(automatic[key]);
      if (recover ? i <= levels.indexOf(baseline[key]) : i >= levels.length - 1) continue;
      Object.assign(automatic, { [key]: levels[i + (recover ? -1 : 1)] });
      lastChange = performance.now();
      remember();
      publish(resolve());
      break;
    }
  }

  // Only schedule short bursts on interaction or when an expensive surface becomes visible.
  function monitor() {
    if (
      phase !== 'ready' ||
      motion.matches ||
      sampling ||
      document.hidden ||
      performance.now() < cooldown
    )
      return;
    sample(500, (times) => {
      const slow = frameStats(times, interval).slow;
      failures = slow ? failures + 1 : 0;
      stable = slow ? 0 : stable + 1;
      if (failures >= 2 || (stable >= 4 && performance.now() - lastChange > 30000)) {
        adjust(!slow);
        failures = stable = 0;
        cooldown = performance.now() + 5000;
      } else {
        cooldown = performance.now() + (slow ? 150 : 1500);
        if (slow) monitorTimer = window.setTimeout(monitor, 200);
      }
    });
  }

  function activate() {
    const token = generation;
    phase = 'activating';
    const groups: Effect[][] = [
      ['heroGradient'],
      ['headerBlur'],
      ['variableFont'],
      ['smoothScroll', 'scrollMotion'],
      ['decorations'],
      ['footerGradientQuality', 'footerGradient'],
    ];
    function step() {
      if (token !== generation) return;
      const target = resolve();
      while (groups.length) {
        const group = groups.shift()!;
        if (group.every((key) => actual[key] === target[key])) continue;
        const next = { ...actual };
        for (const key of group) Object.assign(next, { [key]: target[key] });
        publish(next);
        requestAnimationFrame(step);
        return;
      }
      phase = 'ready';
      publish(target);
      monitorTimer = window.setTimeout(monitor, 400);
    }
    step();
  }

  function start(cached?: string | null) {
    generation++;
    clearTimeout(monitorTimer);
    sampling = false;
    failures = stable = cooldown = 0;
    automatic = defaults(tier);
    const cache = parse(cached);
    const saved = preferences(cache?.automatic);
    const valid =
      cache?.signature === signature &&
      keys.every((key) => saved[key] !== 'auto') &&
      cache?.interval >= 4 &&
      cache.interval <= 17;
    if (valid) {
      automatic = saved as State;
      interval = cache.interval;
    }
    if (motion.matches) {
      phase = 'ready';
      publish({ ...safe });
      return;
    }
    if (valid || tier === 'constrained' || keys.every((key) => prefs[key] !== 'auto')) {
      activate();
      return;
    }
    phase = 'checking';
    publish(resolveEffects(safe, prefs, false, gpu, blur));
    if (document.hidden) return;
    const token = generation;
    // Do not wait indefinitely for rAF in throttled embedded browsers.
    monitorTimer = window.setTimeout(() => {
      if (token !== generation || phase !== 'checking' || document.hidden) return;
      generation++;
      sampling = false;
      automatic = defaults('constrained');
      activate();
    }, 1200);
    sample(320, (times) => {
      clearTimeout(monitorTimer);
      const stats = frameStats(times);
      interval = stats.interval;
      if (stats.slow) automatic = defaults(tier === 'high' ? 'standard' : 'constrained');
      remember();
      activate();
    });
  }

  function save(next: Preferences) {
    const previousHero = prefs.heroGradient;
    prefs = preferences(next);
    if (prefs.heroGradient !== previousHero) gpu = !!navigator.gpu;
    const reset = keys.every((key) => prefs[key] === 'auto');
    try {
      if (reset) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(prefs));
    } catch {
      /* Changes still apply in memory. */
    }
    if (reset) {
      try {
        sessionStorage.removeItem(sessionKey);
      } catch {
        /* Optional cache. */
      }
      gpu = !!navigator.gpu;
      start();
    } else if (phase === 'checking') start();
    else {
      generation++;
      sampling = false;
      activate();
    }
  }

  window.addEventListener('scroll', monitor, { passive: true });
  window.addEventListener('firestone-effect-visible', monitor);
  window.addEventListener('firestone-gpu-failed', () => {
    gpu = false;
    publish({ ...actual, heroGradient: 'static' });
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== storageKey && event.key !== null) return;
    prefs = preferences(parse(event.newValue));
    start();
  });
  motion.addEventListener('change', () => start());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      generation++;
      sampling = false;
    } else if (phase === 'checking') start();
    else if (phase === 'activating') activate();
    else monitor();
  });
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!boot) return;
      const next = boot.detect();
      if (signature === boot.signature) return;
      signature = boot.signature;
      tier = next;
      start();
    }, 300);
  });
  start(boot?.cached);
  return {
    getState: () => ({ ...actual }),
    getDefaults: () => defaults(tier),
    getPreferences: () => ({ ...prefs }),
    getPhase: () => phase,
    getPerformanceTier: () => tier,
    setSettings: save,
    reset: () => save(preferences()),
    apply: () => publish(actual),
  };
}

export function initEffects() {
  window.__firestoneEffects ??= createController();
}
