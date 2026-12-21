/* The eyes: Nova's words for what the camera sees (UK English, short, no dashes, kind).
   One line per told state; the room shows them big. 'unsure' says nothing. */

const FIX = Object.freeze({
  tall: { slump: 'Sit up tall, like a tree. Eyes up.' },
  cello: { right: 'Lean the cello\u2019s neck over towards your left shoulder.', over: 'Bring the cello up a little straighter.' },
  straight: { up: 'Keep the bow straight, like a train on its track.', down: 'Keep the bow straight, like a train on its track.' },
  bowarm: { tucked: 'Let your bow elbow float away from your side.', under: 'Lift your bow elbow a little, level with your hand.' },
  elbow: { low: 'Lift your left elbow a little, like a wing.' },
});
const OK = Object.freeze({
  tall: 'Lovely and tall.',
  cello: 'Your cello is just right.',
  straight: 'Nice straight bow.',
  bowarm: 'Good bow arm.',
  elbow: 'Good left elbow.',
});

/** The words for a told change ({key, state, why, from}); '' when there is nothing to say. Praise only follows a fix. */
export function wordsFor(change) {
  if (!change) return '';
  if (change.state === 'fix') { const f = FIX[change.key]; return (f && (f[change.why] || Object.values(f)[0])) || ''; }
  if (change.state === 'ok' && change.from === 'fix') return OK[change.key] || '';
  return '';
}

/** What to do when the picture is not good enough (for onStatus), by framing()'s why. */
export const VIEW_WORDS = Object.freeze({
  nobody: 'I cannot see you yet. Sit in front of the camera with your cello.',
  cut: 'Move back a little so I can see your head and both arms.',
  far: 'Come a little closer to the camera.',
  near: 'Move back a little so I can see all of you.',
  side: 'Turn to face the camera, the way you sit to play.',
  dark: 'It is a bit dark. More light on you helps me see.',
});
