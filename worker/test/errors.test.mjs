import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.mjs';

const base = 'https://catalog.test/v1/machine-configs';
const config = { vendor: 'DMIT', model: 'LAX', cpu: '2C', memory: '1G', disk: '20G', bandwidth: '100M', traffic: '1T', renewalCycle: '月付', renewalAmount: '9.99', currency: 'USD', submittedByNickname: 'tester' };
const post = (body) => new Request(base, { method: 'POST', body });

test('invalid input is answered with a readable 400 and CORS headers', async () => {
  const cases = [
    [post('{}'), '所有配置字段均为必填项'],
    [post(JSON.stringify({ ...config, model: 'x'.repeat(121) })), '字段不能超过 120 个字符'],
    [post('{'), '请求 JSON 格式不正确'],
    [new Request(`${base}/exact`), '所有配置字段均为必填项'],
    [new Request(`${base}/submitted`), '所有配置字段均为必填项'],
  ];
  for (const [request, message] of cases) {
    const response = await worker.fetch(request, { DB: {} });
    assert.equal(response.status, 400);
    assert.equal(response.headers.get('Access-Control-Allow-Origin'), 'https://www.nodeseek.com');
    assert.equal((await response.json()).error, message);
  }
});

test('database failures are answered with a generic 500', async (t) => {
  t.mock.method(console, 'error', () => {});
  const DB = { prepare() { throw new Error('D1_ERROR: no such table: machine_configs'); } };
  for (const request of [post(JSON.stringify(config)), new Request(`${base}/search?vendor=dmit`), new Request('https://catalog.test/v1/public/summary')]) {
    const response = await worker.fetch(request, { DB });
    assert.equal(response.status, 500);
    assert.deepEqual(await response.json(), { error: '服务暂时不可用，请稍后重试' });
  }
});
