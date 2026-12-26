// Reads the rooms' models (public/room-models/, written by scripts/extract-models.py): only as much of glTF as those use

export type Accessor = {
  bufferView: number
  byteOffset?: number
  componentType: number
  normalized?: boolean
  count: number
  type: 'SCALAR' | 'VEC2' | 'VEC3' | 'VEC4'
  min?: number[]
  max?: number[]
}
export type Material = {
  alphaMode: 'OPAQUE' | 'MASK' | 'BLEND'
  doubleSided?: boolean
  pbrMetallicRoughness: {
    baseColorFactor?: number[]
    baseColorTexture?: { index: number; extensions: { KHR_texture_transform: { scale: number[] } } }
  }
  extensions?: { KHR_materials_unlit?: object }
  extras?: { add?: true; env?: true }
}
export type Gltf = {
  nodes: { translation: number[]; scale: number[] }[]
  meshes: { primitives: { attributes: Record<string, number>; indices: number; material: number }[] }[]
  materials: Material[]
  samplers: { wrapS: number }[]
  textures: { sampler: number; extensions: { EXT_texture_webp: { source: number } } }[]
  images: { bufferView: number; mimeType: string }[]
  accessors: Accessor[]
  bufferViews: { byteOffset: number; byteLength: number; byteStride?: number; target?: number }[]
}
export type Model = { gltf: Gltf; view: (n: number) => Uint8Array<ArrayBuffer> }

// The files are zipped, but a server may have unzipped one on the way by saying it's its Content-Encoding
export const unzip = async (file: Uint8Array<ArrayBuffer>) =>
  file[0] === 0x1f && file[1] === 0x8b
    ? new Uint8Array(
        await new Response(new Blob([file]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer(),
      )
    : file

export const parseGlb = (file: Uint8Array<ArrayBuffer>): Model => {
  const v = new DataView(file.buffer, file.byteOffset, file.byteLength)
  if (file.length < 20 || v.getUint32(0, true) !== 0x46546c67 || v.getUint32(8, true) !== file.length)
    throw new Error('Not a whole .glb file')
  const size = v.getUint32(12, true)
  const gltf = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + size))) as Gltf
  const binary = file.subarray(28 + size)
  return {
    gltf,
    view: (n) => {
      const { byteOffset, byteLength } = gltf.bufferViews[n]
      return binary.subarray(byteOffset, byteOffset + byteLength)
    },
  }
}
