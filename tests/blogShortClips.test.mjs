import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateSceneClip } from '../src/lib/blogShortClips.mjs';

test('each scene uses the selected local model and keeps its own clip', async () => {
    const first = { headline: 'Upper body', narration: 'Try a row.', visual: 'An athlete rowing' };
    const second = { headline: 'Lower body', narration: 'Try a squat.', visual: 'An athlete squatting' };
    const requests = [];
    const generate = async (request) => {
        const id = String(requests.push(request));
        return { id, url: 'file:///clips/' + id + '.mp4' };
    };
    await generateSceneClip(first, 'wan2gp:first', generate);
    await generateSceneClip(second, 'wan2gp:second', generate);
    assert.match(requests[0].prompt, /Try a row/);
    assert.match(requests[1].prompt, /Try a squat/);
    assert.deepEqual(requests.map(({ model }) => model), ['wan2gp:first', 'wan2gp:second']);
    assert.equal(first.clip, '1');
    assert.equal(second.clipUrl, 'file:///clips/2.mp4');

    await assert.rejects(generateSceneClip(second, '', generate), /choose a local video model/);
    await assert.rejects(generateSceneClip(second, 'wan2gp:second', async () => ({
        id: '3', url: 'https://example.com/clip.mp4',
    })), /did not return a local video/);
    assert.equal(second.clip, '2');
});
