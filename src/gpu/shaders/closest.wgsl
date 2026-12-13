// Shared by the self-collision kernels that measure contacts (prepended after common.wgsl). CPU twin
// in src/sim/selfCollision.ts.

// The closest point to `p` on triangle a, b, c and its barycentric weights (Ericson, "Real-Time
// Collision Detection", 5.1.5). CPU twin: `closestOnTriangle`.
struct Closest {
  q: vec3<f32>,
  bary: vec3<f32>,
}

fn closestOnTriangle(p: vec3<f32>, a: vec3<f32>, b: vec3<f32>, c: vec3<f32>) -> Closest {
  let ab = b - a;
  let ac = c - a;
  let ap = p - a;
  var out: Closest;
  let d1 = dot(ab, ap);
  let d2 = dot(ac, ap);
  if (d1 <= 0.0 && d2 <= 0.0) {
    out.bary = vec3<f32>(1.0, 0.0, 0.0);
    out.q = a;
    return out;
  }
  let bp = p - b;
  let d3 = dot(ab, bp);
  let d4 = dot(ac, bp);
  if (d3 >= 0.0 && d4 <= d3) {
    out.bary = vec3<f32>(0.0, 1.0, 0.0);
    out.q = a + ab;
    return out;
  }
  let vc = d1 * d4 - d3 * d2;
  if (vc <= 0.0 && d1 >= 0.0 && d3 <= 0.0) {
    let v = d1 / (d1 - d3);
    out.bary = vec3<f32>(1.0 - v, v, 0.0);
    out.q = a + v * ab;
    return out;
  }
  let cp = p - c;
  let d5 = dot(ab, cp);
  let d6 = dot(ac, cp);
  if (d6 >= 0.0 && d5 <= d6) {
    out.bary = vec3<f32>(0.0, 0.0, 1.0);
    out.q = a + ac;
    return out;
  }
  let vb = d5 * d2 - d1 * d6;
  if (vb <= 0.0 && d2 >= 0.0 && d6 <= 0.0) {
    let w = d2 / (d2 - d6);
    out.bary = vec3<f32>(1.0 - w, 0.0, w);
    out.q = a + w * ac;
    return out;
  }
  let va = d3 * d6 - d5 * d4;
  if (va <= 0.0 && d4 - d3 >= 0.0 && d5 - d6 >= 0.0) {
    let w = (d4 - d3) / (d4 - d3 + (d5 - d6));
    out.bary = vec3<f32>(0.0, 1.0 - w, w);
    out.q = a + (1.0 - w) * ab + w * ac;
    return out;
  }
  let denom = 1.0 / (va + vb + vc);
  let v = vb * denom;
  let w = vc * denom;
  out.bary = vec3<f32>(1.0 - v - w, v, w);
  out.q = a + v * ab + w * ac;
  return out;
}
