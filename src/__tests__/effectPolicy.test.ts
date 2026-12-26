import { describe, it, expect } from 'vitest';
import { defaults, preferences, resolveEffects, frameStats, safe } from '../lib/effectPolicy';

describe('visual effects', () => {
  it('preserves legacy choices without pinning new settings', () => {
    const prefs = preferences({
      heroGradient: 'dynamic',
      variableFont: 'off',
      decorations: 'unknown',
    });
    expect(prefs).toMatchObject({
      heroGradient: 'full',
      variableFont: 'off',
      decorations: 'auto',
      headerBlur: 'auto',
    });
    expect(resolveEffects(defaults('standard'), prefs, false, true, true)).toMatchObject({
      heroGradient: 'full',
      headerBlur: 'low',
      variableFont: 'off',
      smoothScroll: 'on',
    });
  });
  it('keeps constrained devices light and respects capability limits', () => {
    const light = defaults('constrained');
    expect(light).toMatchObject({ heroGradient: 'static', headerBlur: 'low', smoothScroll: 'off' });
    const manual = preferences({ heroGradient: 'light', headerBlur: 'high' });
    expect(resolveEffects(light, manual, false, true, true)).toMatchObject({
      headerBlur: 'high',
      heroGradient: 'light',
    });
    expect(resolveEffects(light, manual, false, false, false)).toEqual(light);
    expect(resolveEffects(defaults('high'), manual, true, true, true)).toEqual(safe);
  });
  it('accounts for high refresh displays and sustained stalls', () => {
    const fast = frameStats([8, 8, 8, 9, 8, 8, 8, 8, 9]);
    expect(fast.slow).toBe(false);
    expect(frameStats([8, 8, 17, 8, 17], fast.interval).slow).toBe(true);
    expect(frameStats([33, 33, 33, 33]).slow).toBe(true);
  });
});
