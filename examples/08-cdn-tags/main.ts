// withCdnTags(): tag a page for the CDN, keep previews and signed-in pages private.
import assert from 'node:assert/strict';
import { withCdnTags, type CdnTagOptions } from '@exponentialcms/edge';
import { show } from '../_mock/site.js';

const html = () => new Response('<h1>News</h1>', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'public, s-maxage=300' } });
const visitor = new Request('https://www.example.com/news');

// a public page: the tags of its queries in the CDN's header (Cloudflare by default)
const page = withCdnTags(html(), ['ez-all', 'c58', 'l60'], 'cloudflare', { request: visitor });
show(page.headers.get('Cache-Tag'));
assert.equal(page.headers.get('Cache-Tag'), 'ez-all,c58,l60');
assert.equal(await page.text(), '<h1>News</h1>', 'the body is kept');

// Fastly, Netlify, Akamai
assert.equal(withCdnTags(html(), ['c1'], 'fastly').headers.get('Surrogate-Key'), 'c1');
assert.equal(withCdnTags(html(), ['c1'], 'netlify').headers.get('Netlify-Cache-Tag'), 'c1');
assert.equal(withCdnTags(html(), ['c1'], 'akamai').headers.get('Edge-Cache-Tag'), 'c1');

// tags already on the response are joined
const twice = withCdnTags(withCdnTags(html(), ['c1']), ['c2']);
assert.equal(twice.headers.get('Cache-Tag'), 'c1,c2');

// a prefix, for several sites in one zone
const options: CdnTagOptions = { request: visitor, prefix: 'blog_' };
assert.equal(withCdnTags(html(), ['c1'], 'cloudflare', options).headers.get('Cache-Tag'), 'blog_c1');

// a preview: private, no tags, Vary: Cookie
const preview = withCdnTags(html(), ['c1'], 'cloudflare', { request: new Request('https://www.example.com/news', { headers: { Cookie: 'exp_preview=exp1.abc' } }) });
assert.equal(preview.headers.get('Cache-Control'), 'private, no-store');
assert.equal(preview.headers.get('Cache-Tag'), null);
assert.equal(preview.headers.get('Vary'), 'Cookie');

// a 404 is not tagged
const missing = withCdnTags(new Response('not found', { status: 404 }), ['c1']);
assert.equal(missing.headers.get('Cache-Tag'), null);

// too many tags for one header: no tags, no-store (or your overflowCacheControl)
const many = Array.from({ length: 4000 }, (_, i) => `c${i}`);
assert.equal(withCdnTags(html(), many).headers.get('Cache-Control'), 'no-store');
assert.equal(withCdnTags(html(), many, 'cloudflare', { overflowCacheControl: 'public, max-age=60' }).headers.get('Cache-Control'), 'public, max-age=60');
