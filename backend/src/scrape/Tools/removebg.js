const fs = require('fs');
const path = require('path');
const readline = require('readline');
const axios = require('axios');
const FormData = require('form-data');

const CREATOR = 'XvnSynC - t.me/luyatiem';
const UA = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/149.0.0.0 Mobile Safari/537.36';
const PRODUCT_SERIAL = '5382f8a0338a3262b3c04d5aa3633396';

const TERMINAL = {
    dim: s => `\x1b[90m${s}\x1b[0m`,
    white: s => `\x1b[97m${s}\x1b[0m`,
    gray: s => `\x1b[37m${s}\x1b[0m`,
    blue: s => `\x1b[94m${s}\x1b[0m`,
    green: s => `\x1b[92m${s}\x1b[0m`,
    yellow: s => `\x1b[93m${s}\x1b[0m`,
    red: s => `\x1b[91m${s}\x1b[0m`,
    cyan: s => `\x1b[96m${s}\x1b[0m`,
    purple: s => `\x1b[95m${s}\x1b[0m`,
    bold: s => `\x1b[1m${s}\x1b[0m`
};

const LOG_COLORS = {
    INIT: TERMINAL.cyan,
    INPUT: TERMINAL.blue,
    SCRAPE: TERMINAL.yellow,
    PARSE: TERMINAL.purple,
    RESULT: TERMINAL.green,
    ERROR: TERMINAL.red
};

const terminal = readline.createInterface({
    input: process.stdin,
    output: process.stdout
});

const askInput = label => new Promise(resolve => {
    terminal.question(
        `${TERMINAL.cyan('[ ? ]')} ${TERMINAL.white(label)} ${TERMINAL.dim(':')} `,
        answer => resolve(answer.trim())
    );
});

function writeLog(category, message, symbol = '◎') {
    const paint = LOG_COLORS[category] || TERMINAL.white;
    const tag = category.padEnd(7, ' ');
    const icon = symbol === '✓'
        ? TERMINAL.green(symbol)
        : symbol === '✗'
            ? TERMINAL.red(symbol)
            : TERMINAL.yellow(symbol);

    console.log(
        ` ${TERMINAL.dim('│')} ${paint(tag)} ${icon} ${TERMINAL.gray(message)}`
    );
}

function showHeader(title, width = 62) {
    const border = '─'.repeat(width - 2);
    const spaces = Math.max(0, width - title.length - 2);
    const left = Math.floor(spaces / 2);
    const right = spaces - left;

    console.log('');
    console.log(TERMINAL.dim(`┌${border}┐`));
    console.log(
        TERMINAL.dim('│') +
        ' '.repeat(left) +
        TERMINAL.bold(TERMINAL.white(title)) +
        ' '.repeat(right) +
        TERMINAL.dim('│')
    );
    console.log(TERMINAL.dim(`└${border}┘`));
    console.log('');
}

function showDivider(label = '', width = 44) {
    if (!label) {
        console.log(TERMINAL.dim('─'.repeat(width)));
        return;
    }

    const text = `[ ${label} ]`;
    const total = Math.max(4, width - text.length);
    const left = Math.floor(total / 2);
    const right = total - left;

    console.log(
        TERMINAL.dim('─'.repeat(left) + '[ ') +
        TERMINAL.white(label) +
        TERMINAL.dim(' ]' + '─'.repeat(right))
    );
}

function guessMimeAndName(sourceStr) {
    const clean = String(sourceStr || '').split('?')[0].toLowerCase();

    if (clean.endsWith('.png')) return { filename: 'image.png', contentType: 'image/png' };
    if (clean.endsWith('.webp')) return { filename: 'image.webp', contentType: 'image/webp' };

    return { filename: 'image.jpg', contentType: 'image/jpeg' };
}

async function resolveImageBuffer(sourceValue, mode) {
    const cleanSource = String(sourceValue || '').trim();

    if (!cleanSource) {
        throw new Error(mode === 'url' ? 'URL gambar wajib diisi' : 'Path gambar wajib diisi');
    }

    if (mode === 'url') {
        if (!/^https?:\/\//i.test(cleanSource)) {
            throw new Error('URL gambar tidak valid');
        }

        writeLog('SCRAPE', 'Mengunduh gambar dari URL...', '◎');

        const res = await axios.get(cleanSource, {
            responseType: 'arraybuffer',
            headers: { 'User-Agent': UA },
            timeout: 30000
        });
        const buf = Buffer.from(res.data);

        if (!buf.length) {
            throw new Error('Gambar dari URL kosong');
        }

        const meta = guessMimeAndName(cleanSource);
        return { buffer: buf, ...meta };
    }

    const resolvedPath = path.resolve(cleanSource);

    if (!fs.existsSync(resolvedPath)) {
        throw new Error(`File gambar tidak ditemukan: ${resolvedPath}`);
    }

    const buf = fs.readFileSync(resolvedPath);

    if (!buf.length) {
        throw new Error('File gambar kosong');
    }

    const meta = guessMimeAndName(resolvedPath);
    return { buffer: buf, ...meta };
}

async function removebg(sourceValue, mode = 'local') {
    const { buffer, filename, contentType } = await resolveImageBuffer(sourceValue, mode);

    writeLog('SCRAPE', 'Mengunggah gambar & membuat job removebg...', '◎');

    const form = new FormData();
    form.append('mode', 'general_v2');
    form.append('image_file', buffer, { filename, contentType });

    const createRes = await axios.post(
        'https://api.ezremove.ai/api/ez-remove/v3/background-remove/create-job',
        form,
        {
            headers: {
                ...form.getHeaders(),
                'Product-Serial': PRODUCT_SERIAL,
                'User-Agent': UA,
                'Referer': 'https://ezremove.ai/',
                'Origin': 'https://ezremove.ai',
                'Accept': 'application/json, text/plain, */*'
            },
            maxBodyLength: Infinity,
            maxContentLength: Infinity,
            timeout: 45000
        }
    );

    const jobId = createRes.data?.result?.job_id;

    if (!jobId) {
        throw new Error(createRes.data?.message || 'Gagal membuat job_id');
    }

    writeLog('PARSE', `Job dibuat (ID: ${jobId})`, '✓');
    writeLog('SCRAPE', 'Menunggu proses penghapusan background...', '◎');

    let attempts = 0;
    const maxAttempts = 60;

    while (attempts < maxAttempts) {
        await new Promise((resolve) => setTimeout(resolve, 3000));

        const statusRes = await axios.get(
            `https://api.ezremove.ai/api/ez-remove/v3/background-remove/get-job/${jobId}`,
            {
                headers: {
                    'Content-Type': 'application/json; charset=UTF-8',
                    'User-Agent': UA,
                    'Referer': 'https://ezremove.ai/'
                },
                timeout: 20000
            }
        );

        const jobResult = statusRes.data?.result;

        if (jobResult?.status === 2) {
            const downloadUrl = jobResult?.output?.preview?.[0] || null;

            if (!downloadUrl) {
                throw new Error('URL hasil removebg tidak ditemukan');
            }

            writeLog('PARSE', 'URL hasil removebg berhasil diperoleh', '✓');

            return {
                job_id: jobId,
                downloadUrl
            };
        }

        if (jobResult?.status !== 1) {
            throw new Error(jobResult?.error || 'Proses gagal di server');
        }

        attempts++;
    }

    throw new Error('Proses removebg terlalu lama (Timeout)');
}

const MENU = {
    '1': { name: 'Local Path', mode: 'local', label: 'Masukkan path gambar' },
    '2': { name: 'URL Image', mode: 'url', label: 'Masukkan URL gambar' }
};

(async () => {
    const startedAt = Date.now();

    try {
        showHeader('REMOVEBG SCRAPER');
        console.log('');
        writeLog('INIT', 'RemoveBG Scraper initialized', '✓');
        console.log('');

        showDivider('MENU FITUR');
        console.log('');

        const keys = Object.keys(MENU);
        const half = Math.ceil(keys.length / 2);

        for (let i = 0; i < half; i++) {
            const leftKey = keys[i];
            const rightKey = keys[i + half];

            const leftCol = ` ${TERMINAL.dim('[')}${TERMINAL.cyan(leftKey.padStart(2, '0'))}${TERMINAL.dim(']')} ${TERMINAL.white(MENU[leftKey].name.padEnd(20, ' '))}`;
            const rightCol = rightKey
                ? ` ${TERMINAL.dim('[')}${TERMINAL.cyan(rightKey.padStart(2, '0'))}${TERMINAL.dim(']')} ${TERMINAL.white(MENU[rightKey].name)}`
                : '';

            console.log(`${leftCol}${rightCol}`);
        }

        console.log('');

        const selected = await askInput('Select Menu');
        const chosen = MENU[selected];

        if (!chosen) {
            console.log('');
            writeLog('ERROR', 'Pilihan fitur tidak tersedia', '✗');
            console.log('');

            console.log(TERMINAL.dim('[ ') + TERMINAL.white('RESPONSE API') + TERMINAL.dim(' ]'));
            console.log(JSON.stringify({
                creator: CREATOR,
                status: false,
                error: 'Pilihan fitur tidak tersedia'
            }, null, 4));
            console.log('');

            process.exitCode = 1;
            return;
        }

        const sourceValue = await askInput(chosen.label);

        console.log('');
        writeLog('INPUT', `Mode: ${chosen.name}`, '◎');
        writeLog('INPUT', `Source: ${sourceValue}`, '◎');
        console.log('');

        const dataResult = await removebg(sourceValue, chosen.mode);
        const elapsed = Date.now() - startedAt;

        console.log('');
        writeLog('RESULT', `Scraping selesai (${elapsed} ms)`, '✓');
        console.log('');

        console.log(TERMINAL.dim('[ ') + TERMINAL.white('RESPONSE API') + TERMINAL.dim(' ]'));
        console.log(JSON.stringify({
            creator: CREATOR,
            status: true,
            result: dataResult
        }, null, 4));
        console.log('');
    } catch (error) {
        console.log('');
        writeLog('ERROR', error.message || 'Terjadi kesalahan', '✗');
        console.log('');

        console.log(TERMINAL.dim('[ ') + TERMINAL.white('RESPONSE API') + TERMINAL.dim(' ]'));
        console.log(JSON.stringify({
            creator: CREATOR,
            status: false,
            error: error.message || 'Terjadi kesalahan'
        }, null, 4));
        console.log('');

        process.exitCode = 1;
    } finally {
        terminal.close();
    }
})();