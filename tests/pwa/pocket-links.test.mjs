import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { extractPocketActivityId as parse, pocketHash, pocketRouteId, MAX_SHARE_LENGTH } from '../../pwa/src/pocket/links.ts'
import { receive } from '../../pwa/src/pocket/shareTarget.ts'
import { parsePocketQr } from '../../pwa/src/directClients.ts'

const id = 123456789012345
const h5 = 'https://h5.pocketuni.net/share/activityDetail?activityId=' + id
const pu = 'puapp://pocketuni.net/share?'
const ext = data => pu + 'ExtPar=' + encodeURIComponent(JSON.stringify(data))
const wrap = (url, encoding = 'base64url') => pu + 'param=' + encodeURIComponent(Buffer.from(JSON.stringify({ url })).toString(encoding))

test('PU shares work as URLs, WeChat chat text, QR codes or a copied Nishi link', () => {
  const links = [
    h5, h5.replace('https:', 'http:'), h5.replace('/share', '/#/share'), h5.replace('?activityId=', '/?sid=12&ACTIVITYID='),
    '【PU 口袋】活动邀请：' + h5 + '&sid=123，快来看看吧！', '点此 👉 ' + h5 + '。',
    'https://h5.pocketuni.net/share/activityDetail?sid=3&amp;activityId=' + id,
    pu + 'activityId=' + id, 'nishi://pocket?activityId=' + id, 'nishi://pocket/event/' + id,
    'nishi://pocket/activity/' + id, 'xyhui://event/' + id, 'xyhui://activity/' + id + '/1700000000',
    'https://app.nishiapp.app/' + pocketHash(id), 'https://app.nishiapp.app/#pocket?activityId=' + id,
    'https://app.nishiapp.app/?puActivityId=' + id, 'https://app.nishiapp.app/?from=wechat' + pocketHash(id),
    'https://app.nishiapp.app/' + pocketHash(id) + '?from=group',
    ext({ redirect_type: 'event', relation_id: String(id) }), ext({ redirect_url: h5 }),
    wrap(h5, 'base64url'), wrap(h5, 'base64'), wrap(ext({ relation_id: id })),
  ]
  for (const link of links) {
    assert.equal(parse('  ' + link + '  '), id, link)
    assert.equal(parsePocketQr(link).activityId, id, link)
  }
  assert.equal(parse('https://campus.example/sub/#pocket/activity/33', 'https://campus.example'), 33)
  assert.equal(pocketRouteId(pocketHash(id)), id)
})

test('PU never treats an unrelated link, identity code, malformed payload or unsafe number as an activity', () => {
  const invalid = [
    undefined, null, {}, '', 'activityId=33', '33', 'xyhui://user/123/1010/name', 'xyhui://wrong/32',
    'nishi://other/activity/33', 'nishi://pocket/activity/000', 'https://invalid.example/' + pocketHash(33),
    h5.replace('share/activityDetail', 'share/weibo'), h5.replace('.net/', '.net.attacker.example/'),
    h5.replace('.net/', '.net./'), h5.replace('.net/', '.net:8080/'), h5.replace('h5.', 'user@h5.'),
    h5.replace('h5.', '%68%35.'), h5.replace('h5.', 'h5\\.'), 'https://invalid.example/?url=' + h5,
    'javascript://pocket/activity/2', ext({ redirect_type: 'tribe', relation_id: id }),
    ext({ redirect_url: 'https://wrong.example/?activityId=42' }), wrap(wrap(wrap(wrap(h5)))),
    pu + 'param=!!', pu + 'ExtPar=%7B%22relation_id%22%3A', 'a'.repeat(MAX_SHARE_LENGTH) + h5,
    ...['', '-1', '0', '1e3', '1.2', '123bad', 'NaN', '9007199254740992'].map(n => h5.replace(String(id), n)),
  ]
  for (const value of invalid) assert.equal(parse(value), null, String(value).slice(0, 100))
  assert.equal(parsePocketQr('https://wrong.example/?activityId=42').kind, 'url')
  assert.equal(parsePocketQr('xyhui://user/333/1700000000/a').kind, 'user')
})

test('share target accepts form POSTs on installations below a subpath, discards the payload and redirects locally', async () => {
  const manifest = JSON.parse(readFileSync(new URL('../../pwa/public/manifest.webmanifest', import.meta.url)))
  const target = manifest.share_target
  assert.equal(target.method, 'POST')
  assert.equal(target.enctype, 'application/x-www-form-urlencoded')
  const scope = 'https://campus.example/app/'
  const redirect = async body => {
    const request = new Request(new URL(target.action, scope), { method: target.method, body })
    const response = await receive(request, scope)
    assert.equal(response.status, 303)
    return response.headers.get('location')
  }
  for (const key of ['title', 'url', 'text']) {
    assert.equal(await redirect(new URLSearchParams({ [target.params[key]]: '邀请：' + h5 + '&sid=private' })), scope + pocketHash(id))
  }
  assert.equal(await redirect(new URLSearchParams({ text: '无效分享' })), scope + '#pocket/paste')
  assert.equal(await redirect(h5), scope + '#pocket/paste')
})
