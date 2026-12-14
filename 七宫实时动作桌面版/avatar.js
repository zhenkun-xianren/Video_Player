import {
  actions, actionPoses, armDefaults, depthChannels, faces, footChannels, hands,
  phrasing, poses, speechMotions, waveTiming,
} from "./actions.js";

const channels = ["lean", "nod", "roll", "side", "bounce", "far", "arm", "wrist", "camera", "blink"];
const faceStart = channels.length;
const stanceStart = faceStart + faces.length;
const footStart = stanceStart + 3;
const depthStart = footStart + footChannels.length;
const angleStart = depthStart + depthChannels.length;
const handStart = angleStart + 6;
const radians = degrees => degrees * Math.PI / 180;
const limit = (value, bound) => Math.max(-bound, Math.min(bound, value));
const signedAngle = degrees => ((degrees + 180) % 360 + 360) % 360 - 180;
const localAngles = ([upper, lower, palm]) =>
  [upper, signedAngle(lower - upper), signedAngle(palm - lower)];
const neutralLegs = [
  [[196, 386], [188, 475], [192, 607]],
  [[264, 386], [265, 478], [280, 606]],
];
const armChannels = ["leftUpper", "leftLower", "leftHand", "rightUpper", "rightLower", "rightHand"];
const phrasingIndexes = {
  hip: stanceStart, torso: stanceStart + 1, drop: stanceStart + 2,
  ...Object.fromEntries(footChannels.map((name, index) => [name, footStart + index])),
  ...Object.fromEntries(depthChannels.map((name, index) => [name, depthStart + index])),
};
const frameForPose = ({ left, right, stance }) => [
  ...stance, ...footChannels.map(() => 0), ...depthChannels.map(() => 0),
  ...localAngles(left), ...localAngles(right),
  ...hands.map(shape => Number(shape === left[3])), ...hands.map(shape => Number(shape === right[3])),
];
const neutralRig = frameForPose(poses.rest);
const zeroPose = () => [...channels.map(() => 0), ...faces.map(() => 0), ...neutralRig];
const smooth = value => {
  const t = Math.max(0, Math.min(1, value));
  return t * t * (3 - 2 * t);
};
const between = (a, b, t) => a + (b - a) * t;
const jointSpeeds = [270, 300, 330];
const jointResponses = [32, 27, 23];
const targetFps = 30;
const frameInterval = 1000 / targetFps;
const handProportion = 1.15;
const maxPalmScale = 1.40;
const handLengths = [32, 34, 23, 32, 30, 31];
const faceAtlasOrder = ["neutral", "smile", "delight", "thought", "round", "surprise", "blink", "comfort"];
const faceAtlasRows = faces.map(face => faceAtlasOrder.indexOf(face));
const roundFace = faces.indexOf("round");
const blinkFace = faces.indexOf("blink");
const delightFace = faces.indexOf("delight");
function mixPose(a, b, t, offset = 0) {
  return a.map((value, index) => {
    const channel = index + offset;
    const shoulder = channel >= angleStart && channel < handStart && (channel - angleStart) % 3 === 0;
    return shoulder ? value + signedAngle(b[index] - value) * t : between(value, b[index], t);
  });
}

function trackValue(track, time, fallback = 0, flight = false) {
  if (!track) return fallback;
  if (time <= track[0][0]) return track[0][1];
  for (let index = 1; index < track.length; index++) {
    const [end, value] = track[index];
    if (time <= end) {
      const [start, previous] = track[index - 1];
      const phase = (time - start) / (end - start);
      const ease = flight && previous !== value ?
        (previous < value ? 1 - (1 - phase) ** 2 : phase ** 2) : smooth(phase);
      return between(previous, value, ease);
    }
  }
  return track.at(-1)[1];
}

function guideEarToSpeech(pose, from, to, elapsed, action) {
  const listening = action === "listen";
  const phase = elapsed / (listening ? .75 : .81);
  if (phase >= 1) return;
  const shoulder = angleStart + 3;
  const turn = signedAngle(to[shoulder] - from[shoulder]);
  const weight = listening ? smooth((turn - 57) / 47) : smooth((from[shoulder] - 55) / 45);
  if (weight === 0) return;
  // Fold the elbow near the ribs on the way to or from the ear.
  const tucked = localAngles(listening ? [-20, 92, 129] : [78, 207, 225]);
  const halfway = localAngles(listening ? [17, 156, 184] : [-3, 146, 160]);
  for (let joint = 0; joint < 3; joint++) {
    const index = shoulder + joint;
    const destination = joint === 0 ? from[index] + turn : to[index];
    const path = [[0, from[index]], [.29, tucked[joint]], [.56, halfway[joint]], [1, destination]];
    const aimed = trackValue(path, phase);
    const difference = aimed - pose[index];
    pose[index] += weight * (joint === 0 ? signedAngle(difference) : difference);
  }
}

function phraseWave(target, armOffsets, time, { side, begin, end, cycles, degrees }) {
  const duration = end - begin;
  const direction = side === "left" ? 1 : -1;
  const joint = side === "left" ? 0 : 3;
  const swing = delay => {
    const t = time - delay;
    const weight = smooth((t - begin) / .12) * smooth((end - t) / .15);
    return weight * Math.sin(2 * Math.PI * cycles * (t - begin) / duration);
  };
  armOffsets[joint] += direction * degrees * .23 * swing(-.045);
  armOffsets[joint + 1] += direction * degrees * swing(0);
  armOffsets[joint + 2] += direction * degrees * .88 * swing(.055);
  target[phrasingIndexes.torso] -= direction * degrees * .041 * swing(.033);
  target[channels.indexOf("roll")] += direction * degrees * .047 * swing(.12);
}

function poseFor(name, time, base = zeroPose(), action = actions[name]) {
  const offset = action.loop ? time % action.duration : time;
  const pose = channels.map((key, index) => trackValue(action.tracks[key], offset, base[index]));
  const strength = trackValue(action.tracks.face, offset, action.strength);
  const emotion = action.face === "neutral" ?
    base.slice(faceStart, stanceStart) : faces.map(face => face === action.face ? strength : 0);
  const goal = action.pose ?? poses[actionPoses[name]];
  const baselineRig = base.slice(stanceStart);
  let amount = 1;
  if (!action.loop && action.tracks.arm) {
    amount = Math.min(1, trackValue(action.tracks.arm, offset) * 1.31);
  }
  const rig = !action.loop && goal === poses.rest ? baselineRig :
    mixPose(baselineRig, frameForPose(goal), amount, stanceStart);
  const target = pose.concat(emotion, rig);
  const choreography = action.phrasing ?? phrasing[name];
  if (!choreography) return target;
  const armOffsets = armChannels.map(() => 0);
  for (const [channel, track] of Object.entries(choreography)) {
    const value = trackValue(track, channel === "camera" && action.loop ? time : offset, 0, channel === "hop");
    const armIndex = armChannels.indexOf(channel);
    if (channel === "camera") target[channels.indexOf("camera")] = value;
    else if (armIndex >= 0) armOffsets[armIndex] = value;
    else target[phrasingIndexes[channel]] += value;
  }
  const wave = action.wave ?? waveTiming[name];
  if (wave) phraseWave(target, armOffsets, offset, wave);
  // The authored tracks use screen angles. Convert their offsets before applying them to the joints.
  const offsets = [...localAngles(armOffsets), ...localAngles(armOffsets.slice(3))];
  offsets.forEach((value, index) => { target[angleStart + index] += value; });
  return target;
}

const vertex = `#version 300 es
precision highp float;
uniform vec4 motion;
uniform vec4 detail;
uniform vec4 view;
uniform vec4 hips;
uniform vec4 shoulders;
uniform vec4 follow;
uniform vec2 leftLeg[3];
uniform vec2 rightLeg[3];
uniform vec4 soleShape;
uniform vec2 depth;
out vec2 portraitPoint;
${neutralLegs.map((leg, side) => leg.map((point, index) =>
  "const vec2 " + ["hip", "knee", "ankle"][index] + (side ? "R" : "L") +
  " = vec2(" + point.map(value => value.toFixed(1)).join(",") + ");",
).join("\n")).join("\n")}
float gaussian(float x) { return exp(-x*x); }
vec2 spin(vec2 p, float r) {
    float c=cos(r), s=sin(r);
    return vec2(p.x*c-p.y*s,p.x*s+p.y*c);
}
vec2 bone(vec2 p,vec2 sourceA,vec2 sourceB,vec2 posedA,vec2 posedB) {
    vec2 sourceAxis=sourceB-sourceA;
    vec2 n=normalize(sourceAxis);
    vec2 d=p-sourceA;
    float t=dot(d,sourceAxis)/dot(sourceAxis,sourceAxis);
    float width=dot(d,vec2(n.y,-n.x));
    vec2 aimed=normalize(posedB-posedA);
    return mix(posedA,posedB,t)+width*vec2(aimed.y,-aimed.x)-p;
}
vec2 leg(vec2 p,vec2 h,vec2 k,vec2 a,const vec2 posed[3],float shoeAngle,float shoeSize) {
    vec2 thigh=bone(p,h,k,posed[0],posed[1]);
    vec2 calf=bone(p,k,a,posed[1],posed[2]);
    vec2 shoe=posed[2]+shoeSize*spin(p-a,shoeAngle)-p;
    float kneeMix=smoothstep(k.y-22.,k.y+22.,p.y);
    return mix(mix(thigh,calf,kneeMix),shoe,smoothstep(a.y-15.,a.y+4.,p.y));
}
vec2 displacement(vec2 p) {
    float lean=motion.x, nod=motion.y, roll=motion.z, side=motion.w;
    float bounce=detail.x, farArm=detail.y;
    // Spread the edge weights so a lateral reach cannot fold the screen mesh.
    float center=smoothstep(-79.,97.,p.x)*(1.-smoothstep(384.,560.,p.x));
    float upper=gaussian((p.y-218.)/102.);
    float waist=gaussian((p.y-359.)/84.);
    vec2 trunk=p-vec2(233.,386.);
    float spine=1.-smoothstep(277.,405.,p.y);
    vec2 d=hips.xy+(spin(trunk,hips.z*spine+hips.w*(1.-spine))-trunk);
    d+=upper*(shoulders.xy+vec2(2.7*lean,.28*nod-2.8*bounce));
    d.y+=waist*(.95*lean-.55*bounce);
    vec2 shoulderLine=p-vec2(239.,248.);
    d+=upper*(spin(shoulderLine,shoulders.z)-shoulderLine);
    d*=center;
    if (p.y>363.) {
        float which=smoothstep(216.,258.,p.x);
        vec2 legs=mix(leg(p,hipL,kneeL,ankleL,leftLeg,soleShape.x,soleShape.z),
                      leg(p,hipR,kneeR,ankleR,rightLeg,soleShape.y,soleShape.w),which);
        float legBand=smoothstep(71.,151.,p.x)*(1.-smoothstep(327.,397.,p.x));
        float connection=smoothstep(363.,405.,p.y)*(1.-smoothstep(665.,719.,p.y));
        d=mix(d*(1.-smoothstep(405.,524.,p.y)),legs*legBand,connection);
    }
    float head=(1.-smoothstep(128.,199.,p.y))*center;
    vec2 local=p-vec2(245.,147.);
    float magnify=1.+.029*lean;
    d+=head*(magnify*spin(local,radians(roll)+shoulders.w)-local
       +vec2(3.4*lean+side+follow.x,3.7*lean+nod-2.8*bounce+follow.y));
    float hairL=gaussian((p.x-148.)/28.)*gaussian((p.y-150.)/45.);
    float hairR=gaussian((p.x-326.)/31.)*gaussian((p.y-148.)/45.);
    float scarf=gaussian((p.x-359.)/35.)*gaussian((p.y-297.)/55.);
    vec2 response=vec2(follow.z,follow.w);
    d+=(hairL+hairR)*response+scarf*vec2(response.x*1.55,response.y*1.12);
    float trailing=gaussian((p.x-336.)/30.)*gaussian((p.y-354.)/63.);
    d+=trailing*vec2(farArm,-.58*farArm);
    // Depth tapers from the crown and shoulders to the hips. The camera stays fixed.
    float spineDepth=1.-smoothstep(118.,392.,p.y);
    float pelvisDepth=(1.-smoothstep(259.,403.,p.y))*depth.y;
    float nearer=spineDepth*depth.x+pelvisDepth*.27;
    float zoomFactor=1./(1.-.109*nearer);
    vec2 core=p-vec2(242.,218.);
    d+=center*(core*(zoomFactor-1.)+vec2(0.,23.*depth.x*spineDepth+3.4*pelvisDepth));
    return d;
}
void main() {
    vec2 source=vec2(float(gl_VertexID % 65)*10.-80.,
                     float(gl_VertexID / 65)*10.-120.);
    float zoom=mix(.93,1.89,view.x);
    vec2 world=source+displacement(source);
    vec2 pixel=vec2((world.x-mix(244.,245.,view.x))*zoom+240.,
                    (world.y+view.x*9.)*zoom+mix(35.,0.,view.x));
    portraitPoint=source;
    gl_Position=vec4(pixel.x/240.-1.,1.-pixel.y/400.,0.,1.);
}`;

const fragment = `#version 300 es
precision highp float;
uniform sampler2D portrait;
uniform sampler2D armAtlas;
uniform vec2 leftArm[4];
uniform vec2 rightArm[4];
// Elbow and palm scale are separate so reach can shorten the sleeve while the hand grows.
uniform vec4 armScale;
uniform ivec2 handShape;
uniform sampler2D faceAtlas;
uniform vec4 motion;
uniform vec4 detail;
uniform vec4 view;
uniform vec2 framebuffer;
uniform ivec2 faceSlots;
in vec2 portraitPoint;
out vec4 result;

const vec2 dimensions = vec2(480.0,800.0);
const vec2 faceStart = vec2(199.0,83.0);
const vec2 faceSize = vec2(85.0,65.0);

bool contains(vec2 p,vec2 size) {
    return all(greaterThanEqual(p,vec2(0.))) && all(lessThan(p,size));
}
float oval(vec2 p,vec2 center,vec2 radius) {
    return 1.-smoothstep(.62,1.,length((p-center)/radius));
}
vec3 over(vec3 below, vec4 paint) {
    return mix(below,paint.rgb,paint.a);
}
vec2 along(vec2 p,vec2 a,vec2 b,float thickness,float lead,float tail) {
    vec2 d=b-a;
    float lengthPx=length(d);
    vec2 axis=d/lengthPx;
    vec2 relative=p-a;
    return vec2(dot(relative,vec2(axis.y,-axis.x))/thickness+.5,
                (dot(relative,axis)+lead)/(lengthPx+lead+tail));
}
vec4 sleeveAt(vec2 p,vec2 a,vec2 b,float size,float piece,float flip) {
    vec2 margin=vec2(size*.56+8.);
    if (any(lessThan(p,min(a,b)-margin)) || any(greaterThan(p,max(a,b)+margin))) return vec4(0.);
    vec2 uv=along(p,a,b,size,mix(5.,8.,piece),6.);
    if (!contains(uv,vec2(1.))) return vec4(0.);
    if (flip>.5) uv.x=1.-uv.x;
    // Join the sleeve body across the elbow and hide the painted opening at that end.
    float fabricY=mix(uv.y,mix(.065,1.,uv.y),piece);
    vec4 material=texture(armAtlas,vec2((uv.x+piece)*128./288.,fabricY*192./422.));
    if (piece>.5) material.a*=smoothstep(.015,.16,uv.y);
    return material;
}
vec4 handAt(vec2 p,vec2 wrist,vec2 direction,int shape,float flip,float scale) {
    const float lengths[6]=float[6](${handLengths.map(value => value.toFixed(1)).join(",")});
    float lengthPx=lengths[shape]*scale;
    if (length(p-wrist)>lengthPx+8.) return vec4(0.);
    // The atlas cells use a single aspect ratio so no fingers are stretched.
    vec2 uv=along(p,wrist,wrist+direction*lengthPx,(lengthPx+4.)*96./115.,3.,1.);
    if (!contains(uv,vec2(1.))) return vec4(0.);
    if (flip>.5) uv.x=1.-uv.x;
    uv.y=1.-uv.y;
    vec2 cell=vec2(float(shape%3),float(shape/3));
    return texture(armAtlas,vec2((uv.x+cell.x)/3.,(192.+(uv.y+cell.y)*115.)/422.));
}
vec3 faceColor(vec2 p, int slot) {
    vec2 texel=clamp(p-faceStart,vec2(.5),faceSize-vec2(.5));
    vec2 uv=(texel+vec2(0.,float(slot)*faceSize.y))/vec2(faceSize.x,faceSize.y*8.);
    return texture(faceAtlas,uv).rgb;
}
void main() {
    vec2 pixel=vec2(gl_FragCoord.x,framebuffer.y-gl_FragCoord.y)*dimensions/framebuffer;
    if (pixel.y>=686.) {
        result=texture(portrait,pixel/vec2(480.,1000.));
        return;
    }
    vec2 p=portraitPoint;
    vec2 plateUV=vec2(p.x,clamp(p.y,0.,679.))/vec2(480.,1000.);
    vec3 color=texture(portrait,plateUV).rgb;
    if (contains(p-faceStart,faceSize)) {
        if (faceSlots.x!=0) {
            float eyes=max(oval(p,vec2(222.,106.),vec2(21.,16.)),oval(p,vec2(263.,101.),vec2(20.5,16.)));
            if (faceSlots.x==3 || faceSlots.x==5 || faceSlots.x==7)
                eyes=max(eyes,oval(p,vec2(243.,95.),vec2(41.,13.)));
            color=mix(color,faceColor(p,faceSlots.x),eyes);
        }
        if (faceSlots.y!=0) {
            float mouth=oval(p,vec2(247.,125.),vec2(20.,13.5));
            color=mix(color,faceColor(p,faceSlots.y),mouth);
        }
    }
    if (p.y>76. && p.y<454.) {
        float cloak=texture(portrait,vec2(plateUV.x,(800.+clamp(p.y,0.,799.)*.25)/1000.)).r;
        float handSizeL=min(${maxPalmScale.toFixed(2)},${handProportion.toFixed(2)}*armScale.y);
        float handSizeR=min(${maxPalmScale.toFixed(2)},${handProportion.toFixed(2)}*armScale.w);
        vec2 palmL=leftArm[2]+leftArm[3]*16.*handSizeL;
        vec2 palmR=rightArm[2]+rightArm[3]*16.*handSizeR;
        float shadow=oval(p,palmL+vec2(6.,9.),vec2(22.,24.))*smoothstep(1.04,1.23,armScale.y)
                    +oval(p,palmR+vec2(6.,9.),vec2(22.,24.))*smoothstep(1.04,1.23,armScale.w);
        color*=1.-.19*cloak*min(shadow,1.);
        vec4 left=sleeveAt(p,leftArm[0],leftArm[1],39.*armScale.x,0.,1.);
        vec4 right=sleeveAt(p,rightArm[0],rightArm[1],40.*armScale.z,0.,0.);
        left.a*=1.-cloak;
        right.a*=1.-cloak;
        color=over(over(color,left),right);
        // The forearms draw across the cape when the wrists move in front of it.
        vec4 nearLeftSleeve=sleeveAt(p,leftArm[1],leftArm[2],37.*mix(armScale.x,armScale.y,.55),1.,1.);
        vec4 nearRightSleeve=sleeveAt(p,rightArm[1],rightArm[2],37.*mix(armScale.z,armScale.w,.55),1.,0.);
        vec4 palmLeft=handAt(p,leftArm[2],leftArm[3],handShape.x,1.,handSizeL);
        vec4 palmRight=handAt(p,rightArm[2],rightArm[3],handShape.y,0.,handSizeR);
        // Draw the cuff over the root of its own hand, before the nearer arm.
        color=armScale.y>armScale.w ?
            over(over(over(over(color,palmRight),nearRightSleeve),palmLeft),nearLeftSleeve) :
            over(over(over(over(color,palmLeft),nearLeftSleeve),palmRight),nearRightSleeve);
    }
    result=vec4(color,1.);
}`;

function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(gl.getShaderInfoLog(shader));
  }
  return shader;
}

async function loadTexture(gl, file, unit, program, name) {
  const source = new Image();
  source.src = "assets/" + file;
  await source.decode();
  const texture = gl.createTexture();
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, texture);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
  gl.uniform1i(gl.getUniformLocation(program, name), unit);
}

function placeLeg(source, hipShift, xStep, raised, distance, bend, compression) {
  const [hip, knee, ankle] = source;
  const top = [hip[0] + hipShift[0], hip[1] + hipShift[1]];
  const floor = [ankle[0] + xStep, ankle[1] + distance * 25 - raised];
  const f = (knee[1] - hip[1]) / (ankle[1] - hip[1]);
  const originalBend = knee[0] - between(hip[0], ankle[0], f);
  // Flex is projected into the camera plane. The ankle stays on the floor
  // while the hip lowers and the knee picks up the compression.
  const joint = [
    between(top[0], floor[0], f) + originalBend + .59 * bend,
    between(top[1], floor[1], f) - .18 * compression,
  ];
  return [...top, ...joint, ...floor];
}

function supportedPose(stance, feet, spatial, arms, lean, nod, bounce, time, delta, state, headSide = 0) {
  const [hip, turn, drop] = stance;
  const [stepL, stepR, liftL, liftR, kneeL, kneeR, hop] = feet;
  const [pitch, forwardL, forwardR, depthL, depthR] = spatial;
  const depthSteps = [depthL, depthR];
  const follow = (from, to, speed) => between(from, to, 1 - Math.exp(-delta * speed));
  const speedTime = Math.max(delta, .008);
  const steps = [stepL, stepR];
  const lifts = [liftL, liftR].map((authored, side) => {
    const travel = Math.hypot(steps[side] - state.steps[side],
      (depthSteps[side] - state.depthSteps[side]) * 25) / speedTime;
    const stepping = hop < 1 ? 7.2 * smooth((travel - 8) / 63) : 0;
    state.stepLift[side] = follow(state.stepLift[side], stepping, 24);
    return Math.max(authored, state.stepLift[side]);
  });
  state.steps = steps;
  state.depthSteps = depthSteps;
  const support = limit((lifts[0] - lifts[1]) * .083, .92);
  const heelCenter = (stepL + stepR) * .5;
  const reach = [arms[0], arms[3]].map(angle => smooth((1 - Math.cos(radians(angle))) * .53));
  state.armBias = follow(state.armBias, reach[1] - reach[0], 10);
  state.tilt = follow(state.tilt, turn + 1.9 * state.armBias + 1.6 * support, 14);
  const rawX = hip * .78 + heelCenter * .32 + support * 10.8;
  const sway = Math.sin(radians(state.tilt));
  // Counter an outward torso drift through the hips; the planted feet keep their own coordinates.
  const chestOffset = rawX + 141 * sway + 4.1 * lean + 1.6 * state.armBias;
  const headOffset = rawX + 270 * sway + 4.6 * lean + headSide + 1.6 * state.armBias;
  const correction = .8 * Math.min(14, Math.max(0, chestOffset - 2.5, headOffset - 4.0));
  const targetX = rawX - correction;
  const weightDepth = (depthL + depthR + support * (depthR - depthL)) * .5;
  const targetY = drop + .45 * nod - 2.7 * bounce + 8 * weightDepth;
  const beforePitch = state.pitch;
  state.pitch = follow(state.pitch, pitch, 16);
  state.depthChange = follow(state.depthChange, (state.pitch - beforePitch) / speedTime, 8);
  const xBefore = state.x, yBefore = state.y;
  state.x = follow(state.x, targetX, 15);
  state.groundY = follow(state.groundY, targetY, 21);
  // Airtime moves the complete figure. Only compression is eased against the floor.
  state.y = state.groundY - hop;
  state.velX = follow(state.velX, limit((state.x - xBefore) / speedTime, 160), 10);
  state.velY = follow(state.velY, limit((state.y - yBefore) / speedTime, 178), 10);

  state.clothX = follow(state.clothX, limit(-.033 * state.velX, 4.6), 9);
  state.clothY = follow(state.clothY, limit(-.027 * state.velY, 4.4), 8);

  const breath = Math.sin(time * 2.14);
  const hipRoll = radians(-.18 * state.tilt + 2.2 * support);
  const pelvis = [state.x, state.y];
  const compression = Math.max(0, drop);
  const legs = neutralLegs.map((leg, side) => {
    const distance = leg[0][0] - 233;
    const hipShift = [pelvis[0], pelvis[1] + Math.sin(hipRoll) * distance];
    const lifted = lifts[side];
    const stride = side ? stepR : stepL;
    const authoredBend = side ? kneeR : kneeL;
    const counter = (side ? 1 : -1) * compression * .20;
    return {
      points: placeLeg(leg, hipShift, stride, lifted + hop, depthSteps[side], authoredBend + counter, compression),
      size: 1 / (1 - .082 * depthSteps[side]),
      pitch: radians((side ? 1 : -1) * Math.min(5.5, (lifted + hop * .20) * .31)),
    };
  });

  return {
    hips: [pelvis[0], pelvis[1], radians(state.tilt), hipRoll],
    shoulders: [
      1.55 * lean + limit(.037 * state.velX, 4.7) + 1.6 * state.armBias,
      .9 * breath + .18 * nod - 2.35 * (reach[0] + reach[1]),
      radians(state.armBias * 3.7 - support * 2.3),
      radians(-.25 * state.tilt - 1.65 * state.armBias),
    ],
    follow: [
      limit(-.016 * state.velX, 2.5), limit(-.018 * state.velY, 2.9),
      state.clothX, state.clothY + .45 * breath - limit(state.depthChange * .65, 2.5),
    ],
    legs,
    depth: [state.pitch, weightDepth],
    extension: [forwardL, forwardR],
    reach: reach.map((weight, side) => [(side ? 1 : -1) * 3.15 * weight, -4.0 * weight]),
  };
}

function softenBend(degrees, threshold, room) {
  const magnitude = Math.abs(degrees);
  return magnitude <= threshold ? degrees :
    Math.sign(degrees) * (threshold - room * Math.expm1(-(magnitude - threshold) / room));
}

function armJoints(arm, [upperAngle, bend, flex], wrist, reach, extension) {
  const pointAt = (origin, length, degrees) => {
    const turn = degrees * Math.PI / 180;
    return [origin[0] + length * Math.sin(turn), origin[1] + length * Math.cos(turn)];
  };
  const shoulder = [arm.shoulder[0] + reach[0], arm.shoulder[1] + reach[1]];
  const elbowFlex = softenBend(bend, 125, 20);
  const elbow = pointAt(shoulder, arm.lengths[0] * Math.sqrt(1 - (.39 * extension) ** 2), upperAngle);
  const cuff = pointAt(elbow, arm.lengths[1] * Math.sqrt(1 - (.74 * extension) ** 2), upperAngle + elbowFlex);
  const depthScale = 1 / (1 - .19 * extension);
  const palmSize = Math.min(maxPalmScale, handProportion * depthScale);
  if (arm.outerSpace) {
    const [edge, room] = arm.outerSpace;
    // The shoulder remains attached while the outward reach eases in.
    for (const point of [elbow, cuff]) {
      const excess = Math.max(0, point[0] - edge);
      point[0] -= excess + room * Math.expm1(-excess / room);
    }
  }
  const forearmAngle = Math.atan2(cuff[0] - elbow[0], cuff[1] - elbow[1]) * 180 / Math.PI;
  const wristFlex = softenBend(flex + 8 * wrist, 35, 18);
  const direction = pointAt([0, 0], 1, forearmAngle + wristFlex);
  return {
    joints: [...shoulder, ...elbow, ...cuff, ...direction],
    scale: [1 / (1 - .062 * extension), depthScale],
    palmSize, elbowFlex, wristFlex,
    projectedForearm: Math.hypot(cuff[0] - elbow[0], cuff[1] - elbow[1]),
  };
}

function bindGrid(gl) {
  const columns = 64, rows = 102;
  const indices = new Uint16Array(columns * rows * 6);
  let offset = 0;
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const top = row * (columns + 1) + column;
      const bottom = top + columns + 1;
      indices.set([top, bottom, top + 1, top + 1, bottom, bottom + 1], offset);
      offset += 6;
    }
  }
  gl.bindVertexArray(gl.createVertexArray());
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  return indices.length;
}

function selectHandShape(weights, current) {
  let preferred = current;
  for (let index = 0; index < weights.length; index++) {
    if (weights[index] > weights[preferred]) preferred = index;
  }
  // Do not crossfade anatomically different finger silhouettes.
  return weights[preferred] >= .58 ||
    (weights[current] < .22 && weights[preferred] >= .35) ? preferred : current;
}

function selectFaceShape(weights, current) {
  let preferred = 0;
  for (let index = 1; index < blinkFace; index++) {
    if (weights[index] > weights[preferred]) preferred = index;
  }
  // Only one expression supplies each feature. Hysteresis keeps neighboring frames steady.
  if (weights[preferred] >= .32 && (current === 0 || weights[preferred] >= weights[current] + .07)) {
    return preferred;
  }
  return weights[current] >= .19 ? current : 0;
}

export async function createAvatar(canvas, frameCallback) {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false });
  if (!gl) throw new Error("浏览器没有提供 WebGL 2，无法播放实时动作。");
  const program = gl.createProgram();
  gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, vertex));
  gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, fragment));
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
  gl.useProgram(program);
  gl.clearColor(.15, .08, .22, 1);
  const indexCount = bindGrid(gl);
  // The body texture also contains the cape matte. The arm texture packs sleeves and hand shapes.
  const textures = [
    ["body-clean.png", "portrait"], ["forearm.png", "armAtlas"], ["faces.png", "faceAtlas"],
  ];
  for (const [unit, [name, uniform]] of textures.entries()) {
    await loadTexture(gl, name, unit, program, uniform);
  }
  const loc = Object.fromEntries(
    [
      "motion", "detail", "view", "faceSlots", "framebuffer",
      "hips", "shoulders", "follow", "leftLeg[0]", "rightLeg[0]", "soleShape", "depth", "armScale",
      "leftArm[0]", "rightArm[0]", "handShape",
    ].map(name => [name, gl.getUniformLocation(program, name)]),
  );

  let base = "idle", overlay = null, displayed = zeroPose(), cameraMode = "auto";
  let start = performance.now() / 1000;
  let overlayStart = start, blendStart = start, snapshot = zeroPose();
  let lastAt = start, smoothCamera = 0, speech = 0, targetCamera = 0;
  let nextFrameAt = null;
  let lastFpsAt = null, frameCount = 0, fps = 0, framesRendered = 0;
  const bodyMemory = {
    x: 0, y: 0, groundY: 0, tilt: 0, velX: 0, velY: 0, clothX: 0, clothY: 0, armBias: 0,
    steps: [0, 0], stepLift: [0, 0], depthSteps: [0, 0], pitch: 0, depthChange: 0,
  };
  let balance, elbows;
  const handShapes = [0, 0];
  let expression = 0, eyes = 0, mouthShape = 0, speakingMouth = false;
  let frameGap = 0, maxPoseDelta = 0, actionStarted = 0;
  let audioLevel = null, previewSpeech = false;
  let speechPlan = null, speechMotion = null;
  let qualityStep = 0, slowWindows = 0;
  const sizes = [[480,800], [384,640], [336,560], [288,480]];
  function setResolution() {
    const [width, height] = sizes[qualityStep];
    if (canvas.width !== width) canvas.width = width;
    if (canvas.height !== height) canvas.height = height;
    gl.viewport(0, 0, width, height);
    gl.uniform2f(loc.framebuffer, width, height);
  }
  setResolution();

  function switchFromCurrent(now) {
    snapshot = displayed.slice();
    blendStart = now;
  }

  function render(stamp) {
    requestAnimationFrame(render);
    nextFrameAt ??= stamp;
    if (stamp + .8 < nextFrameAt) return;
    // Stay on the 30 Hz schedule across displays and skip slots missed by a stalled tab.
    const late = Math.max(0, stamp - nextFrameAt);
    nextFrameAt += frameInterval * (1 + Math.floor(late / frameInterval));
    if (canvas.width !== sizes[qualityStep][0]) setResolution();

    const time = stamp / 1000;
    const sinceLast = Math.max(0, time - lastAt);
    const delta = Math.min(.075, sinceLast);
    frameGap = sinceLast;
    lastAt = time;
    let foundation = poseFor(base, time - start);
    speechMotion = null;
    if (base === "speak" && speechPlan) {
      const elapsed = time - speechPlan.start;
      const beat = speechPlan.beats.find(({ at, end }) => elapsed >= at && elapsed < end);
      if (beat) {
        const action = speechMotions[beat.name];
        const progress = (elapsed - beat.at) / (beat.end - beat.at);
        const pose = poseFor(base, progress * action.duration, foundation, action);
        const weight = smooth(progress / .16) * smooth((1 - progress) / .22);
        foundation = mixPose(foundation, pose, weight);
        speechMotion = beat.name;
      }
    }
    let target = foundation;

    if (overlay) {
      const motionTime = time - overlayStart;
      if (motionTime >= actions[overlay].duration) {
        switchFromCurrent(time);
        overlay = null;
      } else {
        const action = actions[overlay];
        const weight = smooth(motionTime / .17) *
          smooth((action.duration - motionTime) / .28);
        target = mixPose(foundation, poseFor(overlay, motionTime, foundation), weight);
      }
    }

    const previous = displayed;
    const phase = Math.max(0, Math.min(1, (time - blendStart) / .49));
    displayed = mixPose(snapshot, target, smooth(phase));
    if (!overlay && (base === "listen" || base === "speak")) {
      guideEarToSpeech(displayed, snapshot, target, time - blendStart, base);
    }
    if (phase < 1 && displayed[depthStart - 1] < 2) {
      for (const side of [0, 1]) {
        const travel = Math.abs(target[footStart + side] - snapshot[footStart + side]);
        const arch = Math.sin(phase * Math.PI) ** 2 * Math.min(10, travel * .31);
        displayed[footStart + 2 + side] = Math.max(displayed[footStart + 2 + side], arch);
      }
    }
    for (let index = angleStart; index < handStart; index++) {
      const joint = (index - angleStart) % 3;
      const difference = displayed[index] - previous[index];
      const turn = joint === 0 ? signedAngle(difference) : difference;
      const easing = 1 - Math.exp(-jointResponses[joint] * delta);
      displayed[index] = previous[index] + limit(turn * easing, jointSpeeds[joint] * Math.min(.034, delta));
      if (joint === 0) displayed[index] = signedAngle(displayed[index]);
    }
    maxPoseDelta = Math.max(
      maxPoseDelta, ...displayed.slice(0, 8).map((value, index) => Math.abs(value - previous[index])),
    );
    let [lean, nod, roll, side, bounce, far, arm, wrist, wantedCamera, blink] = displayed;
    nod += Math.sin(time * 2.14) * .42;
    const cycle = (time - start + .79) % 4.9;
    blink = Math.max(blink, smooth((cycle - 4.36) / .092) * smooth((4.60 - cycle) / .12));
    targetCamera = cameraMode === "auto" ? wantedCamera : Number(cameraMode === "half");
    smoothCamera = between(smoothCamera, targetCamera, 1 - Math.exp(-delta * 9.4));
    const angles = displayed.slice(angleStart, handStart);
    balance = supportedPose(
      displayed.slice(stanceStart, footStart), displayed.slice(footStart, depthStart),
      displayed.slice(depthStart, angleStart), angles, lean, nod, bounce, time, delta, bodyMemory, side,
    );

    const actualLevel = audioLevel?.() ?? null;
    const demo = Math.max(0, Math.sin(time * 14) * .4 + Math.sin(time * 7.9) * .38);
    const playingDemo = previewSpeech && (!speechPlan || time < speechPlan.start + speechPlan.duration);
    const mouth = actualLevel == null ? (playingDemo ? demo : 0) : actualLevel;
    speech = between(speech, mouth, 1 - Math.exp(-delta * (mouth > speech ? 28 : 15)));
    expression = selectFaceShape(displayed.slice(faceStart, stanceStart), expression);
    speakingMouth = speech >= (speakingMouth ? .15 : .25);
    eyes = expression === roundFace ? 0 : expression;
    if (blink >= .50 && eyes !== delightFace) eyes = blinkFace;
    mouthShape = speakingMouth ? roundFace : expression;
    gl.uniform4f(loc.motion, lean, nod, roll, side);
    gl.uniform4f(loc.detail, bounce, far, arm, wrist);
    gl.uniform4f(loc.view, smoothCamera, blink, speech, 0);
    gl.uniform2i(loc.faceSlots, faceAtlasRows[eyes], faceAtlasRows[mouthShape]);
    gl.uniform4fv(loc.hips, balance.hips);
    gl.uniform4fv(loc.shoulders, balance.shoulders);
    gl.uniform4fv(loc.follow, balance.follow);
    gl.uniform2fv(loc["leftLeg[0]"], balance.legs[0].points);
    gl.uniform2fv(loc["rightLeg[0]"], balance.legs[1].points);
    gl.uniform4f(loc.soleShape, balance.legs[0].pitch, balance.legs[1].pitch,
      balance.legs[0].size, balance.legs[1].size);
    gl.uniform2fv(loc.depth, balance.depth);
    elbows = [
      armJoints(armDefaults.left, angles.slice(0,3), -wrist, balance.reach[0], balance.extension[0]),
      armJoints(armDefaults.right, angles.slice(3), wrist, balance.reach[1], balance.extension[1]),
    ];
    gl.uniform2fv(loc["leftArm[0]"], elbows[0].joints);
    gl.uniform2fv(loc["rightArm[0]"], elbows[1].joints);
    gl.uniform4fv(loc.armScale, [...elbows[0].scale, ...elbows[1].scale]);
    for (const side of [0, 1]) {
      const start = handStart + side * hands.length;
      handShapes[side] = selectHandShape(displayed.slice(start, start + hands.length), handShapes[side]);
    }
    gl.uniform2i(loc.handShape, handShapes[0], handShapes[1]);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.drawElements(gl.TRIANGLES, indexCount, gl.UNSIGNED_SHORT, 0);
    framesRendered++;
    if (lastFpsAt === null) lastFpsAt = time;
    else frameCount++;
    if (time - lastFpsAt > .85) {
      fps = frameCount / (time - lastFpsAt);
      frameCount = 0;
      lastFpsAt = time;
      slowWindows = fps < targetFps - 2 ? slowWindows + 1 : 0;
      if (slowWindows >= 2 && qualityStep < sizes.length - 1) {
        qualityStep++;
        slowWindows = 0;
      }
    }
    frameCallback?.({ fps, base, overlay, camera: smoothCamera });
  }
  requestAnimationFrame(render);
  return {
    change(name, demo = false) {
      const action = actions[name];
      if (!action) return;
      const now = performance.now() / 1000;
      switchFromCurrent(now);
      actionStarted++;
      if (action.loop) {
        base = name;
        start = now;
        overlay = null;
        speechPlan = null;
        previewSpeech = name === "speak" && demo;
      } else {
        overlay = name;
        overlayStart = now;
      }
    },
    camera(mode) {
      if (["auto", "full", "half"].includes(mode)) cameraMode = mode;
    },
    phrase(cues, duration) {
      const beats = cues.map(({ name, at }, index) => ({
        name, at, end: Math.min(duration, cues[index + 1]?.at ?? duration, at + speechMotions[name].duration),
      }));
      speechPlan = { start: performance.now() / 1000, duration, beats };
    },
    audio(getLevel) { audioLevel = getLevel; },
    inspect() {
      return {
        fps, targetFps, framesRendered, frameGap, maxPoseDelta, base, overlay, actionStarted, speechMotion,
        camera: smoothCamera, pose: displayed.slice(0, channels.length),
        framebuffer: sizes[qualityStep], active: true,
        stance: displayed.slice(stanceStart, footStart), feet: displayed.slice(footStart, depthStart),
        depth: balance?.depth, forearms: elbows?.map(arm => arm.projectedForearm),
        palmScale: elbows?.map(arm => arm.palmSize),
        handShapes: handShapes.map(shape => hands[shape]),
        faceShapes: [faces[eyes], faces[mouthShape]],
        elbowFlex: elbows?.map(arm => arm.elbowFlex),
        wristFlex: elbows?.map(arm => arm.wristFlex),
        armJoints: elbows?.map(arm => arm.joints),
        wavingJoints: waveTiming[overlay] ? elbows?.map(arm => arm.joints.slice(2, 6)) : undefined,
        armAngles: [angleStart, angleStart + 3].flatMap(index => {
          const [upper, bend, flex] = displayed.slice(index, index + 3);
          return [upper, signedAngle(upper + bend), signedAngle(upper + bend + flex)];
        }),
        hips: balance?.hips, shoulders: balance?.shoulders,
        soles: balance?.legs.map(leg => leg.points.slice(-2)),
      };
    },
  };
}
