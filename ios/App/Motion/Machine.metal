// The printing press in space. Everything about a moment comes from `World` and `Body`.
#include <metal_stdlib>
using namespace metal;

struct Corner { float4 p; float4 n; float4 uv; };  // p.w: of what it is made
struct Body { float4x4 model; float4 tint; float4 more; };  // tint.w: 1, its own colour. more.x: 1, it is printed on
struct World {
  float4x4 view;
  float4x4 sun;
  float4 eye;
  float4 toSun;
  float4 sunlight;
  float4 sky;
  float4 ground;
  float4 fog;
  float4 air;  // where the fog begins and ends, how far the web has run, and one more
  float4 colour[8];  // w: how rough
  float4 metal[8];
};

struct Lit {
  float4 position [[position]];
  float3 at;
  float3 n;
  float2 uv;
  float4 inSun;
  float4 tint;
  float printed;
  int of [[flat]];
};

vertex Lit machinePoint(uint id [[vertex_id]], uint nth [[instance_id]], constant Corner* corners [[buffer(0)]],
                        constant Body* bodies [[buffer(1)]], constant World& w [[buffer(2)]]) {
  constant Corner& c = corners[id];
  constant Body& b = bodies[nth];
  float4 at = b.model * float4(c.p.xyz, 1);
  Lit o;
  o.at = at.xyz;
  o.position = w.view * at;
  o.n = (b.model * float4(c.n.xyz, 0)).xyz;
  o.uv = c.uv.xy;
  o.inSun = w.sun * at;
  o.tint = b.tint;
  o.printed = b.more.x;
  o.of = int(c.p.w);
  return o;
}

struct Shaded { float4 position [[position]]; };
vertex Shaded machineShade(uint id [[vertex_id]], uint nth [[instance_id]], constant Corner* corners [[buffer(0)]],
                           constant Body* bodies [[buffer(1)]], constant World& w [[buffer(2)]]) {
  Shaded o;
  o.position = w.sun * (bodies[nth].model * float4(corners[id].p.xyz, 1));
  return o;
}

static float toScreen(float c) { return c <= 0.0031308 ? c * 12.92 : 1.055 * pow(min(c, 1.0), 1 / 2.4) - 0.055; }
static float toLight(float c) { return c <= 0.04045 ? c / 12.92 : pow((c + 0.055) / 1.055, 2.4); }

fragment float4 machineInk(Lit p [[stage_in]], constant World& w [[buffer(2)]], texture2d<float> print [[texture(0)]],
                           depth2d<float> shade [[texture(1)]]) {
  constexpr sampler look(filter::linear, mip_filter::linear, address::repeat, max_anisotropy(4));
  constexpr sampler near(filter::linear, address::clamp_to_edge, compare_func::less_equal);
  float3 v = normalize(w.eye.xyz - p.at), n = normalize(p.n);
  if (dot(n, v) < 0) n = -n;
  float3 colour = p.tint.w > 0 ? p.tint.xyz : w.colour[p.of].xyz;
  if (p.printed > 0) {
    float4 c = print.sample(look, float2(p.uv.x, 1 - p.uv.y - w.air.z));
    colour = float3(toLight(c.x), toLight(c.y), toLight(c.z));
  }
  // The reel's ends show how it is wound.
  if (p.of == 7) colour *= 1 - 0.4 * smoothstep(0.55, 1.0, abs(fract(p.uv.x) * 2 - 1));
  float rough = w.colour[p.of].w, metal = w.metal[p.of].x;
  float3 l = w.toSun.xyz;
  float facing = saturate(dot(n, l));

  float3 s = p.inSun.xyz / p.inSun.w;
  float2 at = float2(s.x * 0.5 + 0.5, 0.5 - s.y * 0.5);
  float lit = 0;
  for (int y = -1; y <= 1; y++)
    for (int x = -1; x <= 1; x++)
      lit += shade.sample_compare(near, at + float2(x, y) * (1.3 / 1024), s.z - 0.0022 - 0.003 * (1 - facing));
  lit = at.x < 0 || at.x > 1 || at.y < 0 || at.y > 1 ? 1 : lit / 9;

  float3 h = normalize(l + v);
  float a = rough * rough, power = 2 / (a * a) - 2;
  float shine = pow(saturate(dot(n, h)), power) * (power + 2) / 8;
  float3 mirror = mix(float3(0.04), colour, metal);
  float3 around = mix(w.ground.xyz, w.sky.xyz, n.y * 0.5 + 0.5);
  float3 sun = w.sunlight.xyz * (facing * lit);
  float3 back = w.sky.xyz * (0.16 * saturate(dot(n, normalize(float3(20, 8, -14)))));
  float3 c = colour * (around + sun + back) * ((1 - metal) / M_PI_F) + mirror * (sun * (shine * 0.32) + around * 0.3);
  c = mix(c, w.fog.xyz, smoothstep(w.air.x, w.air.y, distance(w.eye.xyz, p.at)));
  return float4(toScreen(c.x), toScreen(c.y), toScreen(c.z), 1);
}
