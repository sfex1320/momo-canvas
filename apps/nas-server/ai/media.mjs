import {Readable} from 'node:stream'
import {pipeline} from 'node:stream/promises'
import {classify} from './errors.mjs'

export function matchesMedia(type,b) {
  const text=(from,len)=>b.toString('ascii',from,from+len)
  const riff=text(0,4)==='RIFF'
  const mp4=text(4,4)==='ftyp'
  switch(type) {
    case 'image/png': return b.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'))
    case 'image/jpeg': return b[0]===255 && b[1]===216 && b[2]===255
    case 'image/webp': return riff && text(8,4)==='WEBP'
    case 'image/gif': return ['GIF87a','GIF89a'].includes(text(0,6))
    case 'video/mp4': case 'audio/mp4': return mp4
    case 'video/webm': return b.length>=4 && b.readUInt32BE(0)===0x1a45dfa3
    case 'audio/wav': return riff && text(8,4)==='WAVE'
    case 'audio/flac': return text(0,4)==='fLaC'
    case 'audio/ogg': return text(0,4)==='OggS'
    case 'audio/aac': return b[0]===255 && (b[1]&246)===240
    case 'audio/mpeg': return text(0,3)==='ID3' || (b[0]===255 && (b[1]&224)===224 && (b[1]&6)!==0)
    default: return false
  }
}
export async function streamMedia(r,res,type) {
  const input=r[Symbol.asyncIterator]()
  const chunks=[]
  let bytes=0
  try {
    while (bytes<16) {
      const next=await input.next()
      if (next.done) break
      chunks.push(next.value)
      bytes+=next.value.length
    }
    const prefix=Buffer.concat(chunks)
    if (!matchesMedia(type,prefix)) throw classify(500,prefix.subarray(0,65536).toString())
    res.writeHead(200,{'content-type':type,'x-content-type-options':'nosniff'})
    async function* data() {
      yield prefix
      for await (const chunk of input) yield chunk
    }
    await pipeline(Readable.from(data()),res)
  } finally {r.destroy()}
}

