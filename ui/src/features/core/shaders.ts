const feel = /* glsl */ `
  uniform float uTime, uLevel, uListening, uThinking, uSpeaking, uAsleep, uUltron, uDive, uPixel;
  uniform vec3 uWarm, uHot, uCold;
  const float TAU = 6.2831853;
`;

/** Shared by traces, threads and sparks. POINTS is set for the sparks. */
export const weaveVertex = /* glsl */ `
  ${feel}
  attribute vec3 shard;
  attribute vec4 traits;
  varying vec4 vTraits;
  varying float vDepth, vRadius;

  vec3 turn(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c*p.x - s*p.z, p.y, s*p.x + c*p.z); }

  void main() {
    float r = length(position);
    // Inner shells turn the other way, thinking turns them faster.
    float way = r > 0.85 ? 1.0 : r > 0.6 ? -1.6 : 2.4;
    vec3 ball = turn(position, uTime * 0.06 * way + uThinking * sin(uTime * 0.7 + r * 5.0) * 0.5);
    // The voice pushes waves out from the heart.
    float wave = sin(r * 15.0 - uTime * 9.0) * 0.5 + 0.5;
    ball *= 1.0 + uLevel * (0.05 + 0.10 * wave) - 0.06 * uListening + 0.008 * sin(uTime * 0.8);
    vec3 broken = turn(shard, uTime * 0.045) * (1.0 + 0.10 * uLevel * step(0.5, fract(traits.y * 7.0 + uTime * 3.0)));
    // Ultron grows from the centre outwards, shard by shard.
    float u = smoothstep(0.0, 1.0, uUltron * 2.2 - r * 0.9 - traits.y * 0.3);
    vec3 p = mix(ball, broken, u);
    vec4 seen = modelViewMatrix * vec4(p, 1.0);
    gl_Position = projectionMatrix * seen;
    vTraits = traits;
    vRadius = r;
    // Real depth: the far side is dim, so the ball reads as a ball.
    vDepth = smoothstep(-1.1, 1.0, (modelViewMatrix * vec4(p, 0.0)).z / length(modelMatrix[0].xyz));
    gl_PointSize = traits.w * uPixel * length(modelMatrix[0].xyz) * 11.0 / -seen.z;
  }
`;

export const weaveFragment = /* glsl */ `
  ${feel}
  varying vec4 vTraits;
  varying float vDepth, vRadius;

  void main() {
    float light = vTraits.z * mix(0.16, 1.0, vDepth);
    // Data running along the line, faster while thinking.
    float run = fract(vTraits.x - uTime * (0.16 + 0.5 * uThinking) - vTraits.y * 9.0);
    light *= 0.55 + 2.4 * pow(run, 9.0) * (0.5 + uThinking) + uLevel * 1.3;
    light *= 0.82 + 0.18 * sin(uTime * (1.0 + vTraits.y * 4.0) + vTraits.y * 90.0);
    #ifdef POINTS
      float d = length(gl_PointCoord - 0.5) * 2.0;
      float soft = vTraits.w > 4.0 ? smoothstep(1.0, 0.75, d) * (0.5 + 0.5 * d) * 0.5 : smoothstep(1.0, 0.0, d);
      light *= soft * 1.7;
    #endif
    vec3 warm = mix(uWarm, uHot, clamp(light * 0.7, 0.0, 1.0));
    vec3 cold = mix(uCold, vec3(0.8, 0.92, 1.0), clamp(light * 0.8, 0.0, 1.0));
    vec3 colour = mix(warm, cold, uUltron);
    gl_FragColor = vec4(colour * light * (1.0 - 0.97 * uAsleep) * (1.0 - 0.55 * uDive), 1.0);
  }
`;

export const flatVertex = /* glsl */ `
  varying vec2 vAt;
  uniform float uBillboard;
  void main() {
    vAt = position.xy;
    vec4 p = modelViewMatrix * vec4(position, 1.0);
    if (uBillboard > 0.5) {
      p = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
      p.xy += position.xy * length(modelMatrix[0].xyz);
    }
    gl_Position = projectionMatrix * p;
  }
`;

/** The small bright rings in the middle. */
export const heartFragment = /* glsl */ `
  ${feel}
  varying vec2 vAt;
  float line(float r, float at, float w) { return smoothstep(w + fwidth(r), w, abs(r - at)); }
  void main() {
    float r = length(vAt), a = atan(vAt.y, vAt.x);
    float beat = 1.0 + 0.22 * uLevel + 0.03 * sin(uTime * 2.1);
    r /= beat;
    float light = 0.0;
    for (float i = 0.0; i < 7.0; i++) {
      float at = 0.085 + i * 0.0135 + 0.003 * sin(a * 3.0 + uTime * (i - 3.0) * 0.5);
      float cut = smoothstep(-0.5, 0.4, sin(a * (1.0 + mod(i, 3.0)) + uTime * (i - 3.2) * 0.35 + i * 2.0));
      light += line(r, at, 0.0012 + 0.0015 * mod(i, 2.0)) * (0.3 + cut) * 0.9;
    }
    light += exp(-r * 20.0) * (0.45 + 1.1 * uLevel) + exp(-r * 4.6) * 0.16 * (1.0 + 2.0 * uLevel);
    light += smoothstep(0.074, 0.06, r) * 0.06;
    vec3 colour = mix(mix(uWarm, uHot, clamp(light * 0.8, 0.0, 1.0)), mix(uCold, vec3(0.85, 0.95, 1.0), clamp(light, 0.0, 1.0)), uUltron);
    gl_FragColor = vec4(colour * light * smoothstep(0.95, 0.4, length(vAt)) * (1.0 - 0.93 * uAsleep) * (1.0 - 0.6 * uDive), 1.0);
  }
`;

/** The instrument around the ball. Every ring means something, see docs/hud/design.md. */
export const ringsFragment = /* glsl */ `
  ${feel}
  varying vec2 vAt;
  uniform vec3 uLine, uAlert;
  uniform float uLayer, uLoad, uMic;
  uniform float uBands[48];

  float band(float r, float from, float to) { float f = fwidth(r); return smoothstep(from - f, from, r) * smoothstep(to + f, to, r); }
  float arc(float a, float from, float size) { float d = mod(a - from, TAU); float f = 0.004; return smoothstep(0.0, f, d) * smoothstep(size + f, size, d); }
  float ticks(float a, float n, float w) { float d = abs(fract(a / TAU * n) - 0.5) * 2.0; float f = fwidth(a / TAU * n) * 2.0; return smoothstep(1.0 - w - f, 1.0 - w, d); }

  void main() {
    float r = length(vAt), a = atan(vAt.y, vAt.x) + TAU;
    float t = uTime, go = 1.0 + 3.0 * uThinking;
    float soft = 0.0, hard = 0.0, red = 0.0;
    if (uLayer < 0.5) {
      // Voice: 48 bars, mirrored, so it opens like a flower when somebody talks.
      float half_ = abs(mod(a + TAU * 0.25, TAU) - TAU * 0.5) / (TAU * 0.5);
      float seat = half_ * 48.0;
      float v = uBands[int(min(47.0, seat))];
      hard += band(r, 1.13, 1.135 + v * 0.2) * step(0.35, fract(seat)) * (0.35 + v * 1.2);
      // Load of the computer: a thick ring that fills up.
      soft += band(r, 1.37, 1.43) * 0.10;
      hard += band(r, 1.37, 1.43) * arc(a, TAU * 0.25 - uLoad * TAU, uLoad * TAU) * 0.62;
      hard += band(r, 1.355, 1.359) * 0.5;
    } else if (uLayer < 1.5) {
      // Work: turns with the thinking.
      float b = a - t * 0.10 * go;
      hard += band(r, 1.48, 1.486) * (arc(b, 0.2, 1.9) + arc(b, 2.6, 0.7) + arc(b, 4.1, 1.5)) * 0.9;
      soft += band(r, 1.50, 1.56) * (arc(b, 0.2, 0.55) + arc(b, 3.6, 0.35)) * (0.35 + 0.65 * ticks(b, 180.0, 0.5)) * 0.6;
      float c = a + t * 0.16 * go;
      hard += band(r, 1.305, 1.325) * (arc(c, 1.0, 0.9) + arc(c, 3.3, 1.4)) * 0.45;
      red += band(r, 1.50, 1.512) * arc(a, 2.0, 0.75) * uMic;
      red += band(r, 1.50, 1.56) * (arc(a, 2.0, 0.008) + arc(a, 2.742, 0.008)) * uMic;
    } else {
      // Scale: a minute dial, the lit tick is the second hand.
      hard += band(r, 1.62, 1.66) * ticks(a + TAU / 120.0, 60.0, 0.10) * 0.55;
      hard += band(r, 1.62, 1.70) * ticks(a + TAU / 24.0, 12.0, 0.022) * 0.9;
      soft += band(r, 1.735, 1.738) * 0.35;
      float d = a + t * 0.03;
      hard += band(r, 1.73, 1.745) * (arc(d, 0.0, 0.5) + arc(d, 2.1, 0.12) + arc(d, 4.0, 0.8)) * 0.6;
    }
    vec3 colour = uLine * (hard * 1.1 + soft) + uAlert * red * 1.5;
    float shown = (1.0 - uAsleep) * (1.0 - uDive);
    gl_FragColor = vec4(colour * shown, 1.0);
  }
`;
