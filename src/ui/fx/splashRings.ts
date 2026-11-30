/**
 * Splash background: sound-wave rings that drift out from the title, a slowly
 * breathing ring hugging the title, and a soft ripple field. uBurst (0..1) blows
 * everything outward and fades it when the user enters.
 */
export const CLICK_SLOTS = 8

export const splashRingsFrag = /* glsl */ `
  precision highp float;
  #define CLICK_SLOTS ${CLICK_SLOTS}
  #define CLICK_LIFE 2.6
  uniform float uTime;
  uniform vec2 uRes;
  uniform vec2 uMouse;
  uniform float uBurst;
  uniform float uPhase; // ring clock, advanced from JS so speed changes stay smooth
  uniform vec3 uClicks[CLICK_SLOTS]; // xy = click in uv space, z = uTime at click

  const vec3 BG = vec3(0.020, 0.027, 0.047);
  const vec3 CYAN = vec3(0.373, 0.831, 1.0);
  const vec3 VIOLET = vec3(0.62, 0.42, 1.0);
  const vec3 PINK = vec3(1.0, 0.42, 0.78);
  const float PI = 3.14159265;

  // Gentle ease-out: rings glide outward and settle, no bounce.
  float easeOut(float t) { return 1.0 - pow(1.0 - t, 1.8); }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  // Thin glowing ring: sharp core plus wide halo.
  float ring(float d, float r, float w) {
    float x = (d - r) / w;
    return exp(-x * x) + 0.12 * exp(-abs(d - r) / (w * 5.0));
  }

  void main() {
    vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / uRes.y;
    // Title sits slightly above center; parallax follows the pointer.
    vec2 center = vec2(0.0, 0.06) + uMouse * 0.025;
    vec2 p = uv - center;
    float d = length(p);
    float ang = atan(p.y, p.x);
    float t = uTime;

    // Burst: push rings outward (the JS side also speeds up uPhase).
    float burst = uBurst * uBurst;

    vec3 col = vec3(0.0);

    // Expanding rings, staggered.
    const int N = 5;
    for (int i = 0; i < N; i++) {
      float fi = float(i);
      float life = fract(uPhase + fi / float(N));
      float r = 0.12 + easeOut(life) * (0.95 + burst * 1.5);
      // Slight wobble so rings feel acoustic, not geometric.
      r += 0.001 * sin(ang * 5.0 + t * 0.4 + fi) * (1.0 - life);
      float w = 0.0018 + 0.006 * life;
      float fade = smoothstep(0.0, 0.06, life) * pow(1.0 - life, 1.6);
      vec3 tint = mix(CYAN, mix(VIOLET, PINK, 0.15 + 0.15 * sin(fi * 1.7)), life);
      col += tint * ring(d, r, w) * fade * 0.38;
    }

    // Ring around the title: breathes in and out slowly.
    float kick = 0.5 + 0.5 * sin(t * 1.1);
    float rBeat = 0.235 + 0.022 * kick + burst * 0.4;
    float arc = 0.65 + 0.35 * sin(ang * 3.0 - t * 0.35);
    col += CYAN * ring(d, rBeat, 0.0025) * (0.28 + 0.22 * kick) * arc;
    col += VIOLET * ring(d, rBeat + 0.03, 0.0015) * 0.15 * (1.0 - arc * 0.6);

    // Click ripples: a few rings spreading out from wherever the user clicked.
    for (int i = 0; i < CLICK_SLOTS; i++) {
      vec3 c = uClicks[i];
      float age = t - c.z;
      if (age < 0.0 || age > CLICK_LIFE) continue;
      float dc = length(uv - c.xy);
      float ac = atan(uv.y - c.y, uv.x - c.x);
      for (int k = 0; k < 3; k++) {
        float life = (age - float(k) * 0.22) / (CLICK_LIFE - 0.5);
        if (life < 0.0 || life > 1.0) continue;
        float r = easeOut(life) * 0.55;
        r += 0.0015 * sin(ac * 5.0 + c.z * 3.0 + float(k)) * (1.0 - life);
        float w = 0.0015 + 0.005 * life;
        float fade = smoothstep(0.0, 0.05, life) * pow(1.0 - life, 1.6);
        vec3 tint = mix(CYAN, mix(VIOLET, PINK, 0.3 + 0.2 * float(k)), life);
        col += tint * ring(dc, r, w) * fade * (0.55 - 0.12 * float(k));
      }
      // Brief flash at the click point.
      col += CYAN * exp(-dc * dc * 900.0) * exp(-age * 6.0) * 0.6;
    }

    // Fine ripple field, fading with distance.
    float ripple = sin(d * 70.0 - t * 0.8) * 0.5 + 0.5;
    col += CYAN * pow(ripple, 8.0) * 0.025 * exp(-d * 2.5);

    // Center bloom behind the title.
    col += mix(VIOLET, CYAN, 0.5) * exp(-d * d * 14.0) * (0.12 + 0.03 * kick);

    // Background alpha: dims the map, vignette at the edges, fades on burst.
    float vig = smoothstep(1.25, 0.2, length(uv));
    float bgA = mix(0.95, 0.72, vig) * (1.0 - uBurst);
    col *= 1.0 - smoothstep(0.55, 1.0, uBurst);

    // Grain to avoid banding in the glow.
    col += (hash(gl_FragCoord.xy + fract(t)) - 0.5) * 0.015;
    col = max(col, 0.0);

    float glowA = clamp(max(col.r, max(col.g, col.b)), 0.0, 1.0);
    float a = clamp(bgA + glowA * (1.0 - bgA), 0.0, 1.0);
    gl_FragColor = vec4(BG * bgA + col, a);
  }
`

/** Ring clock speed in cycles per second for a given burst (0..1). */
export const splashRingSpeed = (burst: number) => 0.06 + burst * burst * 1.4
