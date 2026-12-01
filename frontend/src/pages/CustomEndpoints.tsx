import { useRef, useState, type FormEvent } from 'react';
import { Copy, Layers, Pencil, Play, Plus, Trash2 } from 'lucide-react';
import { api } from '../services/api';
import { API_URL } from '../config';
import { useFetch } from '../hooks/useFetch';
import { usePageMeta } from '../hooks/usePageMeta';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { Modal } from '../components/Modal';
import { useConfirm } from '../components/Confirm';
import { EmptyState, ErrorState, Loading, PageHead } from '../components/ui';
import type { CustomEndpoint, CustomEndpointParam, CustomEndpointTestResult } from '../types';
import '../styles/custom-endpoints.css';

// Kolom teknis (path, kode, URL, nama param): matikan autocorrect/kapital otomatis/saran kata dari keyboard HP,
// kalau tidak "fetch" jadi "Fetch" dan "params" diganti kata lain saat mengetik.
const RAW = { autoCapitalize: 'off', autoCorrect: 'off', autoComplete: 'off', spellCheck: false } as const;

const emptyParam = (): CustomEndpointParam => ({ name: '', in: 'query', required: false, type: 'string', placeholder: '' });

type Mode = 'code' | 'static' | 'fetch';

interface FormState {
  catMode: 'existing' | 'new';
  catExisting: string; // nama kategori yang dipilih dari daftar
  catNew: string; // nama kategori baru yang diketik
  method: 'GET' | 'POST';
  slug: string; // bagian path setelah /api/
  description: string;
  mode: Mode;
  code: string;
  responseText: string; // JSON mentah di textarea
  fetchUrl: string;
  fetchMethod: 'GET' | 'POST';
  params: CustomEndpointParam[];
}

const EXAMPLES: { label: string; code: string }[] = [
  {
    label: 'Ambil JSON dari API',
    code: [
      '// params = nilai dari URL (?username=...). fetch = ambil data dari URL lain.',
      "const res = await fetch('https://api.github.com/users/' + encodeURIComponent(params.username));",
      "if (!res.ok) throw new Error('GitHub membalas ' + res.status);",
      'const data = await res.json();',
      '',
      'return {',
      '  nama: data.name,',
      '  repo: data.public_repos,',
      '};',
    ].join('\n'),
  },
  {
    label: 'Scrape judul halaman',
    code: [
      'const res = await fetch(params.url);',
      'const html = await res.text();',
      'const ambil = (re) => (re.exec(html) || [])[1];',
      '',
      'return {',
      '  url: params.url,',
      "  judul: (ambil(/<title[^>]*>([^<]*)<\\/title>/i) || '').trim(),",
      '  deskripsi: ambil(/<meta[^>]+name=["\']description["\'][^>]+content=["\']([^"\']*)["\']/i),',
      '};',
    ].join('\n'),
  },
  {
    label: 'Olah teks (tanpa fetch)',
    code: [
      '// Tidak butuh fetch: olah teks langsung.',
      "const teks = params.teks || '';",
      '',
      'return {',
      '  panjang: teks.length,',
      '  kata: teks.trim().split(/\\s+/).filter(Boolean).length,',
      "  terbalik: [...teks].reverse().join(''),",
      '};',
    ].join('\n'),
  },
];

const catKey = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();

const blankForm = (): FormState => ({
  catMode: 'new',
  catExisting: '',
  catNew: '',
  method: 'GET',
  slug: '',
  description: '',
  mode: 'code',
  code: EXAMPLES[0].code,
  responseText: '{\n  "pesan": "Halo {{nama}}"\n}',
  fetchUrl: '',
  fetchMethod: 'GET',
  params: [],
});

// Path hanya huruf kecil, angka, - _ dan /. Dirapikan saat mengetik supaya tidak ada galat di server.
const cleanSlug = (v: string) => v.toLowerCase().replace(/\s+/g, '-').replace(/[^a-z0-9_\-/]/g, '').replace(/^\/+/, '').replace(/\/{2,}/g, '/');

const MODE_LABEL: Record<CustomEndpoint['mode'], string> = { code: 'Kode', fetch: 'Scrape URL', static: 'Respons otomatis' };

function curlFor(e: CustomEndpoint): string {
  const url = `${API_URL}${e.path}`;
  const sample = (p: CustomEndpointParam) => p.placeholder || 'nilai';
  if (e.method === 'GET') {
    return [`curl -G '${url}'`, "  -H 'X-API-Key: ISI_API_KEY_KAMU'", ...e.params.map((p) => `  --data-urlencode '${p.name}=${sample(p)}'`)].join(' \\\n');
  }
  const body = JSON.stringify(Object.fromEntries(e.params.map((p) => [p.name, sample(p)])));
  return [`curl -X POST '${url}'`, "  -H 'X-API-Key: ISI_API_KEY_KAMU'", "  -H 'Content-Type: application/json'", `  -d '${body}'`].join(' \\\n');
}

export default function CustomEndpoints() {
  const confirm = useConfirm();
  usePageMeta('Custom Endpoints', 'Tambah endpoint dengan menempel kode, scrape URL, atau respons otomatis (khusus Owner)');
  const { user } = useAuth();
  const toast = useToast();
  const isOwner = !!user?.isOwner;
  const { data, error, loading, retry } = useFetch(async (s) => (isOwner ? api.customEndpoints(s) : { endpoints: [], categories: [] }), [isOwner]);

  const categories = data?.categories ?? [];
  const newNameRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<CustomEndpoint | null>(null);
  const [form, setForm] = useState<FormState>(blankForm());
  const [busy, setBusy] = useState(false);
  const [testValues, setTestValues] = useState<Record<string, string>>({});
  const [testResult, setTestResult] = useState<CustomEndpointTestResult | null>(null);
  const [testing, setTesting] = useState(false);

  if (!isOwner) {
    return (
      <section className="container section narrow ce-page">
        <PageHead eyebrow="Pages" title="Custom Endpoints" />
        <EmptyState title="Khusus Owner" hint="Halaman ini hanya bisa diakses oleh akun Owner" />
      </section>
    );
  }

  const setField = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));
  const resetTest = () => { setTestValues({}); setTestResult(null); };

  const openCreate = () => {
    setEditing(null);
    const f = blankForm();
    if (categories.length) { f.catMode = 'existing'; f.catExisting = categories[0].name; }
    setForm(f); resetTest(); setOpen(true);
  };

  const openEdit = (e: CustomEndpoint) => {
    setEditing(e);
    setForm({
      catMode: categories.some((c) => c.name === e.categoryName) ? 'existing' : 'new',
      catExisting: e.categoryName,
      catNew: e.categoryName,
      method: e.method,
      slug: e.path.replace(/^\/(?:custom\/)?/, ''),
      description: e.description,
      mode: e.mode,
      code: e.code ?? '',
      responseText: JSON.stringify(e.response ?? {}, null, 2),
      fetchUrl: e.fetch?.url ?? '',
      fetchMethod: e.fetch?.method ?? 'GET',
      params: e.params.map((p) => ({ ...p })),
    });
    resetTest();
    setOpen(true);
  };

  const addParam = () => setForm((f) => ({ ...f, params: [...f.params, emptyParam()] }));
  const updateParam = (i: number, patch: Partial<CustomEndpointParam>) =>
    setForm((f) => ({ ...f, params: f.params.map((p, idx) => (idx === i ? { ...p, ...patch } : p)) }));
  const removeParam = (i: number) => setForm((f) => ({ ...f, params: f.params.filter((_, idx) => idx !== i) }));

  const applyExample = async (code: string) => {
    const isExample = EXAMPLES.some((x) => x.code === form.code);
    if (form.code.trim() && !isExample && !(await confirm({ title: 'Ganti kode?', message: 'Kode yang sekarang akan diganti dengan contoh ini.', confirmLabel: 'Ya, ganti' }))) return;
    setField('code', code);
    setTestResult(null);
  };

  const runTest = async () => {
    if (!form.code.trim()) { toast('Tempel kodenya dulu', 'error'); return; }
    setTesting(true);
    setTestResult(null);
    try {
      const r = await api.testCustomEndpoint({ code: form.code, method: form.method, values: testValues });
      setTestResult(r);
      // Parameter yang ditemukan di kode otomatis muncul sebagai kolom isian (dan jadi parameter endpoint saat disimpan).
      const have = new Set(form.params.map((p) => p.name));
      const added = r.detected.filter((d) => !have.has(d.name));
      if (added.length) setForm((f) => ({ ...f, params: [...f.params, ...added] }));
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setTesting(false);
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const slug = form.slug.trim().replace(/^\/+|\/+$/g, '');
    const categoryName = form.catMode === 'existing' ? form.catExisting : form.catNew.trim();
    if (!categoryName) { toast('Pilih atau isi kategori', 'error'); return; }
    if (clash) { toast(`Kategori "${clash.name}" sudah ada, pilih: gabung ke kategori itu atau pakai nama lain`, 'error'); return; }
    if (!slug) { toast('Path endpoint wajib diisi', 'error'); return; }
    if (form.mode === 'code' && !form.code.trim()) { toast('Kode wajib diisi', 'error'); return; }

    let response: Record<string, unknown> | undefined;
    if (form.mode === 'static') {
      try {
        response = form.responseText.trim() ? JSON.parse(form.responseText) : {};
      } catch {
        toast('Respons otomatis harus JSON yang valid', 'error');
        return;
      }
    }

    const payload: Partial<CustomEndpoint> = {
      categoryName,
      method: form.method,
      path: `/${slug}`,
      description: form.description.trim(),
      mode: form.mode,
      params: form.params.filter((p) => p.name.trim()),
      ...(form.mode === 'code' ? { code: form.code } : form.mode === 'static' ? { response } : { fetch: { url: form.fetchUrl.trim(), method: form.fetchMethod } }),
    };

    setBusy(true);
    try {
      if (editing) {
        await api.updateCustomEndpoint(editing.id, payload);
        toast('Endpoint diperbarui', 'success');
      } else {
        await api.createCustomEndpoint(payload);
        toast('Endpoint dibuat dan langsung aktif', 'success');
      }
      setOpen(false);
      retry();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const toggleEnabled = async (e: CustomEndpoint) => {
    try { await api.updateCustomEndpoint(e.id, { enabled: !e.enabled }); retry(); }
    catch (err) { toast((err as Error).message, 'error'); }
  };

  const remove = async (e: CustomEndpoint) => {
    if (!(await confirm({ title: 'Hapus endpoint?', message: <><code>{e.method} {e.path}</code> akan dihapus.{e.mode === 'code' ? ' File kodenya di folder scrape juga dihapus.' : ''}</>, confirmLabel: 'Ya, hapus', danger: true }))) return;
    try { await api.deleteCustomEndpoint(e.id); toast('Endpoint dihapus', 'success'); retry(); }
    catch (err) { toast((err as Error).message, 'error'); }
  };

  const copyCurl = async (e: CustomEndpoint) => {
    try { await navigator.clipboard.writeText(curlFor(e)); toast('cURL disalin', 'success'); }
    catch { toast('Tidak bisa menyalin otomatis, salin manual dari dokumentasi', 'error'); }
  };

  const namedParams = form.params.filter((p) => p.name.trim());

  // Nama kategori baru yang ternyata sudah ada: tanyakan mau diletakkan di mana, jangan membuat kategori ganda.
  const clash = form.catMode === 'new' && form.catNew.trim() ? categories.find((c) => catKey(c.name) === catKey(form.catNew)) : undefined;

  const groupMap = new Map<string, CustomEndpoint[]>();
  for (const e of data?.endpoints ?? []) groupMap.set(e.categoryName, [...(groupMap.get(e.categoryName) ?? []), e]);
  const groups = [...groupMap.entries()];

  return (
    <section className="container section ce-page">
      <PageHead
        eyebrow="Pages"
        title="Custom Endpoints"
        desc="Khusus Owner: tempel kode, scrape URL, atau respons otomatis, endpoint langsung aktif tanpa restart"
        actions={<button type="button" className="btn btn-dark btn-sm" onClick={openCreate}><Plus size={14} /> Add Endpoint</button>}
      />

      {loading && !data && <Loading />}
      {error && <ErrorState message={error.message} onRetry={retry} />}
      {data && data.endpoints.length === 0 && <EmptyState title="Belum ada endpoint kustom" hint='Klik "Add Endpoint", tempel kodenya, selesai' />}

      {data && data.endpoints.length > 0 && (
        <div className="ce-groups">
          {groups.map(([cat, list]) => (
            <div className="card ce-group" key={cat}>
              <div className="ce-group-head"><Layers size={12} /> <b>{cat}</b> <span className="muted">{list.length}</span></div>
              {list.map((e) => (
                <div className={`ce-item ${e.enabled ? '' : 'ce-off'}`} key={e.id}>
                  <div className="ce-item-main">
                    <span className={`badge badge-${e.method.toLowerCase()}`}>{e.method}</span>
                    <span className="ce-path">/api{e.path}</span>
                    <span className="ce-meta">{MODE_LABEL[e.mode]}{e.enabled ? '' : ' · nonaktif'}</span>
                  </div>
                  <div className="ce-actions">
                    <button type="button" className="icon-btn" aria-label="Salin cURL" title="Salin cURL" onClick={() => copyCurl(e)}><Copy size={13} /></button>
                    <button type="button" className="icon-btn" aria-label="Edit endpoint" title="Edit" onClick={() => openEdit(e)}><Pencil size={13} /></button>
                    <button type="button" className="btn btn-line btn-sm" onClick={() => toggleEnabled(e)}>{e.enabled ? 'Matikan' : 'Aktifkan'}</button>
                    <button type="button" className="icon-btn" aria-label="Hapus endpoint" title="Hapus" onClick={() => remove(e)}><Trash2 size={13} /></button>
                  </div>
                </div>
              ))}
            </div>
          ))}
          <p className="muted small">Endpoint aktif otomatis tampil di Docs pada kategorinya, dipanggil dengan <code>X-API-Key</code>; kuota harian ikut terpakai</p>
        </div>
      )}

      <Modal open={open} onClose={() => setOpen(false)} label={editing ? 'Edit endpoint' : 'Tambah endpoint'} wide closeOnBackdrop={false}>
        <h3>{editing ? 'Edit Endpoint' : 'Add Endpoint'}</h3>
        <form className="form" onSubmit={submit}>
          <div className="ce-field-row">
            <label>
              Kategori
              <select
                value={form.catMode === 'existing' ? form.catExisting : '__new'}
                onChange={(e) => {
                  if (e.target.value === '__new') { setForm((f) => ({ ...f, catMode: 'new' })); setTimeout(() => newNameRef.current?.focus(), 0); }
                  else setForm((f) => ({ ...f, catMode: 'existing', catExisting: e.target.value }));
                }}
              >
                {categories.map((c) => <option key={c.id} value={c.name}>{c.name} ({c.count})</option>)}
                <option value="__new">+ Kategori baru…</option>
              </select>
            </label>
            <label>
              Method
              <select value={form.method} onChange={(e) => setField('method', e.target.value as 'GET' | 'POST')}>
                <option value="GET">GET</option>
                <option value="POST">POST</option>
              </select>
            </label>
          </div>
          {form.catMode === 'new' && (
            <label>
              Nama kategori baru
              <input ref={newNameRef} value={form.catNew} onChange={(e) => setField('catNew', e.target.value)} maxLength={60} placeholder="misalnya Tools" autoComplete="off" required />
            </label>
          )}
          {clash && (
            <div className="ce-clash" role="alert">
              <p>Kategori <b>{clash.name}</b> sudah ada ({clash.count} endpoint). Mau diletakkan di mana?</p>
              <div className="ce-clash-btns">
                <button type="button" className="btn btn-dark btn-sm" onClick={() => setForm((f) => ({ ...f, catMode: 'existing', catExisting: clash.name }))}>Gabung ke &quot;{clash.name}&quot;</button>
                <button type="button" className="btn btn-line btn-sm" onClick={() => { setField('catNew', ''); newNameRef.current?.focus(); }}>Pakai nama lain</button>
              </div>
            </div>
          )}

          <label>
            Path
            <div className="ce-prefix">
              <span>/api/</span>
              <input value={form.slug} onChange={(e) => setField('slug', cleanSlug(e.target.value))} placeholder="nama-endpoint" inputMode="url" {...RAW} required />
            </div>
          </label>

          <label>Deskripsi<textarea value={form.description} onChange={(e) => setField('description', e.target.value)} rows={2} maxLength={300} /></label>

          <label>
            Mode
            <select value={form.mode} onChange={(e) => setField('mode', e.target.value as Mode)}>
              <option value="code">Kode JavaScript (disimpan ke folder scrape)</option>
              <option value="fetch">Teruskan ke URL (scrape sederhana)</option>
              <option value="static">Respons otomatis (JSON tetap)</option>
            </select>
          </label>

          {form.mode === 'code' && (
            <div className="ce-code-box">
              <div className="block-head" style={{ marginBottom: 6 }}>
                <span className="muted small">KODE</span>
                <span className="ce-examples">
                  {EXAMPLES.map((x) => <button key={x.label} type="button" className="btn btn-line btn-sm" onClick={() => applyExample(x.code)}>{x.label}</button>)}
                </span>
              </div>
              <textarea
                className="ce-mono ce-code"
                value={form.code}
                onChange={(e) => setField('code', e.target.value)}
                rows={12}
                wrap="off"
                aria-label="Kode endpoint"
                placeholder={'return { pesan: "Halo " + params.nama };'}
                {...RAW}
              />
              <p className="muted small">Tulis isi fungsinya saja, tersedia <code>params</code>, <code>query</code>, <code>body</code>, <code>fetch</code>, <code>log()</code>, akhiri dengan <code>return {'{ ... }'}</code>, disimpan otomatis sebagai file di <code>scrape/custom/</code></p>

              <div className="ce-test">
                <div className="block-head" style={{ marginBottom: 6 }}>
                  <span className="muted small">TES KODE</span>
                  <button type="button" className="btn btn-line btn-sm" onClick={runTest} disabled={testing}><Play size={12} /> {testing ? 'Menjalankan…' : 'Jalankan tes'}</button>
                </div>
                {namedParams.length === 0 && <p className="muted small">Klik &quot;Jalankan tes&quot;, parameter yang dipakai kode (<code>params.nama</code>) otomatis muncul di sini</p>}
                {form.params.map((p, i) => p.name.trim() && (
                  <input key={i} value={testValues[p.name] ?? ''} onChange={(e) => setTestValues((v) => ({ ...v, [p.name]: e.target.value }))} placeholder={`Nilai tes untuk ${p.name}${p.required ? ' (wajib)' : ''}`} {...RAW} />
                ))}
                {testResult && (
                  <div>
                    <p className={`small ce-status ${testResult.ok ? 'ce-ok' : 'ce-bad'}`}>{testResult.ok ? `Berhasil (${testResult.ms} ms)` : `Gagal (${testResult.ms} ms): ${testResult.error}`}</p>
                    {testResult.ok && <pre className="ce-out">{JSON.stringify(testResult.output, null, 2)}</pre>}
                    {testResult.logs.length > 0 && <pre className="ce-out">{testResult.logs.join('\n')}</pre>}
                  </div>
                )}
              </div>
            </div>
          )}

          <div>
            <div className="block-head" style={{ marginBottom: 6 }}>
              <span className="muted small">PARAMETER</span>
              <button type="button" className="btn btn-line btn-sm" onClick={addParam}><Plus size={12} /> Param</button>
            </div>
            {form.params.length === 0 && (
              <p className="muted small">
                {form.mode === 'code'
                  ? 'Kosong tidak apa-apa: parameter dibaca otomatis dari kode saat disimpan (misalnya params.nama)'
                  : <>Belum ada parameter, dipakai sebagai <code>{'{{nama}}'}</code> di respons atau URL scrape</>}
              </p>
            )}
            <div className="ce-params">
              {form.params.map((p, i) => (
                <div className="ce-param" key={i}>
                  <div className="ce-param-grid">
                    <input value={p.name} onChange={(e) => updateParam(i, { name: e.target.value })} placeholder="nama_param" {...RAW} />
                    <select value={p.in} onChange={(e) => updateParam(i, { in: e.target.value as 'query' | 'body' })}>
                      <option value="query">query</option>
                      <option value="body">body</option>
                    </select>
                    <label className="ce-req"><input type="checkbox" checked={p.required} onChange={(e) => updateParam(i, { required: e.target.checked })} /> wajib</label>
                    <button type="button" className="icon-btn" aria-label="Hapus parameter" onClick={() => removeParam(i)}><Trash2 size={13} /></button>
                  </div>
                  <input value={p.placeholder ?? ''} onChange={(e) => updateParam(i, { placeholder: e.target.value })} placeholder="contoh nilai (opsional)" {...RAW} />
                </div>
              ))}
            </div>
          </div>

          {form.mode === 'static' && (
            <label>
              Respons otomatis (JSON)
              <textarea className="ce-mono" value={form.responseText} onChange={(e) => setField('responseText', e.target.value)} rows={6} {...RAW} />
            </label>
          )}

          {form.mode === 'fetch' && (
            <>
              <label>URL scrape<input className="ce-mono" value={form.fetchUrl} onChange={(e) => setField('fetchUrl', e.target.value)} placeholder="https://contoh.com/api?q={{q}}" inputMode="url" {...RAW} required /></label>
              <label>
                Method ke upstream
                <select value={form.fetchMethod} onChange={(e) => setField('fetchMethod', e.target.value as 'GET' | 'POST')}>
                  <option value="GET">GET</option>
                  <option value="POST">POST</option>
                </select>
              </label>
            </>
          )}

          {form.mode !== 'code' && <p className="muted small">Gunakan <code>{'{{nama_param}}'}</code> untuk menyisipkan nilai parameter ke respons atau URL</p>}
          <div className="modal-actions">
            <button type="button" className="btn btn-line btn-sm" onClick={() => setOpen(false)}>Batal</button>
            <button className="btn btn-dark btn-sm" disabled={busy}>{busy ? 'Menyimpan…' : editing ? 'Simpan' : 'Buat Endpoint'}</button>
          </div>
        </form>
      </Modal>
    </section>
  );
}
