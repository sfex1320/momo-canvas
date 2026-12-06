import assert from 'node:assert/strict';
import test from 'node:test';
import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';
import { fixture } from './fixture.mjs';
import { handleAssistantSources } from '../assistant-sources.mjs';

test('助手读取要求登录并拒绝本机、内网和含鉴权的地址', async t => {
  const server = await fixture(t);
  const user = await server.user('assistant-source-user');
  const path = '/api/sources/read';
  const denied = await server.call('POST', path, { url: 'https://example.com/' });
  assert.equal(denied.status, 401);
  const urls = ['https://127.0.0.1/', 'https://0x7f000001/', 'https://[::1]/', 'https://10.0.0.1/',
    'https://machine.local/', 'https://user:password@example.com/', 'https://example.com/?token=private', 'file:///G:/test.txt'];
  for (const url of urls) assert.equal((await server.call('POST', path, { url }, user.token)).status, 400, url);
});

test('读取公开网页时重新验证跳转地址并返回正文', async () => {
  const visited = [];
  const session = [];
  const response = new EventEmitter();
  const request = async (url, options) => {
    assert.equal(options.publicOnly, true);
    visited.push(url.href);
    const redirect = url.pathname === '/';
    const stream = Readable.from(redirect ? [] : [Buffer.from('<article>分镜参考资料</article>')]);
    stream.statusCode = redirect ? 302 : 200;
    stream.headers = redirect ? { location: 'https://example.org/article' } : { 'content-type': 'text/html; charset=utf-8' };
    return stream;
  };
  await handleAssistantSources({ parts: ['api', 'sources', 'read'], req: { method: 'POST' }, res: response,
    body: async () => ({ url: 'https://example.com/' }), assertSession: () => session.push('checked'),
    json: (status, payload) => session.push(status, payload) }, request);
  assert.deepEqual(visited, ['https://example.com/', 'https://example.org/article']);
  assert.deepEqual(session, ['checked', 200, { contentType: 'text/html; charset=utf-8', text: '<article>分镜参考资料</article>' }]);
});
