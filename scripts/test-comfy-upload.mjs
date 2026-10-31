import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
const require=createRequire(import.meta.url),{build}=createRequire(require.resolve('vite/package.json'))('esbuild');
const q=globalThis.__comfyUpload={posts:[],reads:[],bytes:new Uint8Array(Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScLbtAAAAABJRU5ErkJggg==','base64')),mime:'image/png'};
const mocks={
 './http':`const q=globalThis.__comfyUpload;export const trimBase=s=>s;export const readErrorBody=async()=>'';export const xfetch=async(url,init)=>{if(!url.endsWith('/upload/image'))throw Error('本地资产URL不得经HTTP网关读取');const file=init.body.get('image');q.posts.push({url,bytes:new Uint8Array(await file.arrayBuffer()),mime:file.type,name:file.name});return new Response(JSON.stringify({name:'uploaded.bin'}),{status:200,headers:{'Content-Type':'application/json'}})};`,
 './assetFiles':`export const fetchBytes=async src=>{const q=globalThis.__comfyUpload;q.reads.push(src);return {bytes:q.bytes,mime:q.mime}};`,
};
try{
 const built=await build({entryPoints:['src/core/services/comfy.ts'],bundle:true,write:false,platform:'node',format:'cjs',logLevel:'silent',plugins:[{name:'上传IO隔离',setup(b){b.onResolve({filter:/.*/},a=>Object.hasOwn(mocks,a.path)?{path:a.path,namespace:'io'}:undefined);b.onLoad({filter:/.*/,namespace:'io'},a=>({contents:mocks[a.path],loader:'js'}));}}]});
 const m={exports:{}};new Function('module','exports','require',built.outputFiles[0].text)(m,m.exports,require);const api=m.exports;
 const source='http://asset.localhost/C%3A%5Cassets%5Cframe.png';
 await api.uploadImageToComfy('http://local:8909',source);assert.deepEqual(q.posts.at(-1).bytes,q.bytes,'原图库assetURL上传必须保持实际PNG字节，不能变0字节');assert.ok(q.reads.includes(source));
 q.mime='video/mp4';await api.uploadVideoToComfy('http://local:8909','C:/assets/clip.mp4');assert.deepEqual(q.posts.at(-1).bytes,q.bytes);assert.equal(q.posts.at(-1).mime,'video/mp4');
 q.mime='audio/wav';await api.uploadAudioToComfy('http://local:8909','asset://localhost/audio.wav');assert.deepEqual(q.posts.at(-1).bytes,q.bytes);
 q.mime='image/png';const encoded='data:image/png;base64,'+Buffer.from(q.bytes).toString('base64');await api.uploadImageToComfy('http://local:8909',encoded);assert.deepEqual(q.posts.at(-1).bytes,q.bytes);
 const submitted=q.posts.length;q.bytes=new Uint8Array();await assert.rejects(api.uploadImageToComfy('http://local:8909',source),/空|字节|读取/);assert.equal(q.posts.length,submitted,'空文件必须上传前拒绝');
 console.log('通过：原Comfy上传器复用本地资产字节层，PNG/视频/音频/数据URL字节保持、空文件零上传（隔离IO）。');
}finally{delete globalThis.__comfyUpload;}
