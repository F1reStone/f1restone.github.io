// Ordered settings are shared by the dialog, migration and runtime controller.
export const choices = {
  heroGradient: ['full', 'balanced', 'light', 'static'],
  headerBlur: ['high', 'low'],
  variableFont: ['on', 'off'],
  smoothScroll: ['on', 'off'],
  scrollMotion: ['full', 'simple', 'off'],
  decorations: ['full', 'light', 'off'],
  footerGradientQuality: ['high', 'low'],
  footerGradient: ['dynamic', 'static'],
} as const;
export type Effect = keyof typeof choices;
export type State = { -readonly [K in Effect]: (typeof choices)[K][number] };
export type Preferences = { [K in Effect]: State[K] | 'auto' };
export const keys = Object.keys(choices) as Effect[];
export type Tier = 'constrained' | 'standard' | 'high';

export function preferences(value?: unknown): Preferences {
  const source = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  return Object.fromEntries(
    keys.map((key) => {
      const raw = source[key];
      const v = key === 'heroGradient' && raw === 'dynamic' ? 'full' : raw;
      return [
        key,
        typeof v === 'string' && (choices[key] as readonly string[]).includes(v) ? v : 'auto',
      ];
    })
  ) as Preferences;
}

export const safe: State = {
  heroGradient: 'static',
  headerBlur: 'low',
  variableFont: 'off',
  smoothScroll: 'off',
  scrollMotion: 'off',
  decorations: 'off',
  footerGradientQuality: 'low',
  footerGradient: 'static',
};

export function defaults(tier: Tier): State {
  if (tier === 'constrained') return { ...safe, scrollMotion: 'simple', decorations: 'light' };
  const high = tier === 'high';
  return {
    heroGradient: high ? 'full' : 'balanced',
    headerBlur: high ? 'high' : 'low',
    variableFont: 'on',
    smoothScroll: 'on',
    scrollMotion: 'full',
    decorations: 'full',
    footerGradientQuality: high ? 'high' : 'low',
    footerGradient: 'dynamic',
  };
}

export function resolveEffects(
  auto: State,
  prefs: Preferences,
  reduce: boolean,
  gpu: boolean,
  blur: boolean
): State {
  if (reduce) return { ...safe };
  const state = { ...auto };
  for (const key of keys) if (prefs[key] !== 'auto') Object.assign(state, { [key]: prefs[key] });
  if (!gpu) state.heroGradient = 'static';
  if (!blur) state.headerBlur = 'low';
  return state;
}

// Use a fast percentile so a few stalls cannot redefine the refresh budget.
export function frameStats(samples: number[], budget?: number) {
  const sorted = [...samples].sort((a, b) => a - b);
  const interval =
    budget ?? Math.max(4, Math.min(1000 / 60, sorted[Math.floor(sorted.length / 5)] ?? 16.67));
  const late = samples.filter((ms) => ms > interval * 1.65).length;
  return { interval, slow: late > samples.length * 0.2 || samples.some((ms) => ms > 120) };
}
