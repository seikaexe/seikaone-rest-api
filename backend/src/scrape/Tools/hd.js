import axios from 'axios'
import sharp from 'sharp'
import FormData from 'form-data'

const BASE = 'https://image-upscaling.net'
const CLIENT_ID = 'a1b2c3d4e5f60718293a4b5c6d7e8f90' // 32-char bebas, bukan API key
const MODEL = 'SeedVR2-7b' // paling kuat (gratis), dari /get_upscalers_config
const sleep = (ms) => new Promise(r => setTimeout(r, ms))

const handler = async (m, { sock, args, text }) => {
  const scale = /4\s*x/i.test(text || '') ? 4 : 2
  const qmsg = m.quoted || m
  const mime = qmsg?.msg?.mimetype || qmsg?.mimetype || m.mtype
  const isImage = /image/.test(mime || '') || m.mtype === 'imageMessage' || qmsg?.mtype === 'imageMessage'
  if (!isImage) return sock.sendMessage(m.chat, { text: 'Reply foto yang mau di-HD-in, contoh reply foto + .hd' }, { quoted: m })
  if (m.quoted && !isImage) return sock.sendMessage(m.chat, { text: 'Yang di-reply bukan foto' }, { quoted: m })

  await sock.sendMessage(m.chat, { text: 'Lagi di-HD-in, tunggu ya...' }, { quoted: m })

  // Download foto
  let buf
  try {
    buf = m.quoted ? await m.quoted.download() : await m.download()
    if (!buf) throw new Error('empty')
  } catch (e) {
    const msg = String(e?.message || e)
    if (/not-authorized|expired|404|410/i.test(msg)) return sock.sendMessage(m.chat, { text: 'Fotonya udah expired, kirim ulang fotonya' }, { quoted: m })
    return sock.sendMessage(m.chat, { text: 'API HD lagi error, coba lagi 5 menit lagi' }, { quoted: m })
  }

  // Ukuran awal
  let meta
  try { meta = await sharp(buf).metadata() } catch { meta = {} }
  const w0 = meta.width || 0, h0 = meta.height || 0

  // Kompres kalau > 10MB
  let kirim = buf, q = 85
  while (kirim.length > 10 * 1024 * 1024 && q > 30) {
    kirim = await sharp(buf).jpeg({ quality: q }).toBuffer()
    q -= 15
  }

  try {
    // Upload - CUMA API ini, gak ada fallback
    const form = new FormData()
    form.append('image', kirim, { filename: 'hd.jpg', contentType: 'image/jpeg' })
    form.append('scale', String(scale))
    form.append('model', MODEL)
    const up = await axios.post(`${BASE}/upscaling_upload`, form, {
      headers: { ...form.getHeaders(), Cookie: `client_id=${CLIENT_ID}` },
      maxBodyLength: Infinity, timeout: 60000
    })
    const original = String(up.data).trim()
    if (!original) throw new Error('upload gagal')

    // Polling status
    let url = ''
    for (let i = 0; i < 60; i++) {
      await sleep(3000)
      const st = await axios.get(`${BASE}/upscaling_get_status_v2`, { headers: { Cookie: `client_id=${CLIENT_ID}` }, timeout: 30000 })
      const entry = (Array.isArray(st.data) ? st.data : []).find(x => x.original_filename === original)
      if (entry?.completed && entry.image_url) { url = entry.image_url; break }
    }
    if (!url) throw new Error('timeout')

    const hasil = await axios.get(url, { headers: { Cookie: `client_id=${CLIENT_ID}` }, params: { delete_after_download: '' }, responseType: 'arraybuffer', timeout: 60000 })
    const out = Buffer.from(hasil.data)
    const meta2 = await sharp(out).metadata().catch(() => ({}))
    const w1 = meta2.width || w0 * scale, h1 = meta2.height || h0 * scale
    const info = w0 && h0 ? `Dari ${w0}x${h0} jadi ${w1}x${h1} (${scale}x)` : `HD ${scale}x selesai`
    const udahHD = w0 >= 1080 ? 'Fotonya udah HD, ini hasilnya\n' : ''
    return sock.sendMessage(m.chat, { image: out, caption: `${udahHD}${info}` }, { quoted: m })
  } catch {
    return sock.sendMessage(m.chat, { text: 'API HD lagi error, coba lagi 5 menit lagi' }, { quoted: m })
  }
}

handler.command = ['hd']
handler.help = ['hd', 'hd 2x', 'hd 4x']
export default handler