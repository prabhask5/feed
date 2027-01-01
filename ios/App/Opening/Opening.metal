// What the opening has besides the press and its sheets: lead type, drops of ink, and the veils between its shots.
#include <metal_stdlib>
using namespace metal;

struct Type {
  float4 stage;  // width, height, how large a letter is, how it is turned
  float4 at;     // where it stands, from the middle, upwards; 1: lead, 0: printed
  float4 ink;
  float4 near;   // how near the eye is, how it is turned, and what it looks at
  float4 shake;
};
struct TypePoint { float4 position [[position]]; float3 n; float lead [[flat]]; };

static float4 seen(float3 p, constant Type& t) {
  float2 q = (p.xy - t.near.zw) * t.near.x;
  float c = cos(t.near.y), s = sin(t.near.y);
  q = float2(q.x * c - q.y * s, q.x * s + q.y * c) + t.shake.xy;
  float z = p.z * t.near.x, w = max(0.05, 1 - (z - 1) / 1500);
  return float4(q.x * 2 / t.stage.x, q.y * 2 / t.stage.y, clamp(0.5 - z / 4000, 0.01, 0.99) * w, w);
}

vertex TypePoint typePoint(uint id [[vertex_id]], constant float4* points [[buffer(0)]], constant Type& t [[buffer(1)]]) {
  float3 p = points[id * 2].xyz * t.stage.z;
  float c = cos(t.stage.w), s = sin(t.stage.w);
  TypePoint o;
  o.position = seen(float3(p.x * c - p.y * s, p.x * s + p.y * c, p.z) + t.at.xyz, t);
  float3 n = points[id * 2 + 1].xyz;
  o.n = float3(n.x * c - n.y * s, n.x * s + n.y * c, n.z);
  o.lead = t.at.w;
  return o;
}
fragment float4 typeInk(TypePoint p [[stage_in]], constant Type& t [[buffer(1)]]) {
  if (p.lead < 0.5) return float4(t.ink.xyz, 1);
  float l = dot(normalize(p.n), normalize(float3(-0.4, 0.6, 0.7)));
  float3 c = mix(float3(0.2, 0.17, 0.2), float3(0.66, 0.62, 0.65), saturate(l * 0.6 + 0.4));
  return float4(c + pow(max(l, 0.0), 18.0) * 0.4, 1);
}

struct Drop { float4 position [[position]]; float2 q; };
vertex Drop dropPoint(uint id [[vertex_id]], uint nth [[instance_id]], constant float4* drops [[buffer(0)]],
                      constant Type& t [[buffer(1)]]) {
  float2 q = float2(id & 1, id >> 1) * 2 - 1;
  Drop o;
  o.q = q;
  o.position = seen(drops[nth].xyz + float3(q * drops[nth].w, 0), t);
  return o;
}
fragment float4 dropInk(Drop p [[stage_in]], constant Type& t [[buffer(1)]]) {
  float r = length(p.q), edge = fwidth(r);
  return float4(t.ink.xyz, 1) * (1 - smoothstep(1 - edge, 1.0, r));
}

struct Veil { float4 stage; float4 paper; };  // stage: width, height, which veil, how far (0 to 1)
struct VeilPoint { float4 position [[position]]; float2 p; };
static float inOut(float t) {
  float x = saturate(t), y = 2 - 2 * x;
  return x < 0.5 ? 4 * x * x * x : 1 - y * y * y / 2;
}

vertex VeilPoint veilPoint(uint id [[vertex_id]], constant Veil& v [[buffer(0)]]) {
  float2 q = float2(id & 1, id >> 1);
  VeilPoint o;
  o.p = q * v.stage.xy;
  o.position = float4(q.x * 2 - 1, 1 - q.y * 2, 0, 1);
  return o;
}
fragment float4 veilInk(VeilPoint p [[stage_in]], constant Veil& v [[buffer(0)]]) {
  float2 size = v.stage.xy;
  float k = v.stage.w;
  if (v.stage.z < 0.5) return float4(v.paper.xyz, 1) * k;
  // A sheet that rises, its edge bent.
  float x = p.p.x / size.x, edge = size.y * (1 - k * mix(1.05, 1.35, x * x * 0.6 + x * 0.4));
  return float4(v.paper.xyz, 1) * saturate(p.p.y - edge);
}
// The ink opens in dots, from the middle out: what is under it is seen through them.
fragment float4 veilDots(VeilPoint p [[stage_in]], constant Veil& v [[buffer(0)]]) {
  const float wide = 34, high = wide * 0.87;
  float2 middle = v.stage.xy * float2(0.5, 0.47);
  float far = length(v.stage.xy) / 2, row = floor(p.p.y / high + 0.5), open = 0;
  for (int j = -1; j <= 1; j++) {
    float y = (row + j) * high, shift = fmod(abs(row + j), 2.0) * 0.5;
    float column = floor(p.p.x / wide - shift + 0.5);
    for (int i = -1; i <= 1; i++) {
      float2 at = float2((column + i + shift) * wide, y);
      float r = wide * 0.64 * inOut(v.stage.w * 1.75 - distance(at, middle) / far * 0.72);
      if (r > 0) open = max(open, saturate(r - distance(p.p, at) + 0.5));
    }
  }
  return float4(0, 0, 0, open);
}
