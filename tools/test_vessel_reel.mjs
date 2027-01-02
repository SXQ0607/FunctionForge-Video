/**
 * @file Unit tests for tools/vessel_reel.mjs (weak-model-friendly vessel reel generator).
 */
import assert from 'node:assert/strict';
import { buildVesselManifest, sanitizeShortLine, resolveModelEntry, parseModelsFromText } from './vessel_reel.mjs';
import { validateManifest } from './manifest.mjs';

let passed = 0;
function test(name, fn) {
  fn();
  passed += 1;
  console.log('  ok - ' + name);
}

test('sanitizeShortLine trims verbose text to short phrases at punctuation', () => {
  assert.equal(sanitizeShortLine('折沿起弦，弯月耳包浆特别好看而且工艺很复杂', 10), '折沿起弦');
  assert.equal(sanitizeShortLine('短短一句', 10), '短短一句');
  assert.ok(sanitizeShortLine('', 10).length > 0);
  assert.ok(sanitizeShortLine('一二三四五六七八九十十一十二十三', 10).length <= 10);
});

test('Chinese and fuzzy model names resolve to official templates', () => {
  const a = resolveModelEntry('鬲炉');
  assert.equal(a.key, 'li_censer');
  const b = resolveModelEntry('龙泉粉青簋炉');
  assert.equal(b.key, 'gui_censer');
  const c = resolveModelEntry('胆瓶');
  assert.equal(c.key, 'dan_ping');
  const d = resolveModelEntry('完全不存在的怪名字xyz');
  assert.equal(d.key, 'li_censer'); // safe fallback, never throws
});

test('parseModelsFromText extracts ordered unique model keys from prompt', () => {
  const found = parseModelsFromText('帮我做一条鬲炉、粉青簋炉、哥窑胆瓶和香奁的短片');
  assert.ok(found.includes('li_censer'));
  assert.ok(found.includes('gui_censer'));
  assert.ok(found.includes('dan_ping'));
  assert.ok(found.includes('xiang_lian'));
});

test('buildVesselManifest passes official validateManifest for 1, 3, and hostile inputs', () => {
  const cases = [
    { models: ['li_censer'], outDir: 'codefilm/_unit_vr1' },
    { models: ['li_censer', '粉青簋炉', '胆瓶'], title: '宋器三境', outDir: 'codefilm/_unit_vr3' },
    {
      items: [
        { model: 'li_censer', caption: '超长啰嗦标题带很多形容词和没有意义的解释性说明文字超过限制', voiceLine: '这是一段特别特别长完全没有必要而且会导致语速飞快的旁白句子超过十五个字' },
        { model: 'dan_ping' },
      ],
      outDir: 'codefilm/_unit_vr_dirty',
    },
  ];
  for (const c of cases) {
    const { manifest, duration } = buildVesselManifest(c);
    assert.equal(manifest.audio.voice, 'tools/tts_voiceover.py');
    assert.equal(manifest.audio.ttsRate, 5);
    assert.equal(manifest.layers[0].type, 'story3d');
    const hud = manifest.layers.find((l) => l.type === 'hud');
    assert.equal(hud.params.topBar, false);
    assert.equal(hud.params.wordReveal, false);
    // Windows never overlap
    const actors = manifest.layers[0].params.gltfActors;
    for (let i = 0; i < actors.length - 1; i += 1) {
      assert.ok(actors[i].windows[0][1] < actors[i + 1].windows[0][0], 'windows overlap');
    }
    // All cues short and calm
    for (const cue of manifest.timeline.cues) {
      assert.ok(cue.text.length <= 13, 'cue too long: ' + cue.text);
    }
    const sumDur = Number(manifest.shots.reduce((n, s) => n + s.dur, 0).toFixed(3));
    assert.ok(Math.abs(duration - sumDur) < 1e-6, duration + ' vs ' + sumDur);
    const v = validateManifest(manifest);
    assert.deepEqual(v.errors || [], [], 'validateManifest errors: ' + JSON.stringify(v.errors));
  }
});

console.log('PASS test_vessel_reel.mjs (' + passed + ' tests)');
