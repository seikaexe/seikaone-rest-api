process.env.DATA_DIR = 'memory';
process.env.ADMIN_EMAILS = 'boss@example.com';
process.env.PAY_API_KEY = 'test-key';
process.env.PAY_BASE_URL = 'https://gateway.test';

import test from 'node:test';
import assert from 'node:assert/strict';

const users = await import('../src/services/users.ts');
const plans = await import('../src/services/plans.ts');
const orders = await import('../src/services/orders.ts');
const a = await import('../src/controllers/accountController.ts');
const pay = await import('../src/controllers/paymentController.ts');
const { requireAdmin } = await import('../src/middleware/auth.ts');
const { getDb } = await import('../src/services/store.ts');

// Gateway palsu sesuai dokumentasi: GET /api/invoice dan /api/invoice/status dengan auth query `apikey`.
const gw: { calls: Array<{ path: string; method?: string; q: Record<string, string> }>; status: string; amount: number | null; fail: boolean } = { calls: [], status: 'pending', amount: null, fail: false };
globalThis.fetch = (async (url: string | URL, init: RequestInit = {}) => {
  const u = new URL(url);
  gw.calls.push({ path: u.pathname, method: init.method, q: Object.fromEntries(u.searchParams) });
  let body: any;
  if (u.searchParams.get('apikey') !== 'test-key') body = { success: false, error: 'API key tidak valid' };
  else if (u.pathname === '/api/invoice') {
    const amount = Number(u.searchParams.get('amount'));
    body = { success: true, invoice_id: `INV${gw.calls.length}`, amount: gw.fail ? amount + 1 : amount, fee: Math.round(amount / 100), total: amount + Math.round(amount / 100), qris_image: 'https://gateway.test/qr.png', payment_link: `https://gateway.test/pay/${gw.calls.length}`, expired_at: '2026-10-15 12:00:00' };
  } else body = { invoice_id: u.searchParams.get('invoice_id'), status: gw.status, amount: gw.amount };
  return { ok: !body.error, status: body.error ? 400 : 200, text: async () => JSON.stringify(body) };
}) as any;

const google = (email: string) => users.loginWithGoogle({ sub: `sub-${email}`, email, name: 'T', picture: undefined });
const owner = google('boss@example.com');
const call = (fn: any, req: any) => { let out: any; let err: any = null; try { fn(req, { json: (v) => { out = v; }, status() { return this; } }, (e: any) => { err = e; }); } catch (e) { err = e; } return { out, err }; };
const setPrices = (planId: string, prices: unknown) => call(a.adminSetPlanPrices, { params: { id: planId }, body: { prices } });

test('harga bawaan dari katalog: Premium bulanan Rp59.900, periode lain belum diatur', () => {
  const p = plans.allPlans().find((x) => x.id === 'premium')!;
  assert.equal(p.prices!.bulanan, 'Rp59.900');
  assert.equal(p.priceValues!.bulanan, 59900);
  assert.equal(p.prices!.harian, null);
  assert.equal(plans.allPlans().find((x) => x.id === 'free')!.prices!.bulanan, 'Gratis');
});

test('Owner mengubah harga: langsung tampil di /plans untuk semua orang', () => {
  const r = setPrices('premium', { harian: 5000, mingguan: 20000, bulanan: 75000 });
  assert.equal(r.out.plan.prices.bulanan, 'Rp75.000');
  const publik = plans.allPlans().find((x) => x.id === 'premium')!;
  assert.equal(publik.prices!.harian, 'Rp5.000');
  assert.equal(plans.priceFor('premium', 'bulanan'), 75000);
  setPrices('premium', { bulanan: null }); // null = tidak dijual
  assert.equal(plans.priceFor('premium', 'bulanan'), null);
  assert.equal(plans.allPlans().find((x) => x.id === 'premium')!.prices!.bulanan, null);
});

test('validasi harga: Free tidak bisa diubah, harga terlalu kecil / bukan angka / periode asing ditolak', () => {
  assert.equal(setPrices('free', { bulanan: 5000 }).err.code, 'VALIDATION_ERROR');
  assert.equal(setPrices('premium', { bulanan: 10 }).err.code, 'VALIDATION_ERROR');
  assert.equal(setPrices('premium', { bulanan: '9000' }).err.code, 'VALIDATION_ERROR');
  assert.equal(setPrices('premium', { tahunan: 9000 }).err.code, 'VALIDATION_ERROR');
  assert.equal(setPrices('premium', {}).err.code, 'VALIDATION_ERROR');
  assert.equal(setPrices('nope', { bulanan: 5000 }).err.code, 'NOT_FOUND');
});

test('hanya Owner yang boleh mengatur harga (requireAdmin menolak user biasa)', () => {
  let err: any = null;
  requireAdmin(({ user: google('biasa@example.com') } as any), {} as any, (e: any) => { err = e; });
  assert.equal(err.status, 403);
  err = null;
  requireAdmin(({ user: owner } as any), {} as any, (e: any) => { err = e; });
  assert.equal(err ?? null, null);
});

test('checkout memakai harga server (bukan dari klien) dan memakai ulang tagihan yang sama', async () => {
  setPrices('premium', { harian: 5000, mingguan: 20000, bulanan: 59900 });
  const u = google('buyer@example.com');
  const o = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  assert.equal(o.amount, 59900);
  assert.equal(o.status, 'pending');
  assert.ok(o.payUrl!.startsWith('https://gateway.test/pay/'));
  const sent = gw.calls.at(-1)!;
  assert.equal(sent.path, '/api/invoice');
  assert.equal(sent.q.amount, '59900');
  assert.equal(sent.q.apikey, 'test-key');
  assert.match(sent.q.callback_url, /\/api\/payments\/webhook\?token=/);
  assert.equal(o.fee, 599);
  assert.equal(o.total, 60499);
  assert.equal(orders.publicOrder(o).totalText, 'Rp60.499');
  const again = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  assert.equal(again.id, o.id);
  // Klien tidak bisa menyelundupkan nominal: skema controller menolak field tak dikenal.
  const r = await pay.create(({ user: u, body: { plan: 'premium', period: 'bulanan', amount: 1 } } as any), { status() { return this; }, json() {} } as any).catch((e: any) => e);
  assert.equal(r.code, 'VALIDATION_ERROR');
});

test('checkout ditolak: Owner, Free, periode custom, harga belum diatur', async () => {
  const u = google('tolak@example.com');
  await assert.rejects(orders.createOrder(owner, { plan: 'premium', period: 'bulanan' }), { code: 'OWNER_NO_PLAN' });
  await assert.rejects(orders.createOrder(u, { plan: 'free', period: 'bulanan' }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(orders.createOrder(u, { plan: 'premium', period: 'custom' }), { code: 'VALIDATION_ERROR' });
  await assert.rejects(orders.createOrder(u, { plan: 'enterprise', period: 'bulanan' }), { code: 'PRICE_NOT_SET' });
});

test('harga diubah setelah tagihan dibuat: tagihan lama tetap nominal lama, tagihan baru nominal baru', async () => {
  const u = google('ubah@example.com');
  const lama = await orders.createOrder(u, { plan: 'premium', period: 'mingguan' });
  setPrices('premium', { mingguan: 25000 });
  assert.equal(lama.amount, 20000);
  const baru = await orders.createOrder(u, { plan: 'premium', period: 'mingguan' });
  assert.notEqual(baru.id, lama.id);
  assert.equal(baru.amount, 25000);
});

test('bayar lunas -> paket aktif sesuai periode; nominal kurang tidak mengaktifkan', async () => {
  const u = google('bayar@example.com');
  const o = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  gw.status = 'paid'; gw.amount = 100;
  await orders.settleOrder(o, { force: true });
  assert.equal(o.status, 'pending', 'nominal kurang tidak boleh mengaktifkan');
  assert.equal(plans.quotaFor(u).plan.id, 'free');
  gw.amount = o.amount;
  await orders.settleOrder(o, { force: true });
  assert.equal(o.status, 'paid');
  assert.equal(u.plan, 'premium');
  assert.equal(plans.quotaFor(u).limit, 600);
  const days = (Date.parse(u.planExpiresAt!) - Date.now()) / 86_400_000;
  assert.ok(days > 29.9 && days <= 30);
  assert.ok(users.publicUser(u).planExpiresAt);
  // Idempoten: webhook ganda tidak memperpanjang dua kali.
  const before = u.planExpiresAt;
  await orders.settleOrder(o, { force: true });
  assert.equal(u.planExpiresAt, before);
});

test('beli paket yang sama saat masih aktif memperpanjang; masa aktif habis kembali ke Free', async () => {
  gw.status = 'paid';
  const u = google('perpanjang@example.com');
  const o1 = await orders.createOrder(u, { plan: 'premium', period: 'mingguan' });
  gw.amount = o1.amount; await orders.settleOrder(o1, { force: true });
  const first = Date.parse(u.planExpiresAt!);
  setPrices('premium', { harian: 6000 });
  const o2 = await orders.createOrder(u, { plan: 'premium', period: 'harian' });
  gw.amount = o2.amount; await orders.settleOrder(o2, { force: true });
  assert.equal(Date.parse(u.planExpiresAt!) - first, 86_400_000);
  u.planExpiresAt = new Date(Date.now() - 1000).toISOString();
  assert.equal(plans.quotaFor(u).plan.id, 'free');
  assert.equal(plans.quotaFor(u).limit, 200);
  assert.equal(users.publicUser(u).plan, 'free');
});

test('tagihan kedaluwarsa dan gagal tidak mengaktifkan paket', async () => {
  const u = google('exp@example.com');
  const o = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  gw.status = 'cancelled';
  await orders.settleOrder(o, { force: true });
  assert.equal(o.status, 'cancelled');
  assert.equal(plans.quotaFor(u).plan.id, 'free');
  const o2 = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  gw.status = 'expired';
  await orders.settleOrder(o2, { force: true });
  assert.equal(o2.status, 'expired');
  assert.equal(plans.quotaFor(u).plan.id, 'free');
});

test('webhook: token salah ditolak; isi body hanya pemicu, status tetap dicek ke gateway', async () => {
  const u = google('hook@example.com');
  const o = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  const sink: any = {}; const res: any = { json: (v: any) => { sink.v = v; } };
  const hook = async (req: any) => { await pay.webhook(req, res); return sink.v; };
  await assert.rejects(pay.webhook(({ query: { token: 'salah' }, body: { invoice_id: o.gatewayRef, status: 'paid' } } as any), res), { status: 401 });
  gw.status = 'pending'; // gateway belum lunas walau body mengaku "paid"
  const r1 = await hook({ query: { token: callbackToken() }, body: { invoice_id: o.gatewayRef, status: 'paid' } });
  assert.equal(r1.status, 'pending');
  gw.status = 'paid'; gw.amount = o.amount;
  const r2 = await hook({ query: { token: callbackToken() }, body: { invoice_id: o.gatewayRef } });
  assert.equal(r2.status, 'paid');
  assert.equal(u.plan, 'premium');
  assert.equal((await hook({ query: { token: callbackToken() }, body: { invoice_id: 'tidak-ada' } })).status, 'unknown');
});

test('user lain tidak bisa melihat pesanan orang lain', async () => {
  const u = google('pemilik@example.com');
  const o = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  await assert.rejects(orders.getOrder(google('orang-lain@example.com'), o.id), { code: 'NOT_FOUND' });
  assert.equal(orders.publicOrder(o).payUrl, o.payUrl);
  assert.equal(getDb().orders.some((x) => x.id === o.id), true);
});

function callbackToken() {
  return /token=([a-f0-9]+)/.exec(gw.calls.filter((c) => c.path === '/api/invoice').at(-1)!.q.callback_url!)![1]!;
}

test('webhook memetakan invoice_id ke pesanan; invoice asing diabaikan', async () => {
  gw.status = 'pending';
  const u = google('hook2@example.com');
  const o = await orders.createOrder(u, { plan: 'premium', period: 'bulanan' });
  gw.status = 'paid'; gw.amount = o.amount;
  const out: any = {};
  await pay.webhook(({ query: { token: callbackToken() }, body: { event: 'deposit.paid', invoice_id: o.gatewayRef } } as any), ({ json: (v: any) => { out.v = v; } } as any));
  assert.equal(out.v.status, 'paid');
  assert.equal(u.plan, 'premium');
});

test('nominal invoice dari gateway tidak sesuai -> tagihan ditolak dan tidak disimpan', async () => {
  const u = google('beda@example.com');
  gw.fail = true;
  await assert.rejects(orders.createOrder(u, { plan: 'premium', period: 'harian' }), { code: 'PAYMENT_GATEWAY_ERROR' });
  gw.fail = false;
  assert.equal(orders.listOrders(u).length, 0);
});

test('klik ganda bersamaan hanya membuat satu invoice', async () => {
  const u = google('ganda@example.com');
  const before = gw.calls.filter((c) => c.path === '/api/invoice').length;
  const [x, y] = await Promise.all([orders.createOrder(u, { plan: 'premium', period: 'bulanan' }), orders.createOrder(u, { plan: 'premium', period: 'bulanan' })]);
  assert.equal(x.id, y.id);
  assert.equal(gw.calls.filter((c) => c.path === '/api/invoice').length - before, 1);
});
