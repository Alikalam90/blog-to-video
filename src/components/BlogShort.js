import { generateSceneClip } from '../lib/blogShortClips.mjs';
import './BlogShort.css';

export function extractArticle(html) {
    const template = document.createElement('template');
    template.innerHTML = html;
    const content = template.content;
    const title = content.querySelector('h1, title')?.textContent.trim() || '';
    const body = content.querySelector('article') || content.querySelector('main') || content;
    body.querySelectorAll('nav, aside, footer, script, style, noscript, form, [hidden]').forEach(node => node.remove());
    const paragraphs = [...body.querySelectorAll('p, h2, h3, li, blockquote')]
        .filter(node => !node.querySelector('p, li, blockquote'))
        .map(node => node.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const text = paragraphs.join('\n\n');
    if (text.length < 100) throw new Error('Article text could not be extracted. Paste it below.');
    return [title, text].filter(Boolean).join('\n\n').slice(0, 24000);
}

export function BlogShort() {
    const panel = document.createElement('section');
    panel.className = 'blog-short';
    panel.innerHTML = `
        <div class="blog-short-main">
            <h1>Blog to Short</h1>
            <div class="blog-short-columns">
                <div class="blog-short-editor">
                    <label>Blog URL <input data-url type="url" placeholder="https://example.com/article"></label>
                    <button data-load type="button">Load article</button>
                    <label>Article text <textarea data-article rows="5" maxlength="24000" placeholder="Or paste the article here"></textarea></label>
                    <label>Ollama model <select data-model></select></label>
                    <button data-refresh type="button">Refresh models</button>
                    <button data-generate type="button" class="blog-short-primary">Generate Short</button>
                    <button data-plan type="button">Write script only</button>
                    <button data-video-refresh type="button" hidden>Refresh local video models</button>
                    <button data-clips type="button" hidden>Generate missing local clips</button>
                    <p data-video-status></p>
                    <div data-scenes class="blog-short-scenes"></div>
                </div>
                <div class="blog-short-output">
                    <div class="blog-short-preview"><video data-preview controls hidden></video><span data-placeholder>Rendered preview</span></div>
                    <div class="blog-short-actions">
                        <button data-render type="button" class="blog-short-primary">Render Short</button>
                        <button data-save type="button">Save MP4</button>
                        <button data-cancel type="button" hidden>Cancel</button>
                    </div>
                </div>
            </div>
            <p data-status class="blog-short-status" role="status" aria-live="polite"></p>
        </div>`;
    const find = name => panel.querySelector('[data-' + name + ']');
    const bridge = window.blogShort;
    let scenes = [];
    let busy = false;
    let previewUrl;
    function invalidatePreview() {
        if (!previewUrl) return;
        URL.revokeObjectURL(previewUrl);
        previewUrl = undefined;
        const preview = find('preview');
        preview.removeAttribute('src');
        preview.load();
        preview.hidden = true;
        const placeholder = find('placeholder');
        placeholder.textContent = 'Render again to preview your changes';
        placeholder.hidden = false;
        find('save').disabled = true;
    }
    const status = (message, failed = false) => {
        find('status').textContent = message;
        find('status').classList.toggle('is-error', failed);
    };
    const update = () => {
        for (const input of panel.querySelectorAll('button, input, select, textarea')) {
            input.disabled = busy;
        }
        find('plan').disabled ||= !find('model').value;
        find('generate').disabled ||= !find('model').value;
        find('render').disabled ||= !scenes.length;
        find('clips').disabled ||= !scenes.some(scene => !scene.clip);
        for (const card of find('scenes').children) {
            card.querySelector('[data-clip]').disabled ||= !card.querySelector('[data-video-model]').value;
        }
        find('save').disabled ||= !previewUrl;
        find('cancel').disabled = false;
    };
    const run = async (message, action, cancellable = false) => {
        if (busy) return;
        busy = true;
        update();
        find('cancel').hidden = !cancellable;
        status(message);
        try {
            status(await action());
        } catch (error) {
            const message = error.message.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, '');
            status(message, message !== 'Cancelled.');
        } finally {
            busy = false;
            find('cancel').hidden = true;
            update();
        }
    };
    const refresh = () => run('Connecting to Ollama…', async () => {
        const models = await bridge.models();
        const selected = find('model').value;
        find('model').replaceChildren(...models.map(model => new Option(model)));
        if (models.includes(selected)) find('model').value = selected;
        return models.length ? '' : 'No local models found. Pull a model in Ollama, then refresh.';
    });
    async function refreshVideoModels() {
        const notice = find('video-status');
        try {
            const { models, error } = await bridge.videoModels();
            for (const select of find('scenes').querySelectorAll('[data-video-model]')) {
                const previous = select.value;
                select.replaceChildren(new Option('Choose a local model', ''), ...models.map(item => {
                    const option = new Option(item.name + (item.availabilityNote ? ' (downloads on first use)' : ''), item.id);
                    option.disabled = !item.ready;
                    option.title = item.unavailableReason || item.availabilityNote || '';
                    return option;
                }));
                if (models.some(item => item.id === previous && item.ready)) select.value = previous;
            }
            notice.textContent = error || (models.some(item => item.ready) ? '' : 'No compatible local text-to-video models found.');
        } catch {
            notice.textContent = 'Could not list local video models. Check Wan2GP in Settings → Local Models.';
        }
        update();
    }
    find('video-refresh').onclick = () => run('Checking local video models…', async () => {
        await refreshVideoModels();
        return '';
    });
    function showScenes() {
        const cards = scenes.map((scene, index) => {
            const card = document.createElement('fieldset');
            card.innerHTML = `
                <legend>Scene ${index + 1}</legend>
                <label>On-screen headline <input data-field="headline" maxlength="80"></label>
                <label>Voiceover <textarea data-field="narration" rows="3" maxlength="450"></textarea></label>
                <details>
                    <summary>Optional AI clip</summary>
                    <label>Visual prompt <textarea data-field="visual" rows="2" maxlength="800"></textarea></label>
                    <label>Local video model <select data-video-model></select></label>
                    <button data-clip type="button">Generate local clip</button>
                    <button data-remove type="button">Use motion graphics</button>
                    <span data-mode></span>
                    <video class="blog-short-scene-preview" data-clip-preview controls preload="none" hidden></video>
                </details>`;
            for (const input of card.querySelectorAll('[data-field]')) {
                const key = input.dataset.field;
                input.value = scene[key];
                input.oninput = () => {
                    scene[key] = input.value;
                    if (key !== 'visual') invalidatePreview();
                };
            }
            const model = card.querySelector('[data-video-model]');
            model.append(new Option('Choose a local model', ''));
            model.onchange = update;
            const mode = card.querySelector('[data-mode]');
            const clipPreview = card.querySelector('[data-clip-preview]');
            const refreshMode = () => {
                mode.textContent = scene.clip ? 'Local clip attached' : 'Motion graphics';
                clipPreview.hidden = !scene.clip;
                if (scene.clip) clipPreview.src = scene.clipUrl;
                else if (clipPreview.hasAttribute('src')) {
                    clipPreview.removeAttribute('src');
                    clipPreview.load();
                }
            };
            card.querySelector('[data-remove]').onclick = () => {
                if (scene.clip) invalidatePreview();
                scene.clip = null;
                scene.clipUrl = null;
                refreshMode();
                update();
            };
            const generateClip = async () => {
                try {
                    status('Generating local clip for scene ' + (index + 1) + '…');
                    await generateSceneClip(scene, model.value, bridge.generateClip);
                    invalidatePreview();
                    card.querySelector('details').open = true;
                    refreshMode();
                } catch (error) {
                    throw new Error('Scene ' + (index + 1) + ': ' + error.message);
                }
            };
            card.querySelector('[data-clip]').onclick = () => run('', async () => {
                await generateClip();
                return 'Scene ' + (index + 1) + ' clip ready to preview.';
            });
            refreshMode();
            return { card, scene, model, generateClip };
        });
        find('scenes').replaceChildren(...cards.map(({ card }) => card));
        find('clips').hidden = false;
        find('video-refresh').hidden = false;
        find('clips').onclick = () => run('', async () => {
            const missing = cards.filter(({ scene }) => !scene.clip);
            if (missing.some(({ model }) => !model.value)) {
                throw new Error('Choose a local video model for each missing scene, or generate a single clip.');
            }
            for (const { generateClip } of missing) await generateClip();
            return 'Scene clips ready. Preview each clip before rendering.';
        });
    }
    async function loadArticle() {
        try {
            find('article').value = extractArticle(await bridge.article(find('url').value.trim()));
        } catch (error) {
            if (error.message.endsWith('Cancelled.')) throw error;
            throw new Error('Could not load this article. Paste its text to continue.');
        }
    }
    find('load').onclick = () => run('Loading article…', async () => {
        await loadArticle();
        return 'Article loaded.';
    }, true);
    find('refresh').onclick = refresh;
    async function writeScript() {
        if (!find('article').value.trim() && find('url').value.trim()) {
            await loadArticle();
        }
        scenes = await bridge.plan({ article: find('article').value, model: find('model').value });
        invalidatePreview();
        showScenes();
        await refreshVideoModels();
        return 'Script ready. Edit the scenes or render the Short.';
    }
    async function renderShort() {
        const bytes = await bridge.render(scenes);
        const next = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: 'video/mp4' }));
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = next;
        find('preview').src = previewUrl;
        find('preview').hidden = false;
        find('placeholder').hidden = true;
        return 'Preview ready. Save MP4 to export this render.';
    }
    find('plan').onclick = () => run('Writing script with Ollama…', writeScript, true);
    find('render').onclick = () => run('Preparing render…', renderShort, true);
    find('generate').onclick = () => run('Writing script with Ollama…', async () => {
        await writeScript();
        return renderShort();
    }, true);
    find('save').onclick = () => run('Choose where to save the MP4…', async () =>
        await bridge.save() ? 'MP4 saved.' : '');
    find('cancel').onclick = () => bridge.cancel().catch(error => status(error.message, true));
    bridge.onProgress(message => status(message));
    refresh();
    return panel;
}
