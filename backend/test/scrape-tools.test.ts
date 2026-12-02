import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizePostLink } from '../src/scrape/Tools/reactch.ts';
import { publicUrl } from '../src/scrape/lib/fetch.ts';

test('reaksi WhatsApp: hanya link postingan saluran yang diterima', () => {
  assert.equal(normalizePostLink('https://www.whatsapp.com/channel/abc123/456'), 'https://whatsapp.com/channel/abc123/456');
  assert.throws(() => normalizePostLink('https://whatsapp.com/channel/abc123'), { code: 'INVALID_URL' });
  assert.throws(() => normalizePostLink('https://evil.example.com/channel/abc123/456'), { code: 'INVALID_URL' });
});

test('unduhan scraper menolak host lokal dan IP privat', async () => {
  await assert.rejects(() => publicUrl('http://localhost/gambar.jpg'), { code: 'INVALID_URL' });
  await assert.rejects(() => publicUrl('http://127.0.0.1/gambar.jpg'), { code: 'INVALID_URL' });
  await assert.rejects(() => publicUrl('file:///etc/passwd'), { code: 'INVALID_URL' });
});
