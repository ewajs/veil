// Output, once per frame: packed positions and area-weighted vertex normals, three floats per vertex,
// for renderers. CPU twin: `vertexNormals` in src/cpu/kernels.ts.

@group(0) @binding(0) var<uniform> params: Params;
@group(0) @binding(1) var<storage, read> pos: array<vec4<f32>>;
@group(0) @binding(2) var<storage, read> triangles: array<vec4<u32>>;
@group(0) @binding(3) var<storage, read> vertexTriangleStart: array<u32>;
@group(0) @binding(4) var<storage, read> vertexTriangles: array<u32>;
@group(0) @binding(5) var<storage, read_write> outPositions: array<f32>;
@group(0) @binding(6) var<storage, read_write> outNormals: array<f32>;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  let i = id.x;
  if (i >= params.vertexCount) {
    return;
  }
  var sum = vec3<f32>(0.0);
  for (var k = vertexTriangleStart[i]; k < vertexTriangleStart[i + 1u]; k++) {
    let t = triangles[vertexTriangles[k]];
    let a = pos[t.x].xyz;
    sum += cross(pos[t.y].xyz - a, pos[t.z].xyz - a);
  }
  let len = length(sum);
  let n = select(vec3<f32>(0.0), sum / len, len > 0.0);
  let p = pos[i].xyz;
  outPositions[3u * i] = p.x;
  outPositions[3u * i + 1u] = p.y;
  outPositions[3u * i + 2u] = p.z;
  outNormals[3u * i] = n.x;
  outNormals[3u * i + 1u] = n.y;
  outNormals[3u * i + 2u] = n.z;
}
