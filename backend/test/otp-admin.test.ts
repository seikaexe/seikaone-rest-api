process.env.DATA_DIR = 'memory';
process.env.ADMIN_EMAILS = 'boss@example.com';
process.env.OTP_RESEND_COOLDOWN_SEC = '60';

import test from 'node:test';
import assert from 'node:assert/strict';

const users = await import('../src/services/users.ts');
const otp = await import('../src/services/otp.ts');
const admin = await import('../src/services/admin.ts');
const keys = await import('../src/services/keys.ts');
const { getDb } = await import('../src/services/store.ts');
const { dayKey } = await import('../src/services/usage.ts');

// Ganti transport SMTP dengan penangkap: ambil kode OTP dari isi email tanpa koneksi jaringan.
const mailer = await import('../src/services/mailer.ts');
const sent: Array<{ to: string; text: string; from: string; html: string }> = [];
mailer.setMailTransport({ sendMail: async (m: { to: string; text: string; from: string; html: string }) => { sent.push({ to: m.to, text: m.text, from: m.from, html: m.html }); return {}; } } as never);
const lastCode = () => /: (\d{6})/.exec(sent[sent.length - 1]!.text)![1]!;

test('OTP: kirim lewat SMTP backend, verifikasi benar, kode salah ditolak', async () => {
  const r = await otp.sendRegisterOtp('baru@example.com');
  assert.equal(sent.length, 1);
  assert.equal(sent[0]!.to, 'baru@example.com');
  assert.match(sent[0]!.from, /noreply@/);
  assert.match(sent[0]!.html, /Seika One/);
  assert.match(lastCode(), /^\d{6}$/);
  assert.ok(r.token.split('.').length === 3);
  assert.throws(() => otp.verifyRegisterOtp('baru@example.com', r.token, '000000' === lastCode() ? '111111' : '000000'), { code: 'OTP_INVALID' });
  assert.doesNotThrow(() => otp.verifyRegisterOtp('baru@example.com', r.token, lastCode()));
  // token milik email lain tidak berlaku
  assert.throws(() => otp.verifyRegisterOtp('lain@example.com', r.token, lastCode()), { code: 'OTP_INVALID' });
});

test('OTP: jeda kirim ulang, token dipalsukan, dan kunci setelah banyak salah', async () => {
  await assert.rejects(() => otp.sendRegisterOtp('baru@example.com'), { code: 'OTP_COOLDOWN' });
  const r = await otp.sendRegisterOtp('kunci@example.com');
  const [exp, nonce, sig] = r.token.split('.');
  assert.throws(() => otp.verifyRegisterOtp('kunci@example.com', `${Number(exp) + 999999}.${nonce}.${sig}`, lastCode()), { code: 'OTP_INVALID' }); // exp diperpanjang
  assert.throws(() => otp.verifyRegisterOtp('kunci@example.com', `${exp}.${nonce}.xxx`, lastCode()), { code: 'OTP_INVALID' });
  const wrong = lastCode() === '123456' ? '654321' : '123456';
  for (let i = 0; i < 5; i++) assert.throws(() => otp.verifyRegisterOtp('kunci@example.com', r.token, wrong), { code: 'OTP_INVALID' });
  assert.throws(() => otp.verifyRegisterOtp('kunci@example.com', r.token, lastCode()), { code: 'OTP_LOCKED' }); // kode benar pun ditolak
});

test('OTP: kode kedaluwarsa ditolak', async () => {
  const realNow = Date.now;
  const r = await otp.sendRegisterOtp('lama@example.com');
  const code = lastCode();
  Date.now = () => realNow() + 11 * 60_000;
  try { assert.throws(() => otp.verifyRegisterOtp('lama@example.com', r.token, code), { code: 'OTP_EXPIRED' }); } finally { Date.now = realNow; }
});

test('register menandai email terverifikasi; email admin/terdaftar ditolak sebelum OTP', async () => {
  const u = await users.register({ email: 'ok@example.com', password: 'rahasia123', emailVerified: true });
  assert.equal(u.emailVerified, true);
  assert.throws(() => users.assertRegistrable('ok@example.com'), { code: 'EMAIL_TAKEN' });
  assert.throws(() => users.assertRegistrable('boss@example.com'), { code: 'ADMIN_GOOGLE_ONLY' });
});

test('admin: overview menghitung pemasukan dan member', async () => {
  const a = await users.register({ email: 'a1@example.com', password: 'rahasia123' });
  const b = await users.register({ email: 'b1@example.com', password: 'rahasia123' });
  const db = getDb();
  const now = new Date().toISOString();
  const mk = (id: string, userId: string, amount: number, status: 'paid' | 'pending' | 'expired', paidAt?: string) => db.orders.push({
    id, userId, planId: 'premium', planName: 'Premium', period: 'bulanan', days: 30, amount, status, createdAt: now,
    expiresAt: new Date(Date.now() + 600_000).toISOString(), paidAt, payUrl: null, gatewayRef: id, checkedAt: 0, fee: 500,
  });
  mk('O1', a.id, 50_000, 'paid', now);
  mk('O2', b.id, 10_000, 'paid', new Date(Date.now() - 3 * 86_400_000).toISOString());
  mk('O3', b.id, 99_000, 'pending');
  mk('O4', b.id, 7_000, 'expired');
  const o = admin.overview();
  assert.equal(o.finance.total, 60_000);
  assert.equal(o.finance.today, 50_000);
  assert.equal(o.finance.last7, 60_000);
  assert.equal(o.finance.paidOrders, 2);
  assert.equal(o.finance.pendingOrders, 1);
  assert.equal(o.finance.pendingAmount, 99_000);
  assert.equal(o.finance.expiredOrders, 1);
  assert.equal(o.finance.byPlan[0]!.revenue, 60_000);
  assert.equal(o.users.total, db.users.length);
  assert.equal(o.series.length, 14);
  assert.equal(o.series.at(-1)!.revenue, 50_000);
  assert.equal(o.series.at(-1)!.day, dayKey());

  const list = admin.listOrders({ status: 'paid' });
  assert.equal(list.total, 2);
  assert.equal(list.items[0]!.email.endsWith('@example.com'), true);
});

test('admin: filter member, ubah paket + masa aktif, blokir, hapus', async () => {
  const owner = users.loginWithGoogle({ sub: 's-boss', email: 'boss@example.com', name: 'Boss' });
  const u = await users.register({ email: 'target@example.com', password: 'rahasia123' });
  keys.createKey(u, 'k1');
  assert.equal(admin.listUsers({ q: 'TARGET' }).total, 1);

  const upd = admin.updateUser(owner, u.id, { plan: 'premium', days: 30 });
  assert.equal(upd.plan, 'premium');
  assert.ok(upd.planExpiresAt && Date.parse(upd.planExpiresAt) > Date.now() + 29 * 86_400_000);
  assert.equal(admin.listUsers({ plan: 'premium' }).items.some((x) => x.id === u.id), true);
  assert.equal(admin.updateUser(owner, u.id, { plan: 'free' }).planExpiresAt, null);
  assert.throws(() => admin.updateUser(owner, u.id, { plan: 'ngawur' }), { code: 'VALIDATION_ERROR' });

  admin.updateUser(owner, u.id, { banned: true });
  await assert.rejects(() => users.login({ email: 'target@example.com', password: 'rahasia123' }), { code: 'ACCOUNT_SUSPENDED' });
  assert.equal(admin.listUsers({ status: 'banned' }).total, 1);
  admin.updateUser(owner, u.id, { banned: false });
  assert.equal((await users.login({ email: 'target@example.com', password: 'rahasia123' })).id, u.id);

  assert.throws(() => admin.updateUser(owner, owner.id, { banned: true }), { code: 'FORBIDDEN_TARGET' });
  assert.throws(() => admin.deleteUser(owner, owner.id), { code: 'FORBIDDEN_TARGET' });

  admin.deleteUser(owner, u.id);
  assert.equal(users.findById(u.id), null);
  assert.equal(getDb().keys.some((k) => k.userId === u.id), false);
  assert.throws(() => admin.deleteUser(owner, u.id), { code: 'NOT_FOUND' });
});

test('feedback: tersimpan, id tidak bentrok setelah hapus, tampil di admin dan bisa dihapus', async () => {
  const accountCtl = await import('../src/controllers/accountController.ts');
  const adminCtl = await import('../src/controllers/adminController.ts');
  const u = await users.register({ email: 'fb@example.com', password: 'rahasia123', emailVerified: true });
  const call = (fn: (req: never, res: never) => unknown, req: Record<string, unknown>) => {
    let out: { status: number; body: any } = { status: 200, body: null };
    const res = { status(c: number) { out.status = c; return this; }, json(b: unknown) { out.body = b; return this; } };
    return Promise.resolve(fn(req as never, res as never)).then(() => out);
  };
  const base = { user: u, body: { message: 'Halaman ini keren sekali', rating: 5 } };
  const a = await call(accountCtl.feedbackCreate, base);
  assert.equal(a.status, 201);
  const b = await call(accountCtl.feedbackCreate, { ...base, body: { message: 'Pesan kedua untuk tes' } });
  assert.notEqual(a.body.feedback.id, b.body.feedback.id);
  const list = await call(adminCtl.feedback, {});
  assert.ok(list.body.feedback.some((f: { message: string; email: string }) => f.message === 'Halaman ini keren sekali' && f.email === 'fb@example.com'));
  await call(accountCtl.adminFeedbackDelete, { params: { id: String(a.body.feedback.id) } });
  const c = await call(accountCtl.feedbackCreate, { ...base, body: { message: 'Pesan ketiga untuk tes' } });
  assert.notEqual(c.body.feedback.id, b.body.feedback.id); // id tidak dipakai ulang
  await assert.rejects(async () => accountCtl.adminFeedbackDelete({ params: { id: '99999' } } as never, {} as never), { code: 'NOT_FOUND' });
});

test('mailer: tolak penerima ditandai 400, gangguan SMTP ditandai 503 tanpa menyalahkan alamat user', async () => {
  const mailer2 = await import('../src/services/mailer.ts');
  mailer2.setMailTransport({ sendMail: async () => { throw Object.assign(new Error('550 no such user'), { responseCode: 550 }); } } as never);
  await assert.rejects(() => mailer2.sendMail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }), { code: 'MAIL_RECIPIENT_REJECTED' });
  mailer2.setMailTransport({ sendMail: async () => { throw Object.assign(new Error('Invalid login'), { code: 'EAUTH' }); } } as never);
  await assert.rejects(() => mailer2.sendMail({ to: 'x@example.com', subject: 's', html: 'h', text: 't' }), { code: 'MAIL_UNAVAILABLE' });
});

test('ganti nama: user biasa 7 hari sekali, Owner bebas', async () => {
  const u = await users.register({ email: 'nama@example.com', password: 'rahasia123', emailVerified: true });
  users.updateProfile(u, { name: 'Nama Satu' });
  assert.equal(u.name, 'Nama Satu');
  assert.ok(users.nextNameChangeAt(u));
  assert.equal(users.publicUser(u).nextNameChangeAt, users.nextNameChangeAt(u));
  assert.throws(() => users.updateProfile(u, { name: 'Nama Dua' }), { code: 'NAME_COOLDOWN' });
  assert.equal(users.updateProfile(u, { name: 'Nama Satu' }).name, 'Nama Satu'); // nama sama = tidak dihitung
  const realNow = Date.now;
  Date.now = () => realNow() + 7 * 86_400_000 + 1000;
  try { assert.equal(users.updateProfile(u, { name: 'Nama Dua' }).name, 'Nama Dua'); } finally { Date.now = realNow; }
  const owner = getDb().users.find((x) => x.role === 'admin') ?? users.loginWithGoogle({ sub: 'g-owner-name', email: 'boss@example.com', name: 'Boss', picture: '' } as never);
  assert.equal(owner.role, 'admin');
  users.updateProfile(owner, { name: 'Owner A' });
  users.updateProfile(owner, { name: 'Owner B' });
  assert.equal(owner.name, 'Owner B');
  assert.equal(users.nextNameChangeAt(owner), null);
});
