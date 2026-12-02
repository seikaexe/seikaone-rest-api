const axios = require('axios');

const API_URL = 'https://apis.davidcyriltech.my.id/tools/wareact';

const DEFAULT_HEADERS = {
  'User-Agent':
    'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/154.0.0.0 Mobile Safari/537.36',
  'Referer': 'https://wa.dclabs.my.id/',
  'Accept': 'application/json',
};

function normalizeWhatsAppPostLink(link) {
  const url = new URL(link);

  const hostname = url.hostname.replace(/^www\./i, '');
  if (hostname !== 'whatsapp.com') {
    throw new Error('Domain harus whatsapp.com');
  }

  const match = url.pathname.match(/^\/channel\/([^\/]+)\/(\d+)\/?$/);
  if (!match) {
    throw new Error(
      'Format link harus berupa https://whatsapp.com/channel/<channelId>/<postId>'
    );
  }

  return `https://whatsapp.com/channel/${match[1]}/${match[2]}`;
}

async function sendreactch(link_saluran_wa, emoji = '❤️', timeoutMs = 30000) {
  const url = normalizeWhatsAppPostLink(link_saluran_wa);

  const res = await axios.get(API_URL, {
    params: {
      url,
      emoji,
    },
    headers: DEFAULT_HEADERS,
    timeout: timeoutMs,
    validateStatus: () => true,
  });

  const data = res.data;

  if (res.status !== 200) {
    throw new Error(`HTTP ${res.status}: ${JSON.stringify(data).slice(0, 300)}`);
  }

  if (!data || typeof data !== 'object') {
    throw new Error('Response API bukan JSON valid.');
  }

  if (!data.success) {
    throw new Error(data.message || 'API mengembalikan success=false.');
  }

  return data;
}

module.exports = { sendreactch };

(async () => {
  try {
    const link =
      'https://whatsapp.com/channel/0029VbDETC25EjxtVygEQR0z/262';

    const result = await sendreactch(link, '❤️');

    console.log('Success:', result.success);
    console.log('Message:', result.message);
    console.log('Target:', result.target);
    console.log('Emojis:', result.emojis);
    console.log('Took ms:', result.took_ms);
    console.log('Full response:', result);
  } catch (error) {
    console.error('Error:', error.message);
  }
})();