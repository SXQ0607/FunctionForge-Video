/**
 * @file Pure helpers for external glTF/GLB actors in story3d.
 *
 * Kept dependency-free (no THREE, no DOM) so Node unit tests and browser layers
 * both use the exact same deterministic timing and bone-alias resolution rules.
 *
 * @module functionforge/engine/gltf-util
 */

/**
 * Compute the local time inside an animation clip at global time t.
 * Pure closed-form function of t: safe for out-of-order frame rendering.
 *
 * @param {number} t Global time (seconds).
 * @param {number} segStart Global time when this clip segment started.
 * @param {number} offsetSec Initial offset inside the clip at segStart (seconds).
 * @param {number} rate Playback rate multiplier (1 = original speed).
 * @param {number} duration Clip duration in seconds (>0).
 * @param {'repeat'|'once'} mode Loop mode ('once' clamps at the last frame).
 * @returns {number} Local clip time in [0, duration) for repeat or [0, duration] for once.
 */
export function clipLocalTime(t, segStart = 0, offsetSec = 0, rate = 1, duration = 1, mode = 'repeat') {
  const dur = Math.max(Number(duration) || 0, 1e-4);
  const r = Number.isFinite(Number(rate)) ? Number(rate) : 1;
  const raw = (Number(t) - Number(segStart)) * r + (Number(offsetSec) || 0);
  if (mode === 'once') {
    return Math.min(Math.max(raw, 0), Math.max(0, dur - 1e-4));
  }
  return ((raw % dur) + dur) % dur;
}

/**
 * Resolve an animation clip name against the clips present in a GLB file.
 * Exact match first, then case-insensitive match, then null (caller falls back).
 *
 * @param {string[]} availableNames Clip names in the GLB.
 * @param {string|null|undefined} wanted Desired clip name (or numeric index as string/number).
 * @returns {string|null} Resolved clip name from availableNames, or null.
 */
export function resolveGltfClipName(availableNames, wanted) {
  const names = Array.isArray(availableNames) ? availableNames : [];
  if (!names.length) return null;
  if (wanted === undefined || wanted === null || wanted === '') return names[0];
  if (typeof wanted === 'number' && Number.isInteger(wanted)) {
    return names[wanted] || null;
  }
  const w = String(wanted);
  if (names.includes(w)) return w;
  const low = w.toLowerCase();
  const ci = names.find((n) => String(n).toLowerCase() === low);
  return ci || null;
}

/**
 * Default candidate bone names per friendly mount alias, ordered from most
 * specific hand/palm bone to forearm fallback. Supports Tripo/Mixamo, RobotExpressive,
 * Fox/Khronos and lowercase custom rigs.
 */
export function defaultGltfBoneAliases() {
  return {
    handR: ['RightHand', 'mixamorigRightHand', 'mixamorig:RightHand', 'Palm2.R', 'Palm1.R', 'Palm3.R', 'Hand.R', 'LowerArm.R', 'b_RightHand_08', 'handR', 'hand_r', 'hand.R'],
    handL: ['LeftHand', 'mixamorigLeftHand', 'mixamorig:LeftHand', 'Palm2.L', 'Palm1.L', 'Palm3.L', 'Hand.L', 'LowerArm.L', 'b_LeftHand_011', 'handL', 'hand_l', 'hand.L'],
    head: ['Head', 'mixamorigHead', 'mixamorig:Head', 'b_Head_05', 'head'],
    neck: ['Neck', 'mixamorigNeck', 'b_Neck_04', 'neck'],
    back: ['Spine2', 'Chest', 'mixamorigSpine2', 'mixamorigChest', 'Spine', 'Torso', 'b_Spine02_03'],
    footR: ['Foot.R', 'RightFoot', 'mixamorigRightFoot', 'b_RightFoot01_021', 'footR'],
    footL: ['Foot.L', 'LeftFoot', 'mixamorigLeftFoot', 'b_LeftFoot01_017', 'footL'],
  };
}

/**
 * Find the actual node/bone name in a model that corresponds to a friendly alias.
 * Priority: explicit override name -> candidate list in order. Case-insensitive fallback.
 *
 * @param {string[]} boneNames Available bone/node names.
 * @param {string[]} candidates Candidate names in priority order.
 * @param {string|null} [explicitName] Optional explicit bone name override from manifest.
 * @returns {string|null} Actual matched name from boneNames, or null.
 */
export function resolveBoneAlias(boneNames, candidates, explicitName) {
  const names = Array.isArray(boneNames) ? boneNames : [];
  if (!names.length) return null;
  const squash = (s) => String(s).replace(/[^a-z0-9]/gi, '').toLowerCase();
  const findOne = (wanted) => {
    if (!wanted) return null;
    const w = String(wanted);
    if (names.includes(w)) return w;
    const low = w.toLowerCase();
    const ci = names.find((n) => String(n).toLowerCase() === low);
    if (ci) return ci;
    // GLTFLoader sanitizes node names via PropertyBinding.sanitizeNodeName (drops '.' etc.),
    // e.g. 'Palm2.R' becomes 'Palm2R' — match ignoring separators as a final tier.
    const sq = squash(w);
    if (!sq) return null;
    return names.find((n) => squash(n) === sq) || null;
  };
  const ex = findOne(explicitName);
  if (ex) return ex;
  for (const c of candidates || []) {
    const hit = findOne(c);
    if (hit) return hit;
  }
  return null;
}

/**
 * Pick the active animation segment from an ordered list of [tStart, clipName, offsetSec?].
 *
 * @param {number} t Global time.
 * @param {Array<Array<unknown>>|null} animKeys Rows of [tStart, clipName, localOffsetSec?].
 * @param {object} defaults Fallback { clip, clipStart, offset } when no row matches.
 * @returns {{tStart: number, clip: string, offset: number, rate: number}}
 */
export function activeAnimSegment(t, animKeys, defaults = {}) {
  let seg = {
    tStart: Number(defaults.clipStart) || 0,
    clip: defaults.clip || '',
    offset: Number(defaults.offset) || 0,
    rate: defaults.playbackRate === undefined ? 1 : Number(defaults.playbackRate),
  };
  if (Array.isArray(animKeys)) {
    let bestT0 = -Infinity;
    for (const row of animKeys) {
      if (!Array.isArray(row) || row.length < 2) continue;
      const t0 = Number(row[0]);
      if (!Number.isFinite(t0) || t < t0 || t0 < bestT0) continue;
      bestT0 = t0;
      seg = {
        tStart: t0,
        clip: row[1],
        offset: row.length > 2 && Number.isFinite(Number(row[2])) ? Number(row[2]) : 0,
        rate: row.length > 3 && Number.isFinite(Number(row[3])) ? Number(row[3]) : seg.rate,
      };
    }
  }
  return seg;
}
