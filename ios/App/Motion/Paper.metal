// Sheets of paper. Where a point of a sheet is follows from the time alone.
#include <metal_stdlib>
using namespace metal;

struct Sheet {
  float4 stage;  // width and height of the stage; how high this sheet is, and how far down it begins
  float4 rect;   // the part of its picture that is on it
  float4 from;   // a place on the stage, or what else a way needs
  float4 back;   // the colour of its back; 1 when the back has a picture of its own. With -3: what is left out of it
  float4 paper;  // the colour of the paper; how dark it lies there
  float4 a;      // which way, when (0 to 1), to which side, and one more
  float4 b;      // how far down it is inked, above which height it is out of sight, how solid, how strong its shadow
  float4 c;      // a torn edge: -1 or 1, how far down it is torn; 3: a correction; -3: a place on it is bare. A story: where its words were, how large, 1 for the lead
};

// How the eye looks at all of it: how near, how it is turned, and at what; and how it is shaken. Of the opening alone.
struct Eye { float4 near; float4 shake; };

struct SheetPoint {
  float4 position [[position]];
  float3 normal;
  float2 uv;
  float2 page;
  float3 at;
  float shadow [[flat]];
};

constant int kAcross = 26;
constant int kDown = 46;
constant float kEye = 1500;
constant float kWords = 128;

static float part(float t, float a, float b) { return saturate((t - a) / (b - a)); }
static float outward(float t) { float x = 1 - saturate(t); return 1 - x * x * x; }
static float falling(float t) { float x = saturate(t); return x * x * x; }
static float inOut(float t) {
  float x = saturate(t);
  float y = 2 - 2 * x;
  return x < 0.5 ? 4 * x * x * x : 1 - y * y * y / 2;
}
static float gently(float t) { float x = saturate(t); return x * x * (3 - 2 * x); }

// What is past a crease turns round it, and never stretches.
static float2 crease(float d, float angle, float r) {
  if (d <= 0) return float2(d, 0);
  float q = abs(angle), way = angle < 0 ? -1.0 : 1.0, bent = r * q;
  if (d < bent) return float2(r * sin(d / r), way * r * (1 - cos(d / r)));
  return float2(r * sin(q) + (d - bent) * cos(q), way * (r * (1 - cos(q)) + (d - bent) * sin(q)));
}

// A sheet as a strip whose angle changes along it.
static float2 risingStrip(float v, float high, float most, float power) {
  const int steps = 24;
  float2 p = float2(0);
  for (int i = 0; i < steps; i++) {
    float q = (float(i) + 0.5) / steps;
    float share = saturate(v * steps - i);
    if (share <= 0) break;
    float angle = most * pow(1 - q, power);
    p += float2(cos(angle), sin(angle)) * (high / steps) * share;
  }
  return p;
}
static float2 turningStrip(float u, float wide, float t, float way) {
  const int steps = 30;
  float2 p = float2(0);
  for (int i = 0; i < steps; i++) {
    float share = saturate(u * steps - i);
    if (share <= 0) break;
    float q = (float(i) + 0.5) / steps;
    float w = way > 0 ? 1 - q : q;
    float angle = M_PI_F * inOut(saturate(t * 1.5 - w * 0.5));
    p += float2(cos(angle), sin(angle)) * (wide / steps) * share;
  }
  return p;
}

// The box of a story on its way to being the page: x, y, width, height.
static float4 storyBox(constant Sheet& s) {
  float k = s.a.y;
  return float4(s.from.x * (1 - k), s.from.y * (1 - k), mix(s.from.z, s.stage.x, k), mix(s.from.w, s.stage.y, k));
}

// The place of a point of the sheet, from the middle of the stage, upwards; and where on the page it is.
static float4 place(constant Sheet& s, float2 uv) {
  float W = s.stage.x, H = s.stage.y, h = s.stage.z;
  float t = s.a.y, way = s.a.z;
  float u = uv.x, v = uv.y;
  float x = (u - 0.5) * W, y = H / 2 - s.stage.w - v * h;
  switch (int(s.a.x)) {
    case 1: {  // folded twice, out of its place, and open
      float open = inOut(part(t, 0.1, 0.68)), wide = inOut(part(t, 0.32, 0.92)), fly = inOut(part(t, 0, 0.86));
      float a1 = -M_PI_F * 0.994 * (1 - open), a2 = -M_PI_F * 0.994 * (1 - wide);
      float last = part(t, 0.5, 1);
      float give = sin(last * M_PI_F * 2.4) * (1 - last) * 22 * part(t, 0.5, 0.6);
      float2 middle = float2(s.from.x + s.from.z / 2 - W / 2, H / 2 - (s.from.y + s.from.w / 2)) * (1 - fly);
      float2 size = mix(float2(s.from.z / (W / 2), s.from.w / (H / 2)), float2(1), fly);
      float lift = sin(M_PI_F * fly) * 150;
      float z = 0;
      if (x > 0) { float2 d = crease(x, a1, 9); x = d.x; z = d.y; }
      if (y < 0) { float2 d = crease(-y, a2, 19); y = -d.x; z = d.y + z * cos(a2); }
      z += give * (u - 0.5) * (v - 0.5) * 4;
      float2 shift = float2(mix(-W / 4, 0, open), mix(H / 4, 0, wide));
      return float4((x - shift.x) * size.x + middle.x, (y - shift.y) * size.y + middle.y,
                    z * min(size.x, 1.0) + lift + 1, u);
    }
    case 2: {  // a leaf curls away under a slanted line
      const float R = 54, c = 0.94, k = 0.17;
      float line = mix(0.652, -0.833, t) * W;
      float X = way < 0 ? -x : x;
      float d = (X * c - y * k) - line, z = 0;
      if (d > 0) {
        float round = M_PI_F * R, now;
        if (d < round) { now = R * sin(d / R); z = R * (1 - cos(d / R)); } else { now = round - d; z = 2 * R; }
        X += (now - d) * c;
        y -= (now - d) * k;
      }
      return float4(way < 0 ? -X : X, y, z + 1, u);
    }
    case 3: {  // the whole sheet turns over, its free edge first
      float up = sin(M_PI_F * t);
      float2 p = turningStrip(u, W, t, way) - turningStrip(0.5, W, t, way);
      return float4(p.x, y * (1 - 0.07 * up), p.y + up * 110 + (v - 0.5) * up * 20 + 1, u);
    }
    case 4: {  // up into the slot of the press. `from`: how high the slot is, and how wide
      float slot = s.from.x, f = part(t, 0.33, 0.92);
      float pressed = -10 * sin(M_PI_F * part(t, 0, 0.1)) + 1 + 7 * outward(part(t, 0, 0.12));
      if (f <= 0) return float4(x, y, pressed, u);
      float lift = outward(part(f, 0, 0.3));
      y += falling(part(f, 0.18, 1)) * (h + s.stage.w + 90);
      float near = gently(saturate(1 - (slot - y) / 300));
      float across = (u - 0.5) * 2;
      float z = lift * 46 * sin(M_PI_F * saturate((slot - y) / 420)) + near * (1 - across * across) * 34 * lift +
                (v > 0.6 ? (v - 0.6) * lift * 150 * (1 - near) : 0);
      return float4(x * mix(1.0, s.from.y / W, near), y, z + mix(pressed, 2.0, lift), u);
    }
    case 5: {  // torn from the top down; each half curls and falls by its own weight
      float tear = saturate(t * 2.1 - v * 1.05), fall = falling(part(t, 0.36, 1)), o = outward(tear);
      float jag = 0.5 + (sin(v * 61) + sin(v * 23 + 1)) * 0.008 + sin(v * 140) * 0.004;
      float U = way < 0 ? u * jag : jag + u * (1 - jag);
      float d = way < 0 ? jag - U : U - jag;
      float X = (U - 0.5) * W + way * o * (26 + 30 * (1 - v));
      float z = o * 70 * exp(-d * 5) + o * 18;
      float turn = -way * fall * 0.62;
      float2 foot = float2(way * W / 2, -H / 2), r = float2(X, y) - foot;
      X = foot.x + r.x * cos(turn) - r.y * sin(turn) + way * fall * W * 0.82;
      y = foot.y + r.x * sin(turn) + r.y * cos(turn) - fall * H * 0.71;
      return float4(X, y, z + fall * 60 + 1, U);
    }
    case 6: {  // a blank sheet from below, its upper edge first
      float g = outward(t);
      float2 p = risingStrip(v, H, (1 - g) * 1.15, 1.5);
      return float4(x, H / 2 - p.x - (1 - g) * H * 1.04, p.y * 0.9 + 1 + (1 - g) * 20, u);
    }
    case 7: {  // the paper under this one comes up. `from.x`: how far down it showed
      float g = outward(t), up = sin(M_PI_F * t);
      return float4(x * mix(0.95, 1.0, g), y - s.from.x * (1 - g), 1 + up * (60 * (1 - v) * (1 - v) + 10), u);
    }
    case 8: {  // a page that covers another, from the left
      float away = 1 - outward(t), turn = away * 0.024;
      float X = x - away * W * 1.07;
      return float4(X * cos(turn) - y * sin(turn), X * sin(turn) + y * cos(turn), 1 + away * 60 * u * u, u);
    }
    case 9: {  // a story is lifted out, and the page grows round it
      float4 box = storyBox(s);
      float lift = sin(M_PI_F * saturate(t)), tip = lift * 0.122;
      float2 middle = float2(box.x + box.z / 2 - W / 2, H / 2 - box.y - box.w / 2);
      float X = (u - 0.5) * box.z * (1 + lift * 0.02), Y = (0.5 - v) * box.w * (1 + lift * 0.02);
      return float4(middle.x + X, middle.y + Y * cos(tip), 1 - Y * sin(tip) + lift * 20, u);
    }
    case 10: {  // the blank page is put away: it drops off the foot
      float g = falling(t);
      float2 p = risingStrip(v, H, g, 1.4);
      return float4(x, H / 2 - p.x - g * H * 1.065, p.y + 1, u);
    }
    case 11: {  // it sails in and lies down, leaning. `from`: how far up its middle is, how much it leans
      float q = outward(t), dir = way, rest = 1 - q;
      const int steps = 22;
      float2 p = float2(0), middle = float2(0);
      for (int i = 0; i < steps; i++) {
        float angle = rest * 1.5 * ((float(i) + 0.5) / steps - 0.5) * 2 * dir;
        float2 step = float2(cos(angle), sin(angle)) * (W / steps);
        p += step * saturate(u * steps - i);
        middle += step * saturate(0.5 * steps - i);
      }
      p -= middle;
      float X = p.x, Y = y - s.from.x, a = s.from.y + rest * dir * 0.9;
      float z = p.y * 1.2 + rest * 620 + sin(t * 9) * (1 - t) * 40 * (v - 0.5) + 2;
      return float4(X * cos(a) - Y * sin(a) + rest * dir * 170, X * sin(a) + Y * cos(a) + s.from.x - rest * 250, z, u);
    }
    default: {  // lying there. `from`: how large, and how far down
      const float z = -8;
      return float4(float2(x * s.from.x, y * s.from.x - s.from.y) * (1 - (z - 1) / kEye), z, u);
    }
  }
}

vertex SheetPoint sheetPoint(uint id [[vertex_id]], uint layer [[instance_id]],
                             constant Sheet& s [[buffer(0)]], constant float& shadowed [[buffer(1)]],
                             constant Eye& eye [[buffer(2)]]) {
  float2 uv = float2(id % uint(kAcross + 1), id / uint(kAcross + 1)) / float2(kAcross, kDown);
  float2 e = float2(0.5 / kAcross, 0.5 / kDown);
  float4 p = place(s, uv);
  SheetPoint o;
  o.uv = uv;
  o.page = float2(p.w, uv.y);
  float3 at = p.xyz;
  if (shadowed > 0) {
    float k = float(layer), z = clamp(at.z, 0.0, 200.0);
    at = float3(at.x + z * (0.16 + k * 0.06), at.y - z * (0.22 + k * 0.08), -1 - k);
    o.normal = float3(0, 0, 1);
  } else {
    float2 a = min(uv + e, float2(1)), b = max(uv - e, float2(0));
    float3 across = place(s, float2(a.x, uv.y)).xyz - place(s, float2(b.x, uv.y)).xyz;
    float3 up = place(s, float2(uv.x, b.y)).xyz - place(s, float2(uv.x, a.y)).xyz;
    o.normal = cross(across, up);
  }
  o.at = at;
  o.shadow = shadowed;
  float2 q = (at.xy - eye.near.zw) * eye.near.x;
  float turned = cos(eye.near.y), tilted = sin(eye.near.y);
  at = float3(q.x * turned - q.y * tilted + eye.shake.x, q.x * tilted + q.y * turned + eye.shake.y, at.z * eye.near.x);
  // (A sheet at rest is at 1: there it is as large as the page, to the pixel.)
  float w = max(0.05, 1 - (at.z - 1) / kEye);
  o.position = float4(at.x * 2 / s.stage.x, at.y * 2 / s.stage.y, clamp(0.5 - at.z / 4000, 0.01, 0.99) * w, w);
  return o;
}

static float noise1(float x) {
  float i = floor(x), f = fract(x);
  f = f * f * (3 - 2 * f);
  return mix(fract(sin(i * 12.9898) * 43758.5453), fract(sin((i + 1) * 12.9898) * 43758.5453), f);
}

// How much of a point is inside the round corners of its box.
static float inside(float2 uv, float2 size, float radius) {
  float2 q = abs(uv - 0.5) * size - size / 2 + radius;
  return saturate(0.5 - (length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - radius));
}

// A story between its place on the paper (`front`) and its own page (`behind`).
static float4 storyInk(float2 uv, constant Sheet& s, texture2d<float> front, texture2d<float> behind, sampler look) {
  float k = s.a.y, t = saturate(k), isLead = s.c.w;
  float4 box = storyBox(s);
  float2 at = box.xy + uv * box.zw, stage = s.stage.xy;
  // The paper's words stay with the headline; what stands round them is not theirs, and is left out.
  float2 was = at - float2(0, isLead * (kWords - s.c.y) * k);
  float4 before = front.sample(look, was / stage);
  if (was.y > s.from.y + s.from.w || was.y < s.from.y) before = float4(s.paper.rgb, 1);
  float size = mix(s.c.z, 1.0, k);
  float2 shift = float2(isLead > 0 ? 0 : s.from.x * (1 - k), (s.c.y - kWords * s.c.z) * (1 - k));
  float2 to = (at - shift) / size;
  float4 after = behind.sample(look, to / stage);
  if (to.x < 0 || to.x > stage.x || to.y < 0 || to.y > stage.y) after = float4(s.paper.rgb, 1);
  float come = isLead > 0 ? part(t, 0.75, 1) : part(t, 0.1, 0.5);
  return float4(mix(before, after, come).rgb, 1) * inside(uv, box.zw, mix(14.0, 0.0, part(t, 0.85, 1)));
}

fragment float4 sheetInk(SheetPoint p [[stage_in]], constant Sheet& s [[buffer(0)]],
                         texture2d<float> front [[texture(0)]], texture2d<float> behind [[texture(1)]]) {
  constexpr sampler look(filter::linear, mip_filter::linear, address::clamp_to_edge, max_anisotropy(4));
  if (p.at.y > s.b.y) discard_fragment();
  if (p.shadow > 0) return float4(0, 0, 0, 0.1 * s.b.w * s.b.z * front.sample(look, mix(s.rect.xy, s.rect.zw, p.page)).a);
  if (int(s.a.x) == 9) return storyInk(p.uv, s, front, behind, look);
  if (int(s.a.x) == 0 && s.from.w > 0) {  // what is new spreads from a point, with a soft edge
    float far = distance(float2(p.uv.x * s.stage.x, p.uv.y * s.stage.y), s.c.yz);
    return float4(front.sample(look, p.uv).rgb, 1) * smoothstep(s.c.w - 70, s.c.w, far);
  }
  float3 n = normalize(p.normal);
  bool isFront = dot(n, float3(0, 0, kEye) - p.at) > 0;
  if (!isFront) n = -n;
  float2 on = mix(s.rect.xy, s.rect.zw, p.page);
  float4 c = front.sample(look, on);
  if (s.c.x < -2) {
    float2 q = p.uv * s.stage.xy;
    if (all(q > s.back.xy) && all(q < s.back.zw)) c = float4(s.paper.rgb, 1);
  }
  if (p.uv.y > s.b.x) c.rgb = s.c.x > 2 ? behind.sample(look, on).rgb : mix(s.paper.rgb, c.rgb, 0.42);
  if (!isFront) {
    if (s.back.w > 0) c = behind.sample(look, float2(1 - on.x, on.y));
    else c.rgb = mix(s.back.rgb, c.rgb, 0.1);
  }
  float l = clamp(dot(n, normalize(float3(-0.32, 0.42, 0.85))) / 0.85, 0.0, 1.35);
  // (Flat paper is as light as the page it stands for.)
  const float flat = normalize(float3(-0.32, 0.42, 0.85)).z / 0.85;
  l += 1 - flat;
  float light = l < 1 ? mix(0.42, 1.0, l) : 1 + (l - 1) * 0.5;
  light *= 1 - 0.35 * smoothstep(0.0, 60.0, 60 - min(60.0, s.b.y - p.at.y));
  float2 px = min(p.uv, 1 - p.uv) * float2(s.stage.x, s.stage.z);
  if (abs(s.c.x) != 1)
    c.rgb = mix(c.rgb, mix(c.rgb, float3(1, 0.965, 0.92), 0.62),
                (1 - smoothstep(0.6, 2.2, min(px.x, px.y))) * smoothstep(3.0, 40.0, p.at.z) * c.a);
  else {
    float q = (s.c.x < 0 ? 1 - p.uv.x : p.uv.x) * s.stage.x / 2;
    float fibre = noise1(p.uv.y * 300) * 4.2 + sin(p.uv.y * 37) * 0.9;
    if (q < max(1.0, fibre) + 2 && p.uv.y < s.c.y) c.rgb = float3(1, 0.97, 0.93);
  }
  // (Pictures keep their colours multiplied by how solid they are.)
  return float4(c.rgb * light * (1 - s.paper.w), c.a) * s.b.z;
}

// The roller: a cylinder that is seen from above.
static float4 rollerAt(float2 p, float2 size, float3 inkColour, float3 grain, float turned) {
  float v = (p.y / size.y) * 2 - 1;
  if (abs(v) > 1) return float4(0);
  float3 n = float3(0, -v, sqrt(max(0.0, 1 - v * v)));
  float l = dot(n, normalize(float3(-0.1, 0.62, 0.78)));
  float round = (asin(clamp(v, -1.0, 1.0)) - turned) * 14 / (2 * M_PI_F);
  float line = step(0.72, fract(round)) * step(6.0, p.x) * step(p.x, size.x - 6);
  float3 c = mix(inkColour, grain, line * 0.35) * mix(0.38, 1.06, saturate(l * 0.5 + 0.5)) + pow(max(l, 0.0), 22.0) * 0.35;
  float edge = saturate((1 - abs(v)) * size.y / 2);
  return float4(c, 1) * edge;
}

struct RollerPoint { float4 position [[position]]; float2 p; };
struct Roller { float4 stage; float4 at; float4 ink; float4 grain; };  // at: y, height, turned, how solid

vertex RollerPoint rollerPoint(uint id [[vertex_id]], constant Roller& r [[buffer(0)]]) {
  float2 q = float2(id & 1, id >> 1);
  RollerPoint o;
  o.p = float2(q.x * r.stage.x, q.y * (r.at.y + 14));
  float y = r.at.x - r.at.y / 2 + o.p.y;
  o.position = float4(q.x * 2 - 1, 1 - y / r.stage.y * 2, 0, 1);
  return o;
}
fragment float4 rollerInk(RollerPoint p [[stage_in]], constant Roller& r [[buffer(0)]]) {
  float4 c = rollerAt(p.p, float2(r.stage.x, r.at.y), r.ink.rgb, r.grain.rgb, r.at.z);
  float under = p.p.y > r.at.y ? 0.3 * (1 - (p.p.y - r.at.y) / 14) : 0;
  return (c + float4(0, 0, 0, under) * (1 - c.a)) * r.at.w;
}

// The same as a shape's look in SwiftUI.
[[stitchable]] half4 rollerLook(float2 p, half4 was, float2 size, half4 ink, half4 grain, float turned) {
  return half4(rollerAt(p, size, float3(ink.rgb), float3(grain.rgb), turned));
}
