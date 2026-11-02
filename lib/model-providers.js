'use strict';
// Model profiles: the built-in Codex CLI path, plus OpenAI-compatible routers (e.g. 9Router) on loopback only.
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const DEFAULT_PROFILE = Object.freeze({ id: 'codex-sol-high', label: 'Codex · gpt-6.1-sol · high', provider: 'codex-cli', model: 'gpt-6.1-sol', effort: 'high' });
// Hồ sơ ảo: không có model riêng, văn phòng phân giải ra một hồ sơ thật khi giao việc (lib/auto-profile.js).
const AUTO_PROFILE = Object.freeze({ id: 'auto', label: 'Tự chọn (tài khoản còn nhiều hạn mức)', provider: 'auto', model: null, effort: null });
const PROVIDERS = new Set(['codex-cli', 'http-router']);
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
function loopbackUrl(value) {
  let url; try { url = new URL(value); } catch { throw fail('baseUrl của hồ sơ model không hợp lệ.'); }
  if (url.protocol !== 'http:' || !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) || url.search || url.hash || url.username || url.password) throw fail('Router model chỉ được chạy trên localhost (http://127.0.0.1:<cổng>).');
  return url.origin + url.pathname.replace(/\/+$/, '');
}
function profilesFrom(list) {
  const profiles = [DEFAULT_PROFILE], seen = new Set([DEFAULT_PROFILE.id, AUTO_PROFILE.id]);
  for (const raw of Array.isArray(list) ? list : []) {
    if (!raw || typeof raw !== 'object' || !/^[a-z0-9][a-z0-9-]{0,39}$/.test(raw.id || '') || seen.has(raw.id) || !PROVIDERS.has(raw.provider)) throw fail('Hồ sơ model trong config.json không hợp lệ: ' + String(raw?.id || '?'));
    if (typeof raw.model !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,79}$/.test(raw.model)) throw fail('Tên model không hợp lệ trong hồ sơ ' + raw.id);
    const label = typeof raw.label === 'string' && raw.label.trim() ? raw.label.trim().slice(0, 80) : raw.id + ' · ' + raw.model;
    const profile = { id: raw.id, label, provider: raw.provider, model: raw.model, effort: ['low', 'medium', 'high'].includes(raw.effort) ? raw.effort : raw.provider === 'codex-cli' ? 'high' : null };
    if (raw.provider === 'codex-cli' && raw.home !== undefined) {
      // A separate CODEX_HOME holds its own `codex login`, so each profile can be a different ChatGPT account.
      if (typeof raw.home !== 'string' || !path.isAbsolute(raw.home)) throw fail('home phải là đường dẫn tuyệt đối trong hồ sơ ' + raw.id);
      profile.home = raw.home;
    }
    if (raw.provider === 'http-router') {
      profile.baseUrl = loopbackUrl(raw.baseUrl);
      if (raw.apiKeyFile !== undefined) { if (typeof raw.apiKeyFile !== 'string' || !path.isAbsolute(raw.apiKeyFile)) throw fail('apiKeyFile phải là đường dẫn tuyệt đối trong hồ sơ ' + raw.id); profile.apiKeyFile = raw.apiKeyFile; }
      profile.maxOutputTokens = Number.isInteger(raw.maxOutputTokens) && raw.maxOutputTokens > 0 && raw.maxOutputTokens <= 32000 ? raw.maxOutputTokens : 8000;
    }
    profiles.push(Object.freeze(profile)); seen.add(raw.id);
  }
  return Object.freeze(profiles);
}
// What the web page may see: never the key file path.
const publicProfiles = profiles => profiles.map(({ id, label, provider, model, effort }) => ({ id, label, provider, model, effort }));
function readKey(profile) {
  if (!profile.apiKeyFile) return null;
  let key; try { key = fs.readFileSync(profile.apiKeyFile, 'utf8').trim(); } catch { throw fail('Không đọc được file khóa của router cho hồ sơ ' + profile.id + '.', 503); }
  if (!key || key.length > 512 || /[\r\n\x00-\x1f]/.test(key)) throw fail('File khóa của router trống hoặc không hợp lệ.', 503);
  return key;
}
function contentText(message) {
  const content = message?.content;
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.filter(part => part && part.type === 'text' && typeof part.text === 'string').map(part => part.text).join('');
  return '';
}
// Strips exactly one outer ```json fence; everything else must already be the JSON object the prompt asked for.
function unwrapJson(text) {
  const match = /^\s*```(?:json)?\s*\n([\s\S]*?)\n\s*```\s*$/.exec(text || '');
  return match ? match[1] : text;
}
function routerRequest(profile, prompt, { signal, maxBytes = 1000000, timeoutMs = 180000 } = {}) {
  return new Promise((resolve, reject) => {
    let key; try { key = readKey(profile); } catch (error) { return reject(error); }
    const body = JSON.stringify({ model: profile.model, messages: [{ role: 'user', content: prompt }], stream: false, temperature: 0, max_tokens: profile.maxOutputTokens });
    const url = new URL(profile.baseUrl + '/v1/chat/completions');
    const headers = { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Accept: 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    const request = http.request({ hostname: url.hostname.replace(/^\[|\]$/g, ''), port: url.port, path: url.pathname, method: 'POST', headers, signal, timeout: timeoutMs, agent: false }, response => {
      const chunks = []; let received = 0;
      response.on('data', chunk => { received += chunk.length; if (received > maxBytes) { response.destroy(); request.destroy(); reject(Object.assign(fail('Đầu ra của router vượt giới hạn.'), { code: 'output-limit' })); return; } chunks.push(chunk); });
      response.on('end', () => {
        let data = null; try { data = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch {}
        if (response.statusCode < 200 || response.statusCode >= 300) {
          // Never echo the router's error body: it is untrusted and may carry tokens. Map the status code instead.
          const code = response.statusCode, detail = code === 401 || code === 403 ? 'sai hoặc thiếu API key' : code === 429 ? 'tài khoản hết hạn mức hoặc bị giới hạn tốc độ' : code === 404 ? 'router không có model này' : code >= 500 ? 'router hoặc nhà cung cấp đang lỗi' : '';
          return reject(fail('Router trả HTTP ' + code + (detail ? ' (' + detail + ')' : '') + '. Kiểm tra tài khoản hoặc hạn mức trên router.', 502));
        }
        const choice = Array.isArray(data?.choices) ? data.choices[0] : null, text = contentText(choice?.message);
        if (!choice || !text) return reject(fail('Router không trả nội dung hoàn chỉnh.', 502));
        resolve({ text, usage: data.usage && typeof data.usage === 'object' ? { input_tokens: data.usage.prompt_tokens ?? null, output_tokens: data.usage.completion_tokens ?? null } : null, model: typeof data.model === 'string' ? data.model.slice(0, 80) : null, finishReason: typeof choice.finish_reason === 'string' ? choice.finish_reason : null });
      });
      response.on('error', error => reject(fail('Mất kết nối với router: ' + (error.code || 'lỗi mạng'), 502)));
    });
    request.on('timeout', () => request.destroy(fail('Router không phản hồi trong thời gian cho phép.', 504)));
    request.on('error', error => reject(error.name === 'AbortError' ? Object.assign(fail('Đã dừng.'), { code: 'aborted' }) : error.status ? error : fail('Không kết nối được router tại ' + profile.baseUrl + ' (' + (error.code || 'lỗi mạng') + '). Router đã chạy chưa?', 503)));
    request.end(body);
  });
}
// Cheap reachability probe for the web page: GET /v1/models with the same key, never a model call.
function routerHealth(profile, { timeoutMs = 4000 } = {}) {
  return new Promise(resolve => {
    let key; try { key = readKey(profile); } catch (error) { return resolve({ ok: false, detail: error.message }); }
    const url = new URL(profile.baseUrl + '/v1/models'), headers = { Accept: 'application/json' };
    if (key) headers.Authorization = 'Bearer ' + key;
    const request = http.request({ hostname: url.hostname.replace(/^\[|\]$/g, ''), port: url.port, path: url.pathname, method: 'GET', headers, timeout: timeoutMs, agent: false }, response => {
      const chunks = []; let received = 0;
      response.on('data', chunk => { received += chunk.length; if (received <= 2000000) chunks.push(chunk); });
      response.on('end', () => {
        if (response.statusCode < 200 || response.statusCode >= 300) return resolve({ ok: false, status: response.statusCode, detail: 'router trả HTTP ' + response.statusCode + (response.statusCode === 401 ? ' (sai hoặc thiếu API key)' : '') + '.' });
        let count = null; try { const data = JSON.parse(Buffer.concat(chunks).toString('utf8')); count = Array.isArray(data?.data) ? data.data.length : null; } catch {}
        resolve({ ok: true, status: response.statusCode, models: count });
      });
      response.on('error', () => resolve({ ok: false, detail: 'mất kết nối với router.' }));
    });
    request.on('timeout', () => request.destroy(new Error('timeout')));
    request.on('error', error => resolve({ ok: false, detail: error.message === 'timeout' ? 'router không phản hồi.' : 'không kết nối được router tại ' + profile.baseUrl + '. Router đã chạy chưa?' }));
    request.end();
  });
}
module.exports = { profilesFrom, publicProfiles, routerRequest, routerHealth, unwrapJson, DEFAULT_PROFILE, AUTO_PROFILE };
