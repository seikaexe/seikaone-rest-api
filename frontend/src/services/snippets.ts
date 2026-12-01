export interface Snippet { id: string; label: string; code: string; lang: 'bash' | 'text' }

// Contoh pemanggilan GET /api/aio/downloader dengan API key. Dibangkitkan dari satu definisi agar konsisten.
export function buildSnippets(origin: string, apiKey = 'YOUR_API_KEY'): Snippet[] {
  const base = `${origin}/api/aio/downloader`;
  const video = 'https://youtu.be/VIDEO_ID';
  const s = (id: string, label: string, code: string, lang: 'bash' | 'text' = 'text'): Snippet => ({ id, label, code, lang });
  return [
    s('curl', 'cURL', `curl -G "${base}" \\\n  -H 'X-API-Key: ${apiKey}' \\\n  --data-urlencode 'url=${video}'`, 'bash'),
    s('js', 'JavaScript', `const url = "${base}?url=" + encodeURIComponent("${video}");\nconst res = await fetch(url, { headers: { "X-API-Key": "${apiKey}" } });\nconsole.log(await res.json());`),
    s('ts', 'TypeScript', `interface AioResult { success: boolean; extractor: string | null; id: string | null; title: string | null; formats: Array<{ formatId: string | null; ext: string | null; resolution: string | null; url: string }> }\n\nconst url = "${base}?url=" + encodeURIComponent("${video}");\nconst res = await fetch(url, { headers: { "X-API-Key": "${apiKey}" } });\nconst data: AioResult = await res.json();`),
    s('node', 'NodeJS', `const url = "${base}?url=" + encodeURIComponent("${video}");\nconst res = await fetch(url, { headers: { "X-API-Key": process.env.SEIKAONE_API_KEY } }); // Node.js 18+\nconsole.log(await res.json());`),
    s('py', 'Python', `import requests\n\nr = requests.get(\n    "${base}",\n    headers={"X-API-Key": "${apiKey}"},\n    params={"url": "${video}"},\n    timeout=10,\n)\nprint(r.json())`),
    s('go', 'Go', `package main\n\nimport (\n\t"fmt"\n\t"io"\n\t"net/http"\n\t"net/url"\n)\n\nfunc main() {\n\tu := "${base}?url=" + url.QueryEscape("${video}")\n\treq, _ := http.NewRequest("GET", u, nil)\n\treq.Header.Set("X-API-Key", "${apiKey}")\n\tres, err := http.DefaultClient.Do(req)\n\tif err != nil {\n\t\tpanic(err)\n\t}\n\tdefer res.Body.Close()\n\tb, _ := io.ReadAll(res.Body)\n\tfmt.Println(string(b))\n}`),
    s('php', 'PHP', `<?php\n$ch = curl_init("${base}?url=" . urlencode("${video}"));\ncurl_setopt_array($ch, [\n  CURLOPT_HTTPHEADER => ["X-API-Key: ${apiKey}"],\n  CURLOPT_RETURNTRANSFER => true,\n]);\necho curl_exec($ch);`),
    s('java', 'Java', `String target = "${base}?url=" + java.net.URLEncoder.encode("${video}", java.nio.charset.StandardCharsets.UTF_8);\nHttpClient client = HttpClient.newHttpClient();\nHttpRequest req = HttpRequest.newBuilder(URI.create(target))\n    .header("X-API-Key", "${apiKey}")\n    .GET()\n    .build();\nSystem.out.println(client.send(req, HttpResponse.BodyHandlers.ofString()).body());`),
    s('kt', 'Kotlin', `val target = "${base}?url=" + java.net.URLEncoder.encode("${video}", "UTF-8")\nval client = java.net.http.HttpClient.newHttpClient()\nval req = java.net.http.HttpRequest.newBuilder(java.net.URI.create(target))\n    .header("X-API-Key", "${apiKey}")\n    .GET()\n    .build()\nprintln(client.send(req, java.net.http.HttpResponse.BodyHandlers.ofString()).body())`),
    s('swift', 'Swift', `var comps = URLComponents(string: "${base}")!\ncomps.queryItems = [URLQueryItem(name: "url", value: "${video}")]\nvar req = URLRequest(url: comps.url!)\nreq.setValue("${apiKey}", forHTTPHeaderField: "X-API-Key")\nlet (data, _) = try await URLSession.shared.data(for: req)\nprint(String(data: data, encoding: .utf8)!)`),
    s('cs', 'C#', `using var http = new HttpClient();\nhttp.DefaultRequestHeaders.Add("X-API-Key", "${apiKey}");\nvar res = await http.GetAsync("${base}?url=" + Uri.EscapeDataString("${video}"));\nConsole.WriteLine(await res.Content.ReadAsStringAsync());`),
    s('rust', 'Rust', `// Cargo: reqwest = { version = "0.12" }, tokio\nlet res = reqwest::Client::new()\n    .get("${base}")\n    .header("X-API-Key", "${apiKey}")\n    .query(&[("url", "${video}")])\n    .send()\n    .await?;\nprintln!("{}", res.text().await?);`),
  ];
}
