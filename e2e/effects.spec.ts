import { test, expect } from '@playwright/test';

test('automatic effects skip optional modules on touch and keep manual settings independent', async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    reducedMotion: 'no-preference',
  });
  try {
    const resources: string[] = [];
    page.on('request', (req) => resources.push(req.url()));
    await page.goto('http://127.0.0.1:4399/');
    const root = page.locator('html');
    await expect(root).toHaveAttribute('data-effects-phase', 'ready');
    await expect(root).toHaveAttribute('data-effect-header-blur', 'low');
    await expect(page.locator('firestone-hero-effect-1')).toHaveAttribute(
      'data-renderer',
      'fallback'
    );
    expect(resources.filter((url) => /\/(renderer|lenis)\.[^/]+\.js$/.test(url))).toEqual([]);
    await page
      .locator('footer [data-dynamic-effects-trigger]')
      .first()
      .evaluate((el: HTMLElement) => el.click());
    const header = page.locator('[data-effect-setting="headerBlur"]');
    await expect(header.locator('[data-segmented-control]')).toHaveAttribute(
      'data-segmented-value',
      'auto'
    );
    await header.locator('[data-segment-value="high"]').click();
    await page.locator('#dynamic-effects-save').click();
    await expect(root).toHaveAttribute('data-effect-header-blur', 'high');
    await page.reload();
    await expect(root).toHaveAttribute('data-effect-header-blur', 'high');
    await expect(root).toHaveAttribute('data-effect-hero', 'static');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(root).toHaveAttribute('data-effect-header-blur', 'low');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(root).toHaveAttribute('data-effect-header-blur', 'high');
  } finally {
    await page.close();
  }
});
