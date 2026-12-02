const fs = require('fs');
const path = require('path');

const CONFIG = {
    creator: 'Seika One - t.me/seikaone',
    baseUrl: 'https://catbox.moe',
    uploadUrl: 'https://catbox.moe/user/api.php',
    timeout: 120000,
    maxFileSize: 200 * 1024 * 1024
};

const USER_AGENT = 'Mozilla/5.0 (Linux; Android 13; Termux) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36';

const MIME_TYPES = {
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.png': 'image/png',
    '.gif': 'image/gif',
    '.webp': 'image/webp',
    '.bmp': 'image/bmp',
    '.svg': 'image/svg+xml',
    '.mp4': 'video/mp4',
    '.webm': 'video/webm',
    '.mov': 'video/quicktime',
    '.avi': 'video/x-msvideo',
    '.mkv': 'video/x-matroska',
    '.mp3': 'audio/mpeg',
    '.ogg': 'audio/ogg',
    '.wav': 'audio/wav',
    '.m4a': 'audio/mp4',
    '.flac': 'audio/flac',
    '.pdf': 'application/pdf',
    '.txt': 'text/plain',
    '.zip': 'application/zip',
    '.rar': 'application/vnd.rar',
    '.7z': 'application/x-7z-compressed',
    '.json': 'application/json',
    '.csv': 'text/csv'
};

function getMimeType(filename) {
    const ext = path.extname(filename).toLowerCase();

    return MIME_TYPES[ext] || 'application/octet-stream';
}

function isUrl(input) {
    try {
        const parsed = new URL(input);

        return ['http:', 'https:'].includes(parsed.protocol);
    } catch {
        return false;
    }
}

function createFormData() {
    return new FormData();
}

async function requestCatbox(form) {
    const controller = new AbortController();
    const timeout = setTimeout(
        () => controller.abort(),
        CONFIG.timeout
    );

    try {
        const response = await fetch(CONFIG.uploadUrl, {
            method: 'POST',
            headers: {
                'User-Agent': USER_AGENT,
                Origin: CONFIG.baseUrl,
                Referer: `${CONFIG.baseUrl}/`
            },
            body: form,
            signal: controller.signal
        });

        const rawText = await response.text();
        const resultUrl = rawText.trim();

        if (!response.ok) {
            throw new Error(`Catbox HTTP ${response.status}: ${resultUrl}`);
        }

        if (!/^https?:\/\/\S+$/i.test(resultUrl)) {
            throw new Error(resultUrl || 'Upload Catbox gagal');
        }

        return resultUrl;
    } catch (error) {
        if (error.name === 'AbortError') {
            throw new Error('Upload Catbox timeout');
        }

        throw error;
    } finally {
        clearTimeout(timeout);
    }
}

async function uploadFromUrl(url, userhash = '') {
    if (!isUrl(url)) {
        throw new Error('URL file tidak valid');
    }

    const form = createFormData();

    form.append('reqtype', 'urlupload');
    form.append('userhash', userhash);
    form.append('url', url.trim());

    const resultUrl = await requestCatbox(form);

    return {
        url: resultUrl,
        reqtype: 'urlupload',
        sourceUrl: url.trim()
    };
}

async function uploadLocalFile(filePath, userhash = '') {
    if (typeof filePath !== 'string' || !filePath.trim()) {
        throw new Error('Path file wajib diisi');
    }

    const resolvedPath = path.resolve(filePath.trim());

    let stat;

    try {
        stat = await fs.promises.stat(resolvedPath);
    } catch {
        throw new Error('File tidak ditemukan');
    }

    if (!stat.isFile()) {
        throw new Error('Path yang diberikan bukan file');
    }

    if (stat.size === 0) {
        throw new Error('File kosong');
    }

    if (stat.size > CONFIG.maxFileSize) {
        throw new Error('Ukuran file melebihi batas 200 MB');
    }

    const buffer = await fs.promises.readFile(resolvedPath);
    const filename = path.basename(resolvedPath);
    const mimeType = getMimeType(filename);

    const form = createFormData();

    form.append('reqtype', 'fileupload');
    form.append('userhash', userhash);
    form.append(
        'fileToUpload',
        new Blob([buffer], { type: mimeType }),
        filename
    );

    const resultUrl = await requestCatbox(form);

    return {
        url: resultUrl,
        reqtype: 'fileupload',
        fileName: filename,
        mimeType,
        sizeBytes: stat.size
    };
}

async function catbox(input, userhash = '') {
    if (typeof input !== 'string' || !input.trim()) {
        throw new Error('URL atau path file wajib diisi');
    }

    input = input.trim();

    let result;

    if (isUrl(input)) {
        result = await uploadFromUrl(input, userhash);
    } else {
        result = await uploadLocalFile(input, userhash);
    }

    return {
        creator: CONFIG.creator,
        status: true,
        result
    };
}

module.exports = {
    catbox,
    uploadFromUrl,
    uploadLocalFile,
    getMimeType,
    CONFIG
};

/* Example: */
(async () => {
    try {
        const { catbox } = require('./catbox');

        const result = await catbox('https://example.com/image.jpg');
        console.log(JSON.stringify(result, null, 4));
        
    } catch (error) {
        console.error(error.message);
    }
})();