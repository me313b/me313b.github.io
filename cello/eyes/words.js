/* The eyes: Nova's words for what the camera sees (UK English, short, no dashes, kind).
   One line per told state; the room shows them big. 'unsure' says nothing. */

const FIX = Object.freeze({
  tall: { slump: 'Sit up tall, like a tree. Eyes up.' },
  cello: { right: 'Lean the cello\u2019s neck over towards your left shoulder.', over: 'Bring the cello up a little straighter.' },
  straight: { up: 'Keep the bow straight, like a train on its track.', down: 'Keep the bow straight, like a train on its track.' },
  bowarm: { tucked: 'Let your bow elbow float away from your side.', under: 'Lift your bow elbow a little, level with your hand.' },
  elbow: { low: 'Lift your left elbow a little, like a wing.' },
  level: { tilt: 'Let both shoulders rest down, nice and level.' },
  feet: { crossed: 'Put both feet flat on the floor, a little apart.', together: 'Put both feet flat on the floor, a little apart.' },
});
const OK = Object.freeze({
  tall: 'Lovely and tall.',
  cello: 'Your cello is just right.',
  straight: 'Nice straight bow.',
  bowarm: 'Good bow arm.',
  elbow: 'Good left elbow.',
  level: 'Lovely relaxed shoulders.',
  feet: 'Good strong feet.',
});

/** The words for a told change ({key, state, why, from}); '' when there is nothing to say. Praise only follows a fix. */
export function wordsFor(change) {
  if (!change) return '';
  if (change.state === 'fix') { const f = FIX[change.key]; return (f && (f[change.why] || Object.values(f)[0])) || ''; }
  if (change.state === 'ok' && change.from === 'fix') return OK[change.key] || '';
  return '';
}

/**
 * For the grown ups, after practice: what the camera could and could not see in a take (or a day), from a pose
 * timeline's summary ({seen: seconds per view, checks}). Plain sentences, never shown to him.
 * @param {{seen: Object<string, number>, checks?: {key, judged}[]}} summary
 * @returns {string[]}
 */
export function cameraSaw(summary) {
  const seen = (summary && summary.seen) || {}, total = Object.values(seen).reduce((a, b) => a + (b || 0), 0), out = [];
  if (!(total > 0)) return ['The camera did not film this.'];
  const share = (v) => (seen[v] || 0) / total, secs = (v) => Math.round(seen[v] || 0);
  if (share('nobody') >= 0.6) return ['Nobody was in view of the camera, so no posture checks were made.'];
  if (share('head') >= 0.6) return ['Only his head was in view, so no posture checks were made.'];
  if (share('side') >= 0.5) out.push('The camera saw him from the side, so only sitting tall was checked.');
  else if (share('angled') >= 0.5) out.push('The camera saw him at an angle, so only sitting tall was checked.');
  else if (share('front') >= 0.5) out.push('The camera saw him well from the front for ' + secs('front') + ' of ' + Math.round(total) + ' seconds.');
  if (share('partly') >= 0.15) out.push('For ' + secs('partly') + ' seconds an arm was out of view, so that arm was not checked then.');
  if (share('head') >= 0.15 && share('head') < 0.6) out.push('For ' + secs('head') + ' seconds only his head was in view.');
  if (share('nobody') >= 0.15 && share('nobody') < 0.6) out.push('For ' + secs('nobody') + ' seconds nobody was in view.');
  return out;
}
