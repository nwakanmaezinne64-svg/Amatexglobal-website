import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {onRequest} from '../functions/api/[[path]].js';
import worker from '../one-auth/src/index.js';
const source = path => readFileSync(new URL('../'+path, import.meta.url), 'utf8');
const request = path => new Request('https://amatexglobal.com'+path);

test('ONE and dropshipping routes remain declared together', async () => {
 const config=source('one-auth/wrangler.toml');
 for(const path of ['/api/auth/*','/api/market/*','/api/staff/roles','/api/dropship/*']) assert.ok(config.includes('amatexglobal.com'+path));
 const configResponse=await worker.fetch(request('/api/auth/config'), {DB:{}});
 assert.deepEqual(await configResponse.json(), {googleEnabled:false});
 assert.equal((await worker.fetch(request('/api/staff/roles'), {DB:{}})).status,401);
});
test('unrouted API calls receive JSON failures, not the homepage',async()=>{
 for(const path of ['/api/auth/config','/api/market/listings','/api/staff/roles','/api/dropship/products','/api/unknown']){
  const res=onRequest({request:request(path)});
  assert.equal(res.status,path==='/api/unknown'?404:503);
  assert.match(res.headers.get('content-type'),/application\/json/);
  assert.ok((await res.json()).error);
 }
});
test('shop navigation uses the connected catalogue and real basket',()=>{
 const home=source('index.html');
 assert.match(home,/href="\/dropship\/">Shop Now/);
 assert.match(home,/href="\/dropship\/#basket">Basket/);
 assert.match(home,/fetch\("\/api\/dropship\/products/);
 assert.doesNotMatch(home,/Sample smartphone listing|id="cartDrawer"/);
 assert.match(source('dropship/index.html'),/id="basket"/);
 assert.match(source('dropship/store.js'),/new URLSearchParams\(location.search\).get\("q"\)/);
});
test('crawler files and genuine not-found page are present',()=>{
 assert.match(source('robots.txt'),/Sitemap: https:\/\/amatexglobal\.com\/sitemap\.xml/);
 const sitemap=source('sitemap.xml');assert.match(sitemap,/<urlset/);assert.doesNotMatch(sitemap,/\/api\/|\/admin\/|\/payments\//);
 assert.match(source('404.html'),/Page not found/);
});
