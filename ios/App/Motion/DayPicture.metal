// The sky over a day, in dots: how dark each is follows from where it is, and from the time.
#include <metal_stdlib>
#include <SwiftUI/SwiftUI_Metal.h>
using namespace metal;

constant float3 kClouds[6] = {float3(0.2, 0.25, 0.13), float3(0.31, 0.19, 0.17), float3(0.42, 0.26, 0.12),
                              float3(0.62, 0.4, 0.1),  float3(0.7, 0.35, 0.14),  float3(0.8, 0.41, 0.1)};
constant float3 kCraters[4] = {float3(-0.3, -0.25, 0.3), float3(0.25, 0.1, 0.22), float3(-0.05, 0.45, 0.2),
                               float3(0.35, -0.4, 0.13)};

// sky: 0 clear, 1 cloud, 2 rain, 3 snow
static float tone(float2 p, float2 size, float hour, float moon, int sky, float t) {
  float W = size.x, H = size.y;
  bool night = hour < 6.5 || hour >= 18.5;
  float across = (hour - 6.5) / 12;
  float2 light = float2(W * (night ? 0.73 : 0.18 + 0.62 * across),
                        H * (night ? 0.39 : 0.5 - 0.22 * sin(M_PI_F * across)) + sin(t * 0.5) * 1.5);
  float R = H * (night ? 0.25 : 0.17);
  if (sky > 0)
    for (int i = 0; i < 6; i++) {
      float x = fmod(kClouds[i].x + t * 0.012 + 0.2, 1.4) - 0.2, r = kClouds[i].z * H * 1.5, b = p.y - kClouds[i].y * H;
      if (length(float2(p.x - x * W, b * 1.25)) < r) return b > r * 0.3 ? 0.34 : b > 0 ? 0.1 : 0.0;
    }
  float2 d = (p - light) / R;
  float far = length(d);
  if (far < 1) {
    if (!night) return 0;
    float edge = cos(2 * M_PI_F * moon) * sqrt(max(0.0, 1 - d.y * d.y));
    if (!(moon < 0.5 ? d.x > edge : d.x < -edge)) return 0.62;
    for (int i = 0; i < 4; i++)
      if (length(d - kCraters[i].xy) < kCraters[i].z) return 0.2;
    return 0;
  }
  if (night) {
    float k = 0.3 + 0.5 * (1 - p.y / H);
    return far < 2.7 ? k * (0.32 + 0.68 * (far - 1) / 1.7) : k;
  }
  if (far < 1.35) return 0;
  float ray = fmod(floor((atan2(d.y, d.x) / M_PI_F + 1 + fmod(t * 0.02, 2.0)) * 9), 2.0);
  if (far < 2.5 && ray > 0.5) return 0.5 * (2.6 - far);
  return 0.1 + 0.2 * (1 - p.y / H);
}

[[stitchable]] half4 daySky(float2 at, half4 was, float2 size, float4 scene, float inked, half4 ink, half4 paper) {
  const float gap = 6;
  float hour = scene.x, t = scene.w, front = inked * size.y * 1.35, solid = 0;
  int sky = int(scene.z);
  bool night = hour < 6.5 || hour >= 18.5;
  float row = floor(at.y / (gap / 2) + 0.5);
  for (int j = -1; j <= 1; j++) {
    float r = row + j, y = r * gap / 2;
    if (r < 0 || y >= size.y) continue;
    float grown = min(1.0, (front - y) / (size.y * 0.3));
    if (grown <= 0) continue;
    float shift = fmod(r, 2.0) * gap / 2, x = floor((at.x - shift) / gap + 0.5) * gap + shift;
    float2 dot = float2(x, y);
    float dark;
    float column = floor(x / 26), fall = fmod(y - t * 160 + column * 17, 44.0);
    if (fall < 0) fall += 44;
    if (sky == 2 && fmod(x + y * 0.4, 26.0) < gap && fall < 26) dark = night ? 0.0 : 0.8;
    else dark = tone(dot, size, hour, scene.y, sky, t);
    if (dark <= 0.04) continue;
    solid = max(solid, saturate(gap * 0.5 * sqrt(dark) * grown - distance(at, dot) + 0.35));
  }
  return mix(paper, ink, half(solid));
}
