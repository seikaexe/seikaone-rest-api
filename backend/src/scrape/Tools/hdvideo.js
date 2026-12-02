const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');
const execFileAsync = promisify(execFile);
const ffmpegPath = require('@ffmpeg-installer/ffmpeg').path;

const ENHANCE_TIMEOUT_MS = 8 * 60 * 1000;

const FILTER_CHAINS = [
    'scale=iw*2:ih*2:flags=lanczos,hqdn3d=1:0.8:6:6,unsharp=5:5:0.8:5:5:0.4,eq=contrast=1.06:saturation=1.10:brightness=0.02',
    'scale=iw*2:ih*2:flags=lanczos,unsharp=5:5:0.8:5:5:0.4',
    'scale=iw*2:ih*2:flags=bicubic'
];

function fmtBytes(bytes) {
    const b = Number(bytes) || 0;
    if (b >= 1073741824) return `${(b / 1073741824).toFixed(2)} GB`;
    if (b >= 1048576) return `${(b / 1048576).toFixed(2)} MB`;
    return `${(b / 1024).toFixed(2)} KB`;
}

function fmtMmss(seconds) {
    const s = Math.max(0, Math.round(Number(seconds) || 0));
    const mm = String(Math.floor(s / 60)).padStart(2, '0');
    const ss = String(s % 60).padStart(2, '0');
    return `${mm}:${ss}`;
}

async function probeVideo(filePath) {
    let stderr = '';

    try {
        await execFileAsync(ffmpegPath, ['-i', filePath], { timeout: 15000 });
    } catch (error) {
        stderr = String(error?.stderr || '');
    }

    const durMatch = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
    const resMatch = stderr.match(/Video:.*?(\d{2,5})x(\d{2,5})/);
    const hasAudio = /Stream.*Audio:/i.test(stderr);

    const duration = durMatch
        ? Number(durMatch[1]) * 3600 + Number(durMatch[2]) * 60 + Number(durMatch[3])
        : 0;

    return {
        width: resMatch ? Number(resMatch[1]) : null,
        height: resMatch ? Number(resMatch[2]) : null,
        duration,
        audio: hasAudio
    };
}

async function runFfmpegFilter(inputPath, outPath, filter, hasAudio) {
    const args = [
        '-y', '-hide_banner', '-nostdin',
        '-loglevel', 'warning',
        '-i', inputPath,
        '-vf', filter,
        '-vsync', 'cfr',
        '-c:v', 'libx264', '-preset', 'medium', '-crf', '20', '-pix_fmt', 'yuv420p',
        ...(hasAudio ? ['-c:a', 'aac', '-b:a', '128k'] : ['-an']),
        '-movflags', '+faststart',
        outPath
    ];

    await execFileAsync(ffmpegPath, args, { timeout: ENHANCE_TIMEOUT_MS });

    if (!fs.existsSync(outPath) || fs.statSync(outPath).size < 1024) {
        throw new Error('Output video kosong/tidak valid.');
    }
}

async function enhanceVideo(inputPath, outPath, hasAudio) {
    let lastErr = null;

    for (const filter of FILTER_CHAINS) {
        try {
            await runFfmpegFilter(inputPath, outPath, filter, hasAudio);
            return;
        } catch (error) {
            lastErr = error;
            try { if (fs.existsSync(outPath)) fs.unlinkSync(outPath); } catch {}
        }
    }

    throw lastErr || new Error('Semua filter enhance gagal.');
}

module.exports = {
    command: ['hdvid', 'upscalevid'],
    category: 'ai-image',
    isPremium: false,
    isGroup: false,
    isOwner: false,

    run: async (client, m, { command, wreply }) => {
        const react = async (emoji) => {
            try {
                if (typeof m.react === 'function') {
                    await m.react(emoji);
                } else {
                    await client.sendMessage(m.chat, { react: { text: emoji, key: m.key } });
                }
            } catch {}
        };

        const q = m.quoted ? m.quoted : m;
        const mime = (q.msg || q).mimetype || '';

        if (!/video/i.test(mime)) {
            return wreply(`❓ Reply atau kirim video dengan caption *${command}*`);
        }

        const sampahDir = path.join(process.cwd(), 'lib', 'sampah');
        if (!fs.existsSync(sampahDir)) fs.mkdirSync(sampahDir, { recursive: true });

        const jobId = `reminihd_${Date.now()}`;
        const inputPath = path.join(sampahDir, `${jobId}_in.mp4`);
        const outputPath = path.join(sampahDir, `${jobId}_out.mp4`);

        await react('⏳');

        const started = Date.now();

        try {
            const media = await client.downloadAndSaveMediaMessage(q, inputPath.replace(/\.mp4$/, ''));
            const resolvedInput = path.resolve(media);

            const inStat = fs.statSync(resolvedInput);
            const meta = await probeVideo(resolvedInput);

            if (!meta.width || !meta.height) {
                throw new Error('Gagal membaca resolusi video. Pastikan file video valid.');
            }

            await enhanceVideo(resolvedInput, outputPath, meta.audio);

            const outStat = fs.statSync(outputPath);
            const outMeta = await probeVideo(outputPath);

            const caption =
                `> ╭─❁ *VIDEO ENHANCER* ❁\n` +
                `> ◦❒ *Resolusi:* ${meta.width}x${meta.height} → ${outMeta.width || '?'}x${outMeta.height || '?'}\n` +
                `> ◦❒ *Ukuran:* ${fmtBytes(inStat.size)} → ${fmtBytes(outStat.size)}\n` +
                `> ◦❒ *Durasi:* ${fmtMmss(meta.duration)}\n` +
                `> ◦❒ *Waktu Proses:* ${((Date.now() - started) / 1000).toFixed(1)}s\n` +
                `> ╰─❁`;

            await client.sendMessage(m.chat, {
                video: fs.readFileSync(outputPath),
                mimetype: 'video/mp4',
                caption
            }, { quoted: m });

            await react('✅');

            try { if (fs.existsSync(resolvedInput)) fs.unlinkSync(resolvedInput); } catch {}
        } catch (error) {
            console.error('[REMINIHD]', error);
            await react('❌');
            return wreply(`❌ *Gagal meningkatkan kualitas video*\n\nAlasan: ${error.message || error}`);
        } finally {
            try { if (fs.existsSync(outputPath)) fs.unlinkSync(outputPath); } catch {}
        }
    }
};