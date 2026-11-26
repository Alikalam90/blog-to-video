const { lookup } = require('node:dns/promises');
const { BlockList } = require('node:net');
const http = require('node:http');
const https = require('node:https');

const blocked = new BlockList();
for (const [address, prefix] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16],
    ['198.18.0.0', 15], ['224.0.0.0', 3],
]) blocked.addSubnet(address, prefix);

async function download(source, { signal, maxBytes, type }, redirects = 0) {
    signal.throwIfAborted();
    const url = new URL(source);
    if (!['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password) {
        throw new Error('Use a public HTTP or HTTPS URL.');
    }
    const { address } = await lookup(url.hostname, { family: 4 });
    if (blocked.check(address)) throw new Error('Use a public URL.');
    const client = url.protocol === 'https:' ? https : http;
    return new Promise((resolve, reject) => {
        const request = client.get(url, {
            signal,
            agent: false,
            family: 4,
            headers: { 'User-Agent': 'Open-Generative-AI/2.0 (https://github.com/Anil-matcha/Open-Generative-AI)' },
            lookup: (_, options, done) => options.all
                ? done(null, [{ address, family: 4 }])
                : done(null, address, 4),
        }, (response) => {
            const status = response.statusCode;
            if ([301, 302, 303, 307, 308].includes(status) && response.headers.location && redirects < 4) {
                response.destroy();
                Promise.resolve().then(() => download(new URL(response.headers.location, url), {
                    signal, maxBytes, type,
                }, redirects + 1)).then(resolve, reject);
                return;
            }
            if (status !== 200 || !type.test(response.headers['content-type'] || '')) {
                response.destroy();
                reject(new Error('The URL returned an unsupported response (' + status + ').'));
                return;
            }
            const chunks = [];
            let size = 0;
            response.on('data', (chunk) => {
                size += chunk.length;
                if (size > maxBytes) request.destroy(new Error('The download exceeds the size limit.'));
                else chunks.push(chunk);
            });
            response.on('error', reject);
            response.on('end', () => resolve(Buffer.concat(chunks)));
        });
        request.on('error', reject);
    });
}

module.exports = { download };
