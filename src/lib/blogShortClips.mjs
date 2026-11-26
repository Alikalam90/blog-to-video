export async function generateSceneClip(scene, model, generateClip) {
    if (!scene.visual.trim() || !model) throw new Error('Enter a visual prompt and choose a local video model.');
    const prompt = [
        scene.visual.trim(),
        'Scene topic: ' + scene.headline.trim(),
        'Voiceover context: ' + scene.narration.trim(),
        'Show a single clear shot of the described subject and action. Vertical framing. No captions or titles.',
    ].join('\n');
    const result = await generateClip({ model, prompt });
    if (!result?.id || !result.url?.startsWith('file:')) {
        throw new Error('Wan2GP did not return a local video.');
    }
    scene.clip = result.id;
    scene.clipUrl = result.url;
}
