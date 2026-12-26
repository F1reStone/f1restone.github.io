import {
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
const profileKey = 'firestone-effects-v3';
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
  let calibrated = false;
  let timer = 0;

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
  const detected = () => resolveEffects(automatic, preferences(), motion.matches, gpu, blur);

  function rememberProfile() {
    calibrated = true;
    try {
      localStorage.setItem(profileKey, JSON.stringify({ signature, automatic }));
    } catch {
      /* The in-memory profile still works without storage. */
    }
  }

  // Ignore isolated startup hitches. Only repeated slow windows lower a preset.
  function calibrate() {
    const token = generation;
    const valid = () => token === generation && !document.hidden;
    const windows: number[][] = [];
    let times: number[] = [];
    let previous = 0;
    const finish = (persist: boolean) => {
      if (!valid() || phase !== 'checking') return;
      clearTimeout(timer);
      if (windows.filter((w) => frameStats(w).slow).length >= 2)
        automatic = defaults(tier === 'high' ? 'standard' : 'constrained');
      if (persist) rememberProfile();
      else calibrated = true;
      activate();
    };
    const frame = (now: number) => {
      if (!valid() || phase !== 'checking') return;
      if (previous) times.push(now - previous);
      previous = now;
      if (times.length === 10) {
        windows.push(times);
        times = [];
        if (windows.length === 3) {
          finish(true);
          return;
        }
      }
      requestAnimationFrame(frame);
    };
    const begin = () => {
      if (!valid() || phase !== 'checking') return;
      requestAnimationFrame(() => requestAnimationFrame(frame));
    };
    timer = window.setTimeout(() => finish(false), 3200);
    if (document.readyState === 'complete') begin();
    else window.addEventListener('load', begin, { once: true });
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
    }
    step();
  }

  function start(cached?: string | null) {
    generation++;
    clearTimeout(timer);
    if (!calibrated) {
      const cache = parse(cached);
      const state = preferences(cache?.automatic);
      if (cache?.signature === signature && keys.every((k) => state[k] !== 'auto')) {
        automatic = state as State;
        calibrated = true;
      }
    }
    if (motion.matches) {
      phase = 'ready';
      publish({ ...safe });
      return;
    }
    if (!calibrated && tier === 'constrained') rememberProfile();
    if (calibrated || keys.every((k) => prefs[k] !== 'auto')) {
      activate();
      return;
    }
    phase = 'checking';
    publish(resolveEffects(safe, prefs, false, gpu, blur));
    if (!document.hidden) calibrate();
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
    start();
  }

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
      clearTimeout(timer);
    } else if (phase === 'checking') start();
    else if (phase === 'activating') activate();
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
      automatic = defaults(tier);
      calibrated = false;
      start();
    }, 300);
  });
  start(boot?.cached);
  return {
    getState: () => ({ ...actual }),
    getDefaults: detected,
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
