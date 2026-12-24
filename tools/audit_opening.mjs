  /**
   * @file Audit the opening three seconds of the IP film against a retention playbook.
   *
   * The playbook is the twelve hooks grouped as 画面 / 声音 / 心理. Some hooks
   * can be decided from the shot table alone, so the tool decides them and
   * prints the evidence; the rest stay human judgements with the criterion
   * spelled out, because a script cannot prove what an edit does to a viewer.
   *
   * Usage: node tools/audit_opening.mjs [projectRoot]
   * Exit code 0 when every script-decidable hook passes, 1 otherwise.
   */

import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/** Seconds of the opening that the audit covers. */
const WINDOW = 3;

/** Hooks that the shot table can decide, and how. */
const HOOKS = [
  { group: '画面', name: '首帧封面', criterion: '第 0 帧就成立：主体、标题、卖点都在画面里。' },
  { group: '画面', name: '动作切入', criterion: '第一帧就有动作或运镜，不要从静止开场。', auto: 'motion' },
  { group: '画面', name: '遮挡转场', criterion: '用前景挡一下再换镜，切点不生硬。' },
  { group: '画面', name: '定格标注', criterion: '关键信息那一帧停住并加标注。' },
  { group: '声音', name: '声音先行', criterion: '声音早于画面或与画面同刻进，先立住注意力。' },
  { group: '声音', name: '鼓点卡切', criterion: '卡鼓点切镜头，节奏压住前 3 秒。', auto: 'cuts' },
  { group: '声音', name: '原声开场', criterion: '用环境声或现场原声开场，别让配乐盖住。' },
  { group: '声音', name: '删除气口', criterion: '剪掉开头的空白、犹豫和呼吸停顿。' },
  { group: '心理', name: '点名观众', criterion: '第一句直接对观众说话（你/咱/大家）。', auto: 'address' },
  { group: '心理', name: '说设一半', criterion: '留半句钩子，把话说完放到中段。' },
  { group: '心理', name: '进度承诺', criterion: '承诺一个结构（几种/几期/清单），让人愿意等。' },
  { group: '心理', name: '评论开场', criterion: '用一个真问题开场，诱发评论。', auto: 'question' },
];

/**
 * Total length of a camera path in world units.
 * @param {number[][]} path Camera keyframes.
 * @returns {number} Path length.
 */
function pathLength(path) {
  let total = 0;
  for (let index = 1; index < path.length; index += 1) {
    const a = path[index - 1];
    const b = path[index];
    total += Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
  }
  return total;
}

/**
 * Load the film table from the project source.
 * @param {string} projectRoot Absolute project root.
 * @returns {Promise<any[]>} The film shots.
 */
async function loadFilm(projectRoot) {
  const dataFile = path.join(projectRoot, 'src', 'data.js');
  const module = await import(pathToFileURL(dataFile).href);
  if (!Array.isArray(module.FILM) || module.FILM.length === 0) {
    throw new Error('the shot table FILM is empty');
  }
  return module.FILM;
}

/**
 * Decide the hooks that the script can answer, with the evidence used.
 * @param {any[]} film The film shots.
 * @returns {Map<string, {verdict: string, detail: string}>} Decisions by hook name.
 */
function decide(film) {
  const decisions = new Map();
  const first = film[0];
  const line = first.segs && first.segs[0] ? first.segs[0][1] : '';
  const start = first.segs && first.segs[0] ? first.segs[0][0] : 0;

  const motion = pathLength(first.cam || []);
  decisions.set('动作切入', motion > 0.05
    ? { verdict: 'PASS', detail: '首帧已经在走位，运镜路径 ' + motion.toFixed(2) + ' 米' }
    : { verdict: 'FAIL', detail: '首镜相机是静止的' });

  let cuts = 0;
  let elapsed = 0;
  for (const shot of film) {
    if (elapsed >= WINDOW) break;
    elapsed += shot.dur;
    cuts += 1;
  }
  decisions.set('鼓点卡切', null);

  const addressed = /[你您咱大家各位]/u.test(line);
  decisions.set('点名观众', addressed
    ? { verdict: 'PASS', detail: '首句有第二人称：' + line }
    : { verdict: 'FAIL', detail: '首句没有第二人称：' + line });

  const asked = /[?？]/u.test(line);
  decisions.set('评论开场', asked
    ? { verdict: 'PASS', detail: '首句是问句' }
    : { verdict: 'FAIL', detail: '首句不是问句，收不到评论钩子' });

  decisions.set('__cuts', cuts);
  decisions.set('__line', line);
  decisions.set('__start', start);
  decisions.set('__motion', motion);
  return decisions;
}

/**
 * Entry point: print the opening audit.
 * @returns {Promise<void>
 */
async function main() {
  const here = path.dirname(fileURLToPath(import.meta.url));
  const fallback = path.join(here, '..', '爵士恏猫_虚拟世界_v0.1');
  const root = path.resolve(process.argv[2] || fallback);
  let film;
  try {
    film = await loadFilm(root);
  } catch (error) {
    console.error('cannot read the shot table: ' + error.message);
    process.exitCode = 1;
    return;
  }
  const decisions = decide(film);
  const first = film[0];
  const line = decisions.get('__line');
  const start = decisions.get('__start');
  const cuts = decisions.get('__cuts');

  console.log('开头三秒体检  <-  ' + path.join('src', 'data.js'));
  console.log('首镜: ' + first.name + '  0.00-' + first.dur.toFixed(1) + 's');
  console.log('首句: 「' + line + '」  ' + line.length + ' 字  ' + start.toFixed(1) + 's 起');
  console.log('前 ' + WINDOW + ' 秒镜头数: ' + cuts + '   首帧运镜: '
    + decisions.get('__motion').toFixed(2) + ' 米');
  console.log('');

  const auto = [];
  const manual = [];
  for (const hook of HOOKS) {
    if (!hook.auto) {
      manual.push(hook);
      continue;
    }
    if (hook.name === '鼓点卡切') {
      manual.push(hook);
      continue;
    }
    auto.push(hook);
  }

  console.log('脚本可判定');
  let failed = 0;
  for (const hook of auto) {
    const result = decisions.get(hook.name);
    if (result.verdict === 'FAIL') failed += 1;
    console.log('  ' + result.verdict.padEnd(5) + ' ' + hook.group + '·' + hook.name
      + '    ' + result.detail);
  }
  console.log('');
  console.log('需人工判定（脚本判不了的部分）');
  for (const hook of manual) {
    const extra = hook.name === '鼓点卡切'
      ? '  证据: 前 ' + WINDOW + ' 秒 ' + cuts + ' 个镜头'
      : '';
    console.log('  □ ' + hook.group + '·' + hook.name.padEnd(5) + hook.criterion + extra);
  }
  console.log('');
  console.log(failed === 0
    ? '脚本可判定的钩子全部通过'
    : failed + ' 个脚本可判定的钩子未通过');
  if (failed > 0) process.exitCode = 1;
}

main();
