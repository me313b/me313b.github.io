/* The eyes: which way the camera sees him, and so which checks it can make (pure, runs in Node).

   Nobody is ever asked to move the laptop or the camera. Instead every look says what the camera sees, and only
   the checks that are measurable from that view are made:

     front    facing the camera (shoulders square to it)        tall, cello, straight, bowarm, elbow, the bow arm's path,
                                                                shoulders level, feet (when in view), look, home, hand
     angled   turned part way (a chair at an angle)             tall
     side     side on                                           tall ("proud chest": the head forward of his back, the back's
                                                                lean), away (the cello's back from his chest)
     partly   head and shoulders in view, an arm out of it      tall, shoulders level, and the checks whose arm is in view
     head     only his head in view                             nothing
     nobody   nobody in view                                    nothing

   The numbers were set on the family's own pictures (front films 0.02 to 0.46 for the shoulders' depth difference, a
   chair at an angle 0.79 to 0.92, side on 5 to 7); see docs/api/eyes.md section 5. */
import { deg } from './body.js';

export const VIEWS = Object.freeze(['front', 'angled', 'side', 'partly', 'head', 'nobody']);
/** One letter per view, for the timeline. */
export const VIEW_CODE = Object.freeze({ front: 'f', angled: 'a', side: 's', partly: 'p', head: 'h', nobody: 'n' });   // and '?' in a timeline: not looked at

/** Which checks each view can measure, and how sure a check from that view can be at best. */
export const MEASURABLE = Object.freeze({
  front: { tall: 'high', cello: 'medium', straight: 'medium', bowarm: 'medium', elbow: 'low', path: 'medium', level: 'medium', feet: 'low', look: 'low', home: 'low', hand: 'low' },
  angled: { tall: 'medium' },
  side: { tall: 'medium', away: 'low' },
  partly: { tall: 'high', bowarm: 'medium', elbow: 'low', path: 'medium', level: 'medium', look: 'low', home: 'low', hand: 'low' },   // only those whose points are in view
  head: {},
  nobody: {},
});

const inView = (p, edge = 0.01) => !!p && p.v >= 0.6 && p.ix > edge && p.ix < 1 - edge && p.iy > edge && p.iy < 1 - edge;

/**
 * Which way the camera sees him.
 * @param {object|null} b the body (body.js bodyFrom), or null when the model saw nobody
 * @returns {{view: string, can: Object<string, string>, why: string, yaw: number, depth: number}}
 *   can: the checks measurable in this look, each with its best sureness; depth: the shoulders' depth difference over
 *   their width (0 square on); yaw: the nose's offset from between the ears, in ear widths
 */
export function viewOf(b) {
  const none = (view, why) => ({ view, can: {}, why, yaw: 0, depth: 0 });
  if (!b) return none('nobody', 'no body');
  const headIn = inView(b.nose) && (inView(b.lEar, 0) || inView(b.rEar, 0) || b.nose.v >= 0.9);
  const shouldersIn = inView(b.lShoulder) && inView(b.rShoulder);
  if (!headIn && !shouldersIn) return none('nobody', 'nothing clear');
  if (!shouldersIn) return headIn ? none('head', 'shoulders out of view') : none('nobody', 'no head');
  if (!(b.sw > 6)) return none('nobody', 'too small');
  const depth = Math.abs(b.lShoulder.z - b.rShoulder.z) / b.sw;
  const ears = Math.hypot(b.lEar.x - b.rEar.x, b.lEar.y - b.rEar.y) || 1;
  const yaw = ((b.nose.x - (b.lEar.x + b.rEar.x) / 2) * -b.up.y + (b.nose.y - (b.lEar.y + b.rEar.y) / 2) * b.up.x) / ears;
  // an arm right at the picture's edge may be cut: it counts only well inside
  const rArm = inView(b.rElbow, 0.03) && inView(b.rWrist, 0.03), lArm = inView(b.lElbow, 0.03) && inView(b.lWrist, 0.03);
  // head and shoulders with both arms out of the picture (a camera close to his face): the model's depth for the
  // shoulders is not to be trusted then, unless it is plainly side on
  if (!rArm && !lArm && depth < 2) {
    const c = { level: MEASURABLE.partly.level }; if (headIn) { c.tall = MEASURABLE.partly.tall; c.look = MEASURABLE.partly.look; }
    return { view: 'partly', can: c, why: 'arms out of view', yaw, depth };
  }
  let view = 'front';
  const hipsSeen = b.lHip.v >= 0.5 && b.rHip.v >= 0.5, torso = Math.hypot((b.lHip.x + b.rHip.x) / 2 - b.shoulderMid.x, (b.lHip.y + b.rHip.y) / 2 - b.shoulderMid.y);
  if (depth >= 2 || (hipsSeen && torso > 0 && b.sw / torso < 0.4)) view = 'side';
  else if (depth >= 0.65) view = 'angled';   // (his body turned; a head turned on a square body is the look check's, round 6)
  const can = Object.assign({}, MEASURABLE[view]);
  if (view === 'front') {
    if (!rArm || !lArm) {
      view = 'partly'; const c = {};
      if (headIn) { c.tall = MEASURABLE.partly.tall; c.look = MEASURABLE.partly.look; }
      c.level = MEASURABLE.partly.level;
      if (rArm) { c.bowarm = MEASURABLE.partly.bowarm; c.path = MEASURABLE.partly.path; }
      if (lArm) { c.elbow = MEASURABLE.partly.elbow; c.home = MEASURABLE.partly.home; c.hand = MEASURABLE.partly.hand; }
      return { view, can: c, why: (!rArm ? 'bow arm' : 'left arm') + ' out of view', yaw, depth };
    }
  }
  if (!headIn) { delete can.tall; delete can.look; }
  return { view, can, why: '', yaw, depth };
}

/**
 * Sitting tall seen from the side: how far forward of his shoulders his head has gone (degrees between his back's
 * line, hips to shoulders, and the line from his shoulders to his ears; about 0 sitting tall, 50 slumped over).
 * Null when the hips or the ears are not seen.
 */
export function headForward(b) {
  if (!b || !(b.lHip.v >= 0.5 && b.rHip.v >= 0.5) || !(b.lEar.v >= 0.5 || b.rEar.v >= 0.5)) return null;
  const sm = b.shoulderMid, hm = { x: (b.lHip.x + b.rHip.x) / 2, y: (b.lHip.y + b.rHip.y) / 2 };
  const ear = b.lEar.v >= b.rEar.v ? b.lEar : b.rEar;
  const back = deg(Math.atan2(sm.x - hm.x, hm.y - sm.y)), neck = deg(Math.atan2(ear.x - sm.x, sm.y - ear.y));
  // forward is the side his nose is on
  const facing = Math.sign(b.nose.x - ear.x) || 1;
  return (neck - back) * facing;
}

/** Seen from the side: how far his back leans forward of upright (degrees, hips to shoulders; + forward, the way his
    nose points). Null when the hips are not seen. */
export function backLean(b) {
  if (!b || !(b.lHip.v >= 0.5 && b.rHip.v >= 0.5)) return null;
  const sm = b.shoulderMid, hm = { x: (b.lHip.x + b.rHip.x) / 2, y: (b.lHip.y + b.rHip.y) / 2 };
  const ear = b.lEar.v >= b.rEar.v ? b.lEar : b.rEar, facing = Math.sign(b.nose.x - ear.x) || 1;
  return deg(Math.atan2((sm.x - hm.x) * facing, hm.y - sm.y));
}
