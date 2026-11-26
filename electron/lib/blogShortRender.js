const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const fs = require('node:fs/promises');
const path = require('node:path');
const run = promisify(execFile);

function captionChunks(text) {
    return text.match(/\S+(?:\s+\S+){0,6}/g) || [];
}

function waveDuration(buffer) {
    let byteRate = 0;
    for (let offset = 12; offset + 8 <= buffer.length;) {
        const type = buffer.toString('ascii', offset, offset + 4);
        const size = buffer.readUInt32LE(offset + 4);
        if (type === 'fmt ' && size >= 16) byteRate = buffer.readUInt32LE(offset + 16);
        if (type === 'data' && byteRate && size) return size / byteRate;
        offset += 8 + size + (size % 2);
    }
    throw new Error('Windows did not return usable narration audio.');
}

function assTime(seconds) {
    const cs = Math.round(seconds * 100);
    return Math.floor(cs / 360000) + ':' + String(Math.floor(cs / 6000) % 60).padStart(2, '0')
        + ':' + String(Math.floor(cs / 100) % 60).padStart(2, '0') + '.' + String(cs % 100).padStart(2, '0');
}

function assText(text) {
    return text.replaceAll('\\', '＼').replaceAll('{', '｛').replaceAll('}', '｝').replace(/\r?\n/g, ' ');
}

function makeAss(headline, captions, durations, scene, total) {
    const duration = durations.reduce((sum, value) => sum + value, 0);
    const header = [
        '[Script Info]', 'ScriptType: v4.00+', 'PlayResX: 720', 'PlayResY: 1280', 'WrapStyle: 0',
        '[V4+ Styles]',
        'Format: Name,Fontname,Fontsize,PrimaryColour,SecondaryColour,OutlineColour,BackColour,Bold,Italic,Underline,StrikeOut,ScaleX,ScaleY,Spacing,Angle,BorderStyle,Outline,Shadow,Alignment,MarginL,MarginR,MarginV,Encoding',
        'Style: Head,Arial,66,&H00FFFFFF,&H00FFFFFF,&H0023180E,&H80000000,-1,0,0,0,100,100,0,0,1,5,0,5,65,65,0,1',
        'Style: Caption,Arial,45,&H00FFFFFF,&H00FFFFFF,&H0010141D,&H80000000,-1,0,0,0,100,100,0,0,1,6,0,2,72,72,225,1',
        'Style: Accent,Arial,28,&H00FFFFFF,&H00FFFFFF,&H0023180E,&H80000000,-1,0,0,0,100,100,4,0,1,3,0,5,60,60,0,1',
        'Style: Shape,Arial,30,&H00D5ECA7,&H00FFFFFF,&H00000000,&H00000000,0,0,0,0,100,100,0,0,1,0,0,7,0,0,0,1',
        '[Events]', 'Format: Layer,Start,End,Style,Name,MarginL,MarginR,MarginV,Effect,Text',
    ];
    const line = (start, end, style, text) =>
        'Dialogue: 0,' + assTime(start) + ',' + assTime(end) + ',' + style + ',,0,0,0,,' + text;
    const progress = String(scene + 1).padStart(2, '0') + ' / ' + String(total).padStart(2, '0');
    const width = Math.round(460 * (scene + 1) / total);
    header.push(line(0, duration, 'Shape', '{\\move(100,700,130,700,0,420)\\fad(250,180)\\p1}m 0 0 l ' + width + ' 0 ' + width + ' 8 0 8'));
    header.push(line(0, duration, 'Accent', '{\\pos(360,320)\\fad(200,180)}' + progress));
    header.push(line(0, duration, 'Head', '{\\move(360,585,360,532,0,420)\\fad(230,180)}' + assText(headline)));
    let elapsed = 0;
    captions.forEach((caption, index) => {
        const end = elapsed + durations[index];
        header.push(line(elapsed, end, 'Caption', assText(caption)));
        elapsed = end;
    });
    return header.join('\n') + '\n';
}

async function render(scenes, directory, signal, progress) {
    const ffmpeg = process.env.BLOG_SHORT_FFMPEG || 'ffmpeg';
    const ff = (args) => run(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args],
        { cwd: directory, signal, windowsHide: true });
    try {
        await ff(['-version']);
    } catch (error) {
        if (error.code !== 'ENOENT') throw error;
        throw new Error('FFmpeg is required. Add it to PATH, then restart the app.');
    }
    const groups = scenes.map(({ narration }) => captionChunks(narration));
    const captions = groups.flat();
    progress('Generating narration with Kokoro…');
    await fs.writeFile(path.join(directory, 'captions.json'), JSON.stringify(captions));
    const kokoroDir = process.env.BLOG_SHORT_KOKORO_DIR
        || path.join(process.env.LOCALAPPDATA, 'OpenGenerativeAI', 'kokoro');
    const python = path.join(kokoroDir, 'venv', 'Scripts', 'python.exe');
    const speech = await fs.readFile(path.join(__dirname, 'blogShortSpeech.py'), 'utf8');
    try {
        await run(python, ['-c', speech, directory, kokoroDir], { signal, windowsHide: true });
    } catch (error) {
        signal.throwIfAborted();
        if (error.code === 'ENOENT') {
            throw new Error('Kokoro is missing. Run scripts/setup-blog-short-kokoro.ps1, then try again.');
        }
        throw new Error('Kokoro narration failed. ' + (error.stderr?.trim().split(/\r?\n/).at(-1) || error.message));
    }
    let cursor = 0;
    const colors = ['0x142738', '0x24304f', '0x342048', '0x153a38', '0x432c3a'];
    for (const [index, scene] of scenes.entries()) {
        signal.throwIfAborted();
        progress('Rendering scene ' + (index + 1) + ' of ' + scenes.length + '…');
        const audio = groups[index].map(() => (cursor++) + '.wav');
        const durations = await Promise.all(audio.map(async (file) =>
            waveDuration(await fs.readFile(path.join(directory, file)))));
        const duration = durations.reduce((sum, part) => sum + part, 0);
        await fs.writeFile(path.join(directory, 'audio.txt'), audio.map((file) => "file '" + file + "'").join('\n'));
        await fs.writeFile(path.join(directory, 'scene.ass'), makeAss(scene.headline, groups[index], durations, index, scenes.length));
        let video = ['-f', 'lavfi', '-i', 'color=c=' + colors[index % colors.length] + ':s=720x1280:r=30'];
        if (scene.clipPath) {
            video = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,matroska,webm',
                '-stream_loop', '-1', '-i', scene.clipPath];
        }
        await ff([...video, '-f', 'concat', '-safe', '1', '-i', 'audio.txt',
            '-map', '0:v:0', '-map', '1:a:0', '-vf',
            "scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,fps=30,ass=scene.ass",
            '-t', duration.toFixed(4), '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p',
            '-c:a', 'aac', '-ar', '44100', '-ac', '1', 'scene-' + index + '.mp4']);
    }
    await fs.writeFile(path.join(directory, 'video.txt'), scenes.map((_, index) =>
        "file 'scene-" + index + ".mp4'").join('\n'));
    await ff(['-f', 'concat', '-safe', '1', '-i', 'video.txt', '-c', 'copy', '-movflags', '+faststart', 'short.mp4']);
    return path.join(directory, 'short.mp4');
}

module.exports = { render, makeAss, waveDuration };
