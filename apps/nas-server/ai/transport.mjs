import http from 'node:http'
import https from 'node:https'
import tls from 'node:tls'
import {lookup} from 'node:dns/promises'
import {isIP} from 'node:net'
import {GatewayError, invalid} from './errors.mjs'

export function endpoint(value, proxy = false) {
  let url
  try { url = new URL(value) } catch { invalid() }
  if (!['http:', 'https:'].includes(url.protocol) || url.hash || url.search ||
      (!proxy && (url.username || url.password))) invalid()
  return url
}

// 用户渠道固定连接经过检查的公网 IPv4 地址，避免二次解析及重定向进入内网。
function globalIPv4(address) {
  if (isIP(address) !== 4) return false
  const [a,b,c] = address.split('.').map(Number)
  return !(a === 0 || a === 10 || a === 127 || a >= 224 ||
    (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) || (a === 192 && (b === 168 || b === 0 || (b === 88 && c === 99))) ||
    (a === 198 && (b === 18 || b === 19 || b === 51)) || (a === 203 && b === 0 && c === 113))
}
async function publicLookup(url) {
  const addresses = await lookup(url.hostname, {all:true, family:4})
  if (!addresses.length || addresses.some(({address}) => !globalIPv4(address))) invalid()
  return (_name, opts, cb) => opts.all ? cb(null, addresses) : cb(null, addresses[0].address, 4)
}
function proxyTunnel(proxy, target, signal) {
  const u = new URL(proxy)
  const authority = target.hostname + ':' + (target.port || '443')
  const headers = {host:authority}
  if (u.username || u.password) headers['proxy-authorization'] = 'Basic ' +
    Buffer.from(decodeURIComponent(u.username) + ':' + decodeURIComponent(u.password)).toString('base64')
  return new Promise((resolve,reject) => {
    const transport = u.protocol === 'https:' ? https : http
    const request = transport.request({hostname:u.hostname,port:u.port,method:'CONNECT',path:authority,headers,signal})
    request.on('error',reject)
    request.on('connect',(response,socket,head) => {
      if (response.statusCode !== 200 || head.length) {
        socket.destroy()
        return reject(new GatewayError('MODEL_UNAVAILABLE',502,'代理未能建立连接'))
      }
      resolve(tls.connect({socket,servername:target.hostname,rejectUnauthorized:true}))
    })
    request.end()
  })
}
export async function forward(url, {headers,body,signal,publicOnly,proxy,method='POST'}) {
  const options = {method, headers, signal, agent:false}
  if (publicOnly) options.lookup = await publicLookup(url)
  if (proxy) {
    if (url.protocol !== 'https:') invalid()
    const socket = await proxyTunnel(proxy,url,signal)
    const agent = new https.Agent({keepAlive:false,maxSockets:1})
    agent.createConnection = () => socket
    options.agent = agent
  }
  const client = url.protocol === 'https:' ? https : http
  return new Promise((resolve,reject) => {
    const req = client.request(url,options,resolve)
    req.on('error',reject)
    req.end(body)
  })
}
export async function collect(stream, limit, truncate = false) {
  const chunks = []
  let bytes = 0
  for await (const chunk of stream) {
    if (bytes + chunk.length > limit) {
      if (!truncate) throw new GatewayError('MEDIA_INPUT_INVALID',413)
      chunks.push(chunk.subarray(0,limit-bytes))
      break
    }
    chunks.push(chunk)
    bytes += chunk.length
  }
  return Buffer.concat(chunks)
}
