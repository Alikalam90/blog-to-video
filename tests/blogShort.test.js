const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const https = require('node:https');
const { Readable } = require('node:stream');
const { validateScenes } = require('../electron/lib/blogShort');
const { download } = require('../electron/lib/blogShortDownload');
const { makeAss, waveDuration } = require('../electron/lib/blogShortRender');

test('captions use measured audio timing and treat ASS overrides as text', () => {
    const ass = makeAss('{\\pos(0,0)}', ['First caption', 'Second caption'], [1.2, 1.35], 0, 3);
    assert.match(ass, /Dialogue: 0,0:00:00\.00,0:00:01\.20,Caption,.*First caption/);
    assert.match(ass, /Dialogue: 0,0:00:01\.20,0:00:02\.55,Caption,.*Second caption/);
    assert.match(ass, /｛＼pos\(0,0\)｝/);
});

test('reads the duration of a Windows PCM WAV', () => {
    const wave = Buffer.alloc(2044);
    wave.write('RIFF', 0);
    wave.write('WAVEfmt ', 8);
    wave.writeUInt32LE(16, 16);
    wave.writeUInt32LE(1000, 28);
    wave.write('data', 36);
    wave.writeUInt32LE(2000, 40);
    assert.equal(waveDuration(wave), 2);
    assert.throws(() => waveDuration(Buffer.alloc(14)), /usable narration/);
});

test('rejects incomplete scene plans before speech or rendering', () => {
    const scene = { headline: 'Title', narration: 'Narration', visual: 'Prompt' };
    assert.throws(() => validateScenes([scene]), /3–6 scenes/);
    assert.throws(() => validateScenes([scene, scene, { ...scene, narration: ' ' }]), /required field/);
    assert.equal(validateScenes([scene, scene, scene])[0].clip, null);
});

test('article fetch rejects loopback and non-web URLs', async () => {
    const options = { signal: AbortSignal.timeout(1000), maxBytes: 100, type: /text/ };
    await assert.rejects(download('http://127.0.0.1', options), /public URL/);
    await assert.rejects(download('file:///example', options), /public HTTP or HTTPS/);
});

test('article download requires an HTML response', async (t) => {
    const url = 'https://8.8.8.8/article';
    const body = Buffer.from('<html>Article</html>');
    let type = 'text/html';
    t.mock.method(https, 'get', (_url, _options, receive) => {
        const response = Readable.from([body]);
        response.statusCode = 200;
        response.headers = { 'content-type': type };
        receive(response);
        return new EventEmitter();
    });
    const options = { signal: AbortSignal.timeout(1000), maxBytes: 100, type: /^text\/html/ };
    assert.deepEqual(await download(url, options), body);
    type = 'video/mp4';
    await assert.rejects(download(url, options), /unsupported response/);
});
