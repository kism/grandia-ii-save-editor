// Draws a room's model (glb.ts) with WebGL 2, for the /maps page
import type { Vec } from './camera.ts'
import type { Material, Model } from './glb.ts'

const VERTEX = `#version 300 es
layout(location = 0) in vec3 position;
layout(location = 1) in vec4 shade; // a normal, or a colour with the light baked in
layout(location = 2) in vec2 uv;
uniform mat4 camera;
uniform vec3 right, up;
uniform float uvUnit;
uniform bool baked, mirror;
uniform vec4 factor;
out vec4 colour;
out vec2 at;
out float ahead;
// ponytail: one soft light for every room; the game sets its own for each, in its map scripts' slot 25
const vec3 sun = vec3(0.33, 0.85, 0.41);
// The game brightens the baked colours too: by eye, against its own screenshot of Carbo's church
const float bright = 1.5;
void main() {
  gl_Position = camera * vec4(position, 1);
  ahead = gl_Position.w;
  vec3 normal = normalize(shade.xyz + vec3(0, 1e-6, 0));
  colour = factor * (baked ? vec4(min(shade.rgb * bright, 1.0), shade.a) : vec4(vec3(0.62 + 0.38 * dot(normal, sun)), 1));
  at = mirror ? vec2(dot(normal, right), -dot(normal, up)) * 0.5 + 0.5 : uv * uvUnit;
}`
const FRAGMENT = `#version 300 es
precision highp float;
in vec4 colour;
in vec2 at;
in float ahead;
uniform sampler2D image;
uniform bool cutout, solid;
uniform float layer;
out vec4 result;
void main() {
  result = texture(image, at) * colour;
  if (cutout && result.a < 0.5) discard;
  if (solid) result.a = 1.0;
  // Paths lie as little as 0.05 above the ground. The usual depth is nearly all spent close to the camera, too coarse to
  // tell them apart from further off, where they'd flicker. Plain distance is as fine everywhere: 1/128 in 24 bits
  // What lies exactly on something else (layer deep) is brought a little nearer, by less than those paths are apart
  gl_FragDepth = (ahead - layer * 0.025) / 131072.0;
}`

// The sky, on one triangle over the whole view: a picture that goes around SKY_TIMES, as on the inside of a tube, its land
// meeting its air level with the eye. Above and below it the edge's colour goes on (extract-models.py sky)
const SKY_VERTEX = `#version 300 es
uniform mat4 camera;
uniform vec3 right, up;
out vec3 towards;
void main() {
  vec2 at = vec2(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1);
  vec3 ahead = cross(up, right);
  // Back from where the camera's matrix puts each way it could look
  float across = (at.x - (camera * vec4(ahead, 0)).x) / (camera * vec4(right, 0)).x;
  towards = ahead + right * across + up * at.y / (camera * vec4(up, 0)).y;
  gl_Position = vec4(at, 0, 1);
}`
const SKY_FRAGMENT = `#version 300 es
precision highp float;
in vec3 towards;
uniform sampler2D image;
uniform float horizon;
out vec4 result;
const float times = 6.0 / 6.2831853;
void main() {
  result = vec4(texture(image, vec2(atan(towards.x, -towards.z), -towards.y / length(towards.xz)) * times + vec2(0, horizon)).rgb, 1);
}`

type Part = { vao: WebGLVertexArrayObject; count: number; type: number; material: Material; middle: Vec }
export type View = { camera: number[]; at: Vec; right: Vec; up: Vec }

export const roomView = (canvas: HTMLCanvasElement) => {
  const gl = canvas.getContext('webgl2', { alpha: false })
  if (!gl) return undefined
  const build = (vertex: string, fragment: string) => {
    const program = gl.createProgram()
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type) as WebGLShader
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost())
      throw new Error(gl.getProgramInfoLog(program) ?? 'WebGL')
    return program
  }
  const program = build(VERTEX, FRAGMENT)
  const skyProgram = build(SKY_VERTEX, SKY_FRAGMENT)
  const u = (name: string) => gl.getUniformLocation(program, name)
  const inSky = (name: string) => gl.getUniformLocation(skyProgram, name)
  const skyWhere = { camera: inSky('camera'), right: inSky('right'), up: inSky('up'), horizon: inSky('horizon') }
  const where = {
    ...{ camera: u('camera'), uvUnit: u('uvUnit'), factor: u('factor') },
    ...{
      right: u('right'),
      up: u('up'),
      baked: u('baked'),
      mirror: u('mirror'),
      cutout: u('cutout'),
      solid: u('solid'),
      layer: u('layer'),
    },
  }
  const sharp = gl.getExtension('EXT_texture_filter_anisotropic')
  gl.enable(gl.DEPTH_TEST)

  let parts: Part[] = []
  let textures: WebGLTexture[] = []
  let buffers: WebGLBuffer[] = []
  let sky: { picture: WebGLTexture; horizon: number } | undefined

  const texture = (image: ImageBitmap | undefined, wrap: number) => {
    const t = gl.createTexture()
    gl.bindTexture(gl.TEXTURE_2D, t)
    if (image) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image)
    else
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([128, 128, 128, 255]))
    gl.generateMipmap(gl.TEXTURE_2D)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap)
    if (sharp) gl.texParameteri(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 8)
    return t
  }
  const plain = texture(undefined, gl.REPEAT)

  const clear = () => {
    for (const p of parts) gl.deleteVertexArray(p.vao)
    for (const b of buffers) gl.deleteBuffer(b)
    for (const t of textures) gl.deleteTexture(t)
    if (sky) gl.deleteTexture(sky.picture)
    sky = undefined
    parts = []
    buffers = []
    textures = []
  }

  // The pictures first, as they take a while to decode; `wanted` says if this room still is by then
  const load = async ({ gltf, view }: Model, wanted: () => boolean) => {
    const images = await Promise.all(
      gltf.images.map(({ bufferView, mimeType }) =>
        createImageBitmap(new Blob([view(bufferView)], { type: mimeType }), {
          premultiplyAlpha: 'none',
          colorSpaceConversion: 'none',
        }),
      ),
    )
    if (!wanted()) return false
    clear()
    textures = gltf.textures.map((t) =>
      texture(images[t.extensions.EXT_texture_webp.source], gltf.samplers[t.sampler].wrapS),
    )
    for (const image of images) image.close()
    const buffer = (n: number, target: number) => {
      const b = gl.createBuffer()
      gl.bindBuffer(target, b)
      gl.bufferData(target, view(n), gl.STATIC_DRAW)
      buffers.push(b)
    }
    parts = gltf.meshes[0].primitives.map(({ attributes, indices, material }) => {
      const vao = gl.createVertexArray()
      gl.bindVertexArray(vao)
      const position = gltf.accessors[attributes.POSITION]
      buffer(position.bufferView, gl.ARRAY_BUFFER)
      for (const [slot, n] of [
        attributes.POSITION,
        attributes.COLOR_0 ?? attributes.NORMAL,
        attributes.TEXCOORD_0,
      ].entries()) {
        const a = gltf.accessors[n]
        const stride = gltf.bufferViews[a.bufferView].byteStride ?? 0
        gl.enableVertexAttribArray(slot)
        gl.vertexAttribPointer(
          slot,
          Number(a.type.slice(3)),
          a.componentType,
          !!a.normalized,
          stride,
          a.byteOffset ?? 0,
        )
      }
      const index = gltf.accessors[indices]
      buffer(index.bufferView, gl.ELEMENT_ARRAY_BUFFER)
      const { min = [], max = [] } = position
      const middle = [0, 1, 2].map((i) => (min[i] + max[i]) / 2) as Vec
      return { vao, count: index.count, type: index.componentType, material: gltf.materials[material], middle }
    })
    gl.bindVertexArray(null)
    return true
  }

  // Where its land ends, from the top. After load, which clears the last room's
  const setSky = (image: ImageBitmap, horizon: number) => {
    const picture = texture(image, gl.REPEAT)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
    // No smaller copies: where it comes full circle they'd show as a line
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR)
    sky = { picture, horizon }
  }

  const draw = ({ camera, at, right, up }: View) => {
    gl.viewport(0, 0, canvas.width, canvas.height)
    gl.depthMask(true)
    gl.clearColor(0, 0, 0, 1)
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT)
    if (sky) {
      gl.useProgram(skyProgram)
      gl.bindVertexArray(null)
      gl.disable(gl.BLEND)
      gl.disable(gl.DEPTH_TEST)
      gl.disable(gl.CULL_FACE)
      gl.bindTexture(gl.TEXTURE_2D, sky.picture)
      gl.uniformMatrix4fv(skyWhere.camera, false, camera)
      gl.uniform3fv(skyWhere.right, right)
      gl.uniform3fv(skyWhere.up, up)
      gl.uniform1f(skyWhere.horizon, sky.horizon)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
      gl.enable(gl.DEPTH_TEST)
    }
    gl.useProgram(program)
    gl.uniformMatrix4fv(where.camera, false, camera)
    gl.uniform3fv(where.right, right)
    gl.uniform3fv(where.up, up)
    const far = (p: Part) => Math.hypot(p.middle[0] - at[0], p.middle[1] - at[1], p.middle[2] - at[2])
    const see = parts.filter((p) => p.material.alphaMode === 'BLEND').sort((a, b) => far(b) - far(a))
    for (const { vao, count, type, material } of [...parts.filter((p) => p.material.alphaMode !== 'BLEND'), ...see]) {
      const { baseColorTexture: t, baseColorFactor = [1, 1, 1, 1] } = material.pbrMetallicRoughness
      const blend = material.alphaMode === 'BLEND'
      blend ? gl.enable(gl.BLEND) : gl.disable(gl.BLEND)
      gl.blendFunc(gl.SRC_ALPHA, material.extras?.add ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA)
      gl.depthMask(!blend)
      material.doubleSided ? gl.disable(gl.CULL_FACE) : gl.enable(gl.CULL_FACE)
      gl.bindTexture(gl.TEXTURE_2D, t ? textures[t.index] : plain)
      gl.uniform1f(where.uvUnit, t?.extensions.KHR_texture_transform.scale[0] ?? 1)
      gl.uniform4fv(where.factor, baseColorFactor)
      gl.uniform1i(where.baked, Number(!!material.extensions?.KHR_materials_unlit))
      gl.uniform1i(where.mirror, Number(!!material.extras?.env))
      gl.uniform1i(where.cutout, Number(material.alphaMode === 'MASK'))
      gl.uniform1i(where.solid, Number(!blend))
      gl.uniform1f(where.layer, material.extras?.layer ?? 0)
      gl.bindVertexArray(vao)
      gl.drawElements(gl.TRIANGLES, count, type, 0)
    }
  }

  return { load, setSky, clear, draw }
}
