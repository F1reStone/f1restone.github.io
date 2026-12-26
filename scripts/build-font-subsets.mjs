/* eslint-disable no-console -- build progress is intentionally printed. */
/**
 * Builds the self-hosted Source Han Sans CN web font from the master file.
 *
 * Two strategies are supported:
 * - minimal: extract only the characters used by the site into one compact face.
 * - full: split the complete font into unicode-range chunks for arbitrary text.
 *
 * The default is `full`. Override it per build with `--mode=minimal|full` or
 * `FONT_SUBSET_MODE`; the CLI flag wins over the environment variable.
 * Both modes write the same `font.css` contract and a small `manifest.json`, so
 * the layout and styles do not need mode-specific branches.
 */
import fs from 'node:fs';
import path from 'node:path';
import { openSync } from 'fontkit';
import { fontSplit } from 'cn-font-split';

const root = path.resolve(import.meta.dirname, '..');
const sourceFont = path.join(root, 'src/assets/fonts/source-han-sans-cn-variable.woff2');
const outDir = path.join(root, 'public/fonts/source-han-sans-cn');
const cssOut = path.join(outDir, 'font.css');
const manifestOut = path.join(outDir, 'manifest.json');
const family = 'Source Han Sans CN Variable';

/**
 * The persistent default. `pnpm fonts:build` uses this unless a CLI flag or
 * environment override is present.
 */
const defaultMode = 'full';

function readMode() {
  const cliMode = process.argv
    .slice(2)
    .find((argument) => argument.startsWith('--mode='))
    ?.slice('--mode='.length);
  const rawMode = cliMode ?? process.env.FONT_SUBSET_MODE ?? defaultMode;
  const selectedMode = rawMode.trim().toLowerCase();

  if (selectedMode !== 'minimal' && selectedMode !== 'full') {
    throw new Error(`Unknown font subset mode "${rawMode}". Use "minimal" or "full".`);
  }

  return selectedMode;
}

const mode = readMode();
const isFull = mode === 'full';

if (!fs.existsSync(sourceFont)) {
  throw new Error(
    `Missing font source: ${path.relative(root, sourceFont)}. ` +
      'Place the Source Han Sans CN variable WOFF2 at this path before building.'
  );
}

const textExtensions = new Set([
  '.astro',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.json',
  '.md',
  '.mdx',
  '.css',
  '.yaml',
  '.yml',
  '.txt',
]);

/**
 * Collect the CJK and CJK-punctuation code points that can appear in rendered
 * copy. Latin text keeps its existing display font, so it does not need a
 * chunk here. A new character outside this set falls back to the platform
 * font until the script is run again (predev/prebuild do that automatically).
 */
function collectCharacters() {
  const characters = new Set();
  const isCjk = (cp) =>
    (cp >= 0x2e80 && cp <= 0x9fff) ||
    (cp >= 0xf900 && cp <= 0xfaff) ||
    (cp >= 0xfe30 && cp <= 0xfe4f) ||
    (cp >= 0xff00 && cp <= 0xffef) ||
    (cp >= 0x3000 && cp <= 0x303f) ||
    (cp >= 0x3040 && cp <= 0x30ff) ||
    [
      0x00b7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201c, 0x201d, 0x2026, 0x2027, 0x203c, 0x2047,
      0x22ef,
    ].includes(cp);

  function walk(directory) {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        walk(fullPath);
      } else if (textExtensions.has(path.extname(entry.name))) {
        for (const character of fs.readFileSync(fullPath, 'utf8')) {
          const cp = character.codePointAt(0);
          if (cp && isCjk(cp)) characters.add(cp);
        }
      }
    }
  }

  walk(path.join(root, 'src'));
  return [...characters].sort((a, b) => a - b);
}

const characters = isFull ? null : collectCharacters();
if (!isFull && characters.length === 0) {
  throw new Error('No CJK characters found in src; refusing to build an empty font subset.');
}

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

// Stable seed from the shared chrome and landing page. Other glyphs remain demand-loaded.
const core =
  '官方网站火石跳过并转到主要内容项目博客关于输入键字以开始在上搜索。跟随系统当前为浅色模式（）深导航社交媒体我探的与作品基打造个人，视觉和互验第一优先级虚幻引擎由维护现代分支致力通高性能屏幕空间反射捕获传等技术来替换销极大光照解决案查看更多位兴趣使然豪华版《战地风云》预购冤种业余设计师、发者创美选手奇袭特勤干员赛朋克边境首进步了推荐文章全新阅读时钟端平面放权重国领工智所有燧法律信息隐私政策动态效果服务状简中用您提供化析访问情况改善继续本即表示同意们如何接受部仅必自定义择允许类型禁可会影响功终启正常运行这些无被收集匿名数据帮助营相广告活不偏好记住置例语言或保存调整默认根备合适；限制储刷后丢失流渐变展静建议页脚质量低闭悬停点击增日韩户核浏览器滑滚让鼠标轮触控板势顺移恢复背景模糊联饰简轻均衡完整当前：打字';
const common = [...new Set(Array.from(core, (char) => char.codePointAt(0)))].sort((a, b) => a - b);

// Group site characters ahead of the long tail without dropping the master cmap.
function fullSubsets() {
  const remaining = new Set(openSync(sourceFont).characterSet);
  const take = (points) => points.filter((point) => remaining.delete(point));
  const groups = [take(common)];
  for (const points of [take(collectCharacters()), [...remaining]]) {
    for (let i = 0; i < points.length; i += 160) groups.push(points.slice(i, i + 160));
  }
  return groups;
}

await fontSplit({
  input: fs.readFileSync(sourceFont),
  outDir,
  // Minimal keeps only the scanned characters in one request. Full keeps the
  // complete font and lets cn-font-split create unicode-range chunks, so the
  // browser can fetch the ranges required by arbitrary text on demand.
  ...(isFull
    ? {
        subsets: fullSubsets(),
        autoSubset: false,
        languageAreas: false,
        subsetRemainChars: false,
      }
    : {
        subsets: [characters],
        subsetRemainChars: false,
        autoSubset: false,
        languageAreas: false,
      }),
  fontFeature: true,
  renameOutputFont: '[hash:8].[ext]',
  testHtml: false,
  reporter: false,
  silent: true,
  css: {
    fontFamily: family,
    fontWeight: '250 900',
    fontStyle: 'normal',
    fontDisplay: 'swap',
    localFamily: [family, 'Source Han Sans CN VF'],
    compress: true,
  },
});

// This stylesheet is linked asynchronously from BaseLayout. It must therefore
// stay in public/, with root-absolute chunk URLs, instead of being bundled into
// the render-blocking global CSS.
const generatedCssPath = path.join(outDir, 'result.css');
let css = fs.readFileSync(generatedCssPath, 'utf8');
css = css.replace(/url\((['"]?)\.\/([^'")]+\.woff2)\1\)/g, 'url("/fonts/source-han-sans-cn/$2")');
// Verify the generated declarations against the master, including supplementary characters.
if (isFull) {
  const missing = new Set(openSync(sourceFont).characterSet);
  for (const [, range] of css.matchAll(/unicode-range:([^;}]+)/gi)) {
    for (const [, start, end] of range.matchAll(/U\+([0-9A-F]+)(?:-([0-9A-F]+))?/gi)) {
      const last = parseInt(end ?? start, 16);
      for (let cp = parseInt(start, 16); cp <= last; cp++) missing.delete(cp);
    }
  }
  if (missing.size) throw new Error(`Full font CSS misses ${missing.size} code points`);
}
fs.writeFileSync(cssOut, css);
fs.rmSync(generatedCssPath, { force: true });
fs.rmSync(path.join(outDir, 'index.proto'), { force: true });

const chunks = fs
  .readdirSync(outDir)
  .filter((file) => file.endsWith('.woff2'))
  .sort();
const totalBytes = chunks.reduce((sum, file) => sum + fs.statSync(path.join(outDir, file)).size, 0);
const preload =
  mode === 'minimal' && chunks.length === 1 ? `/fonts/source-han-sans-cn/${chunks[0]}` : null;

// BaseLayout reads this manifest at build time. Minimal preloads its single
// face at low priority; full mode deliberately skips preload because many
// unicode-range chunks are fetched on demand instead.
fs.writeFileSync(
  manifestOut,
  JSON.stringify(
    {
      mode,
      family,
      chunks: chunks.length,
      totalBytes,
      characters: characters?.length ?? null,
      preload,
    },
    null,
    2
  ) + '\n'
);

const size =
  totalBytes >= 1024 * 1024
    ? `${(totalBytes / 1024 / 1024).toFixed(2)} MiB`
    : `${(totalBytes / 1024).toFixed(0)} KiB`;
console.log(
  `[fonts] mode=${mode}: ${chunks.length} Source Han Sans CN chunk${chunks.length === 1 ? '' : 's'} ` +
    `(${size})` +
    (characters ? ` for ${characters.length} characters` : '') +
    (preload ? `; low-priority preload ${preload}` : '; preload disabled')
);

// The splitter's native FFI teardown can crash after all files are written on
// some Node/Windows builds. Exit explicitly once the generated assets are on
// disk so a successful split is not reported as a failed build step.
process.exit(0);
