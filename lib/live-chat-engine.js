'use strict';
// Động cơ chạy AI CLI trực tiếp & phát luồng SSE cho Khung Chat (Claude Code, OpenAI Codex, Gemini/Antigravity).
// - Đóng stdin chuẩn & gắn .on('error', () => {}) tránh treo tiến trình hay vỡ pipe EPIPE trên Windows.
// - Tôn trọng chế độ kiểm thử VP_LIVE_QUOTA=0 / VP_NO_LIVE_CLI=1 (không bao giờ gọi LLM tốn phí trong unit/HTTP test).
// - Mọi tệp đính kèm (@file) được đọc qua readSelected() (lib/project-files.js) để chặn bí mật & symlink.

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const cp = require('node:child_process');
const { readSelected } = require('./project-files');
const { maskSecrets } = require('./agy-council');

const STREAM_TIMEOUT_MS = 180000;

function isTestOffline() {
  return process.env.VP_LIVE_QUOTA === '0' || process.env.VP_NO_LIVE_CLI === '1';
}

function findOnPath(names) {
  const pathEnv = process.env.PATH || '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  const exts = process.platform === 'win32' ? ['.cmd', '.exe', '.bat', ''] : [''];
  for (const name of names) {
    for (const d of dirs) {
      for (const ext of exts) {
        const full = path.join(d, name + ext);
        try {
          if (fs.existsSync(full) && fs.statSync(full).isFile()) return full;
        } catch {}
      }
    }
  }
  return null;
}

function resolveCodexBinary() {
  try {
    return require('./agent-runner').executable();
  } catch {
    return findOnPath(['codex']);
  }
}

function buildAugmentedPrompt(userText, { projectPath, attachments = [], mode = 'ask' } = {}) {
  const blocks = [];
  if (mode === 'plan') {
    blocks.push('[Chế độ Lập kế hoạch — CHỈ phân tích & đề xuất, KHÔNG sửa tệp trên đĩa.]');
  } else if (mode === 'ask') {
    blocks.push('[Chế độ Hỏi trước / HITL — ưu tiên giải thích rõ kế hoạch và đề xuất thay đổi để người dùng duyệt.]');
  }

  const attachedNames = [];
  if (projectPath && Array.isArray(attachments) && attachments.length) {
    const proj = { id: 'local', name: path.basename(projectPath), path: projectPath, mode: 'project' };
    for (const rel of attachments.slice(0, 5)) {
      try {
        const f = readSelected(proj, String(rel));
        attachedNames.push(f.path);
        blocks.push(`--- Tệp đính kèm: ${f.path} (${f.lines} dòng) ---\n${f.text}\n--- Hết tệp ${f.path} ---`);
      } catch {}
    }
  }

  blocks.push(String(userText || '').trim());
  return { fullPrompt: blocks.join('\n\n'), attachedNames };
}

class LiveChatEngine {
  constructor() {
    this.activeRuns = new Map(); // sessionId -> { child, timer, aborted }
  }

  isRunning(sessionId) {
    return this.activeRuns.has(sessionId);
  }

  abort(sessionId) {
    const run = this.activeRuns.get(sessionId);
    if (!run) return false;
    run.aborted = true;
    clearTimeout(run.timer);
    this.activeRuns.delete(sessionId);
    try {
      if (process.platform === 'win32' && run.child && run.child.pid) {
        cp.spawnSync('taskkill', ['/PID', String(run.child.pid), '/T', '/F'], { windowsHide: true, timeout: 3000 });
      } else if (run.child) {
        run.child.kill('SIGTERM');
      }
    } catch {
      try { run.child.kill(); } catch {}
    }
    return true;
  }

  stopAll() {
    for (const sid of [...this.activeRuns.keys()]) this.abort(sid);
  }

  /**
   * Chạy 1 lượt trả lời live streaming qua CLI tương ứng với slot đang chọn.
   * Trả Promise<{ ok, live, text, steps, cliSessionId, aborted, fallbackReason }>
   */
  runTurn({ sessionId, slot, prompt, projectPath, mode = 'ask', attachments = [], cliSessionId = null, slotEnv = null, modelId = null, effort = null, onStep, onDelta }) {
    if (this.activeRuns.has(sessionId)) {
      this.abort(sessionId);
    }

    const cwd = (projectPath && fs.existsSync(projectPath)) ? projectPath : process.cwd();
    const { fullPrompt, attachedNames } = buildAugmentedPrompt(prompt, { projectPath: cwd, attachments, mode });
    const env = slotEnv ? { ...process.env, ...slotEnv } : { ...process.env };
    const pickedModel = modelId || slot?.modelId || null;
    const pickedEffort = effort || slot?.effort || null;

    if (attachedNames.length && onStep) {
      onStep('Đã nạp ' + attachedNames.length + ' tệp ngữ cảnh: ' + attachedNames.join(', '));
    }

    if (isTestOffline()) {
      return Promise.resolve({ ok: false, live: false, fallbackReason: 'offline-test-mode', attachedNames });
    }

    const family = slot?.family || 'claude';
    if (family === 'claude') {
      return this._runClaude({ sessionId, cwd, prompt: fullPrompt, mode, modelId: pickedModel, effort: pickedEffort, cliSessionId, env, onStep, onDelta, attachedNames });
    }
    if (family === 'codex') {
      return this._runCodex({ sessionId, cwd, prompt: fullPrompt, mode, modelId: pickedModel, effort: pickedEffort, cliSessionId, env, onStep, onDelta, attachedNames });
    }
    // Antigravity / Gemini: ưu tiên agy.exe chính chủ -> gemini CLI -> codex -> claude
    const agyBin = findOnPath(['agy']);
    if (agyBin) {
      return this._runAgy({ sessionId, agyBin, cwd, prompt: fullPrompt, mode, modelId: pickedModel, effort: pickedEffort, cliSessionId, env, onStep, onDelta, attachedNames });
    }
    const geminiBin = findOnPath(['gemini']);
    if (geminiBin) {
      return this._runGemini({ sessionId, cwd, prompt: fullPrompt, env, onStep, onDelta, attachedNames });
    }
    const codexBin = resolveCodexBinary();
    if (codexBin) {
      if (onStep) onStep('Antigravity đang dùng động cơ cục bộ qua Codex CLI cho phiên này');
      return this._runCodex({ sessionId, cwd, prompt: fullPrompt, mode, modelId: pickedModel, effort: pickedEffort, cliSessionId, env, onStep, onDelta, attachedNames });
    }
    const claudeBin = findOnPath(['claude']);
    if (claudeBin) {
      if (onStep) onStep('Antigravity đang dùng động cơ cục bộ qua Claude Code CLI cho phiên này');
      return this._runClaude({ sessionId, cwd, prompt: fullPrompt, mode, modelId: pickedModel, effort: pickedEffort, cliSessionId, env, onStep, onDelta, attachedNames });
    }
    return Promise.resolve({ ok: false, live: false, fallbackReason: 'cli-not-found', attachedNames });
  }

  _runAgy({ sessionId, agyBin, cwd, prompt, mode, modelId, effort, cliSessionId, env, onStep, onDelta, attachedNames }) {
    return new Promise((resolve) => {
      const agyMode = mode === 'auto' ? 'accept-edits' : 'plan';
      const cliArgs = ['--output-format', 'stream-json', '--mode', agyMode];
      const effRaw = String(effort || '').trim().toLowerCase();
      const effTier = (effRaw === 'low' || effRaw === 'medium' || effRaw === 'high' || effRaw === 'xhigh')
        ? effRaw
        : (effRaw === 'max' ? 'xhigh' : 'high');
      const AGY_BASES = new Set(['gemini-4-carbon', 'gemini-4-neon', 'gemini-4-hydrogen', 'claude-opus-5-5', 'claude-sonnet-5-5']);
      const NO_XHIGH = new Set(['gemini-4-carbon', 'claude-opus-5-5', 'claude-sonnet-5-5']);
      let resolvedModel = String(modelId || '').trim();
      if (AGY_BASES.has(resolvedModel)) {
        const tier = NO_XHIGH.has(resolvedModel) && effTier === 'xhigh' ? 'high' : effTier;
        resolvedModel = resolvedModel + '-' + tier;
      } else if (/-(?:low|medium|high|xhigh)$/i.test(resolvedModel) && effRaw && effRaw !== 'auto') {
        const baseName = resolvedModel.replace(/-(?:low|medium|high|xhigh)$/i, '');
        const tier = NO_XHIGH.has(baseName) && effTier === 'xhigh' ? 'high' : effTier;
        resolvedModel = baseName + '-' + tier;
      }
      if (/^[a-z0-9._-]{3,56}$/i.test(resolvedModel) && (/(?:-(?:low|medium|high|xhigh))$/i.test(resolvedModel) || /^gemini-pro-orchestrator/i.test(resolvedModel))) {
        cliArgs.push('--model', resolvedModel);
      }
      if (cliSessionId && /^[0-9a-f-]{16,}$/i.test(cliSessionId)) {
        cliArgs.push('--resume', cliSessionId);
      }
      cliArgs.push('-p', prompt);

      if (onStep) onStep('Đang kết nối trực tiếp Antigravity CLI (agy)...');

      let child;
      try {
        const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(agyBin);
        const exe = isCmd ? 'cmd.exe' : agyBin;
        const spawnArgs = isCmd ? ['/d', '/s', '/c', agyBin, ...cliArgs] : cliArgs;
        child = cp.spawn(exe, spawnArgs, {
          cwd,
          env: env || { ...process.env },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (err) {
        return resolve({ ok: false, live: false, fallbackReason: err.message, attachedNames });
      }

      const runState = { child, timer: null, aborted: false };
      this.activeRuns.set(sessionId, runState);

      if (child.stdin) {
        child.stdin.on('error', () => {});
        child.stdin.end();
      }

      let buf = '';
      let finalText = '';
      let streamedText = '';
      let detectedSessionId = cliSessionId || null;
      const steps = [];
      let errText = '';
      let done = false;

      const finish = (ok, fallbackReason = null) => {
        if (done) return;
        done = true;
        clearTimeout(runState.timer);
        if (this.activeRuns.get(sessionId) === runState) this.activeRuns.delete(sessionId);
        const textOut = maskSecrets((finalText || streamedText || '').trim());
        resolve({
          ok: ok && (!!textOut || runState.aborted),
          live: true,
          text: textOut || (runState.aborted ? '(Đã dừng phản hồi theo yêu cầu của bạn.)' : ''),
          steps,
          cliSessionId: detectedSessionId,
          aborted: runState.aborted,
          fallbackReason: ok ? null : (fallbackReason || maskSecrets(errText).slice(0, 200)),
          attachedNames,
        });
      };

      runState.timer = setTimeout(() => {
        this.abort(sessionId);
        finish(false, 'Quá thời gian chờ phản hồi từ Antigravity CLI (180s).');
      }, STREAM_TIMEOUT_MS);

      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed[0] !== '{') return;
        let obj;
        try { obj = JSON.parse(trimmed); } catch { return; }

        const sid = obj.conversation_id || obj.session_id || obj.step_update?.conversation_id || obj.result?.conversation_id;
        if (sid && typeof sid === 'string') detectedSessionId = sid;

        // Schema chính thức của agy --output-format stream-json: event = init | step_update | result
        if (obj.event === 'init' && obj.init?.model) {
          const s = 'Đã khởi tạo phiên Antigravity (' + obj.init.model + ')';
          steps.push(s);
          if (onStep) onStep(s);
        } else if (obj.event === 'step_update' && obj.step_update) {
          const su = obj.step_update;
          if (su.step_type === 'agent_response' && typeof su.text_delta === 'string' && su.text_delta.length) {
            const delta = maskSecrets(su.text_delta);
            streamedText += delta;
            if (onDelta) onDelta(delta, streamedText);
          } else if (su.step_type && su.step_type !== 'user_input' && su.step_type !== 'agent_response' && su.state === 'ACTIVE') {
            const s = 'Bước xử lý: ' + maskSecrets(String(su.tool_name || su.step_type)).slice(0, 100);
            steps.push(s);
            if (onStep) onStep(s);
          }
        } else if (obj.event === 'result' && obj.result) {
          const r = obj.result;
          if (typeof r.response === 'string' && r.response.trim()) {
            const cleaned = maskSecrets(r.response.trim());
            finalText = cleaned;
            if (!streamedText && onDelta) onDelta(cleaned, cleaned);
          }
          if (r.status && r.status !== 'SUCCESS') {
            errText = String(r.error || r.status);
          }
        } else if (obj.type === 'result' && typeof obj.result === 'string' && obj.result.trim()) {
          const cleaned = maskSecrets(obj.result.trim());
          finalText = cleaned;
          if (!streamedText && onDelta) onDelta(cleaned, cleaned);
        }
      };

      child.stdout.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          handleLine(line);
        }
      });

      child.stderr.on('data', (c) => {
        if (errText.length < 1000) errText += c.toString('utf8');
      });

      child.on('error', (err) => finish(false, err.message));
      child.on('close', (code) => {
        if (buf.trim()) handleLine(buf);
        finish(code === 0 || !!(finalText || streamedText) || runState.aborted);
      });
    });
  }

  _runClaude({ sessionId, cwd, prompt, mode, modelId, effort, cliSessionId, env, onStep, onDelta, attachedNames }) {
    const claudeBin = findOnPath(['claude']);
    if (!claudeBin) {
      return Promise.resolve({ ok: false, live: false, fallbackReason: 'claude-cli-missing', attachedNames });
    }

    return new Promise((resolve) => {
      const cliArgs = ['--output-format', 'stream-json', '--verbose'];
      const cleanModel = String(modelId || '').trim().replace(/-(?:low|medium|high|xhigh)$/i, '');
      if (/^claude-[a-z0-9._-]{3,48}$/i.test(cleanModel)) {
        cliArgs.push('--model', cleanModel);
      }
      if (mode === 'plan') cliArgs.push('--permission-mode', 'plan');
      else if (mode === 'auto') cliArgs.push('--permission-mode', 'acceptEdits');
      else cliArgs.push('--permission-mode', 'plan');
      if (cliSessionId && /^[0-9a-f-]{16,}$/i.test(cliSessionId)) {
        cliArgs.push('--resume', cliSessionId);
      }
      cliArgs.push('-p');

      const exe = process.platform === 'win32' ? 'cmd.exe' : 'claude';
      const spawnArgs = process.platform === 'win32'
        ? ['/d', '/s', '/c', 'claude', ...cliArgs]
        : cliArgs;

      if (onStep) onStep('Đang kết nối Claude Code CLI trực tiếp trên máy...');

      let child;
      try {
        child = cp.spawn(exe, spawnArgs, {
          cwd,
          env: env || { ...process.env },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (err) {
        return resolve({ ok: false, live: false, fallbackReason: err.message, attachedNames });
      }

      const runState = { child, timer: null, aborted: false };
      this.activeRuns.set(sessionId, runState);

      if (child.stdin) {
        child.stdin.on('error', () => {});
        child.stdin.end(prompt + '\n', 'utf8');
      }

      let buf = '';
      let finalText = '';
      let streamedText = '';
      let detectedSessionId = cliSessionId || null;
      const steps = [];
      let errText = '';
      let done = false;

      const finish = (ok, fallbackReason = null) => {
        if (done) return;
        done = true;
        clearTimeout(runState.timer);
        if (this.activeRuns.get(sessionId) === runState) this.activeRuns.delete(sessionId);
        const textOut = maskSecrets((finalText || streamedText || '').trim());
        resolve({
          ok: ok && (!!textOut || runState.aborted),
          live: true,
          text: textOut || (runState.aborted ? '(Đã dừng phản hồi theo yêu cầu của bạn.)' : ''),
          steps,
          cliSessionId: detectedSessionId,
          aborted: runState.aborted,
          fallbackReason: ok ? null : (fallbackReason || maskSecrets(errText).slice(0, 200)),
          attachedNames,
        });
      };

      runState.timer = setTimeout(() => {
        this.abort(sessionId);
        finish(false, 'Quá thời gian chờ phản hồi từ Claude CLI (180s).');
      }, STREAM_TIMEOUT_MS);

      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed[0] !== '{') return;
        let obj;
        try { obj = JSON.parse(trimmed); } catch { return; }

        if (obj.session_id && typeof obj.session_id === 'string') {
          detectedSessionId = obj.session_id;
        }
        if (obj.type === 'assistant' && obj.message && Array.isArray(obj.message.content)) {
          for (const block of obj.message.content) {
            if (!block) continue;
            if (block.type === 'tool_use' && block.name) {
              const s = 'Dùng công cụ: ' + block.name;
              steps.push(s);
              if (onStep) onStep(s);
            } else if (block.type === 'thinking' && block.thinking) {
              const s = 'Phân tích: ' + maskSecrets(String(block.thinking)).slice(0, 120);
              steps.push(s);
              if (onStep) onStep(s);
            } else if (block.type === 'text' && block.text) {
              const chunk = maskSecrets(String(block.text));
              if (chunk && chunk !== streamedText) {
                const delta = chunk.startsWith(streamedText) ? chunk.slice(streamedText.length) : chunk;
                streamedText = chunk;
                if (delta && onDelta) onDelta(delta, streamedText);
              }
            }
          }
        } else if (obj.type === 'result') {
          if (typeof obj.result === 'string' && obj.result.trim()) {
            const cleaned = maskSecrets(obj.result.trim());
            finalText = cleaned;
            if (cleaned !== streamedText && onDelta) {
              const delta = cleaned.startsWith(streamedText) ? cleaned.slice(streamedText.length) : '';
              if (delta) onDelta(delta, cleaned);
            }
          }
          if (obj.is_error && obj.result) {
            errText = String(obj.result);
          }
        }
      };

      child.stdout.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          handleLine(line);
        }
      });

      child.stderr.on('data', (c) => {
        if (errText.length < 1000) errText += c.toString('utf8');
      });

      child.on('error', (err) => finish(false, err.message));
      child.on('close', (code) => {
        if (buf.trim()) handleLine(buf);
        finish(code === 0 || !!(finalText || streamedText) || runState.aborted);
      });
    });
  }

  _runCodex({ sessionId, cwd, prompt, mode, modelId, effort, cliSessionId, env, onStep, onDelta, attachedNames }) {
    const bin = resolveCodexBinary();
    if (!bin) {
      return Promise.resolve({ ok: false, live: false, fallbackReason: 'codex-cli-missing', attachedNames });
    }

    return new Promise((resolve) => {
      const sandboxMode = mode === 'auto' ? 'workspace-write' : 'read-only';
      const rawModel = String(modelId || '').trim();
      const cleanModel = rawModel === 'gpt-6-1-sol' ? 'gpt-6.1-sol' : rawModel;
      const effRaw = String(effort || '').trim().toLowerCase();
      const effFlag = (effRaw === 'low' || effRaw === 'medium' || effRaw === 'high' || effRaw === 'xhigh')
        ? effRaw
        : (effRaw === 'max' ? 'xhigh' : null);
      let args;
      if (cliSessionId && /^[0-9a-f-]{16,}$/i.test(cliSessionId)) {
        args = ['exec', 'resume', cliSessionId, '--json', '--skip-git-repo-check', '-'];
      } else {
        args = ['exec', '--json', '--color', 'never', '--skip-git-repo-check', '--sandbox', sandboxMode, '-C', cwd];
        if (/^(?:gpt|o[134]|codex)[a-z0-9._-]{1,48}$/i.test(cleanModel)) {
          args.push('-m', cleanModel);
        }
        if (effFlag) {
          args.push('-c', 'model_reasoning_effort="' + effFlag + '"');
        }
        args.push('-');
      }

      if (onStep) onStep('Đang chạy OpenAI Codex CLI trực tiếp trên máy...');

      let child;
      try {
        const codexEnv = { ...(env || process.env) };
        if (!codexEnv.CODEX_HOME) codexEnv.CODEX_HOME = path.join(os.homedir(), '.codex');
        const isCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(bin);
        const exe = isCmd ? 'cmd.exe' : bin;
        const spawnArgs = isCmd ? ['/d', '/s', '/c', bin, ...args] : args;
        child = cp.spawn(exe, spawnArgs, {
          cwd,
          env: codexEnv,
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (err) {
        return resolve({ ok: false, live: false, fallbackReason: err.message, attachedNames });
      }

      const runState = { child, timer: null, aborted: false };
      this.activeRuns.set(sessionId, runState);

      if (child.stdin) {
        child.stdin.on('error', () => {});
        child.stdin.end(prompt + '\n', 'utf8');
      }

      let buf = '';
      let fullText = '';
      let detectedSessionId = cliSessionId || null;
      const steps = [];
      let errText = '';
      let done = false;

      const finish = (ok, fallbackReason = null) => {
        if (done) return;
        done = true;
        clearTimeout(runState.timer);
        if (this.activeRuns.get(sessionId) === runState) this.activeRuns.delete(sessionId);
        const textOut = maskSecrets(fullText.trim());
        resolve({
          ok: ok && (!!textOut || runState.aborted),
          live: true,
          text: textOut || (runState.aborted ? '(Đã dừng phản hồi theo yêu cầu của bạn.)' : ''),
          steps,
          cliSessionId: detectedSessionId,
          aborted: runState.aborted,
          fallbackReason: ok ? null : (fallbackReason || maskSecrets(errText).slice(0, 200)),
          attachedNames,
        });
      };

      runState.timer = setTimeout(() => {
        this.abort(sessionId);
        finish(false, 'Quá thời gian chờ phản hồi từ Codex CLI (180s).');
      }, STREAM_TIMEOUT_MS);

      const handleLine = (line) => {
        const trimmed = line.trim();
        if (!trimmed || trimmed[0] !== '{') return;
        let obj;
        try { obj = JSON.parse(trimmed); } catch { return; }

        if (obj.type === 'thread.started' && obj.thread_id) {
          detectedSessionId = obj.thread_id;
        } else if (obj.type === 'item.completed' && obj.item) {
          const it = obj.item;
          if (it.type === 'reasoning' && it.text) {
            const s = 'Suy luận: ' + maskSecrets(String(it.text)).slice(0, 120);
            steps.push(s);
            if (onStep) onStep(s);
          } else if (it.type === 'command_execution') {
            const s = 'Chạy lệnh: ' + maskSecrets(String(it.command || '')).slice(0, 100);
            steps.push(s);
            if (onStep) onStep(s);
          } else if (it.type === 'agent_message' && it.text) {
            const chunk = maskSecrets(String(it.text));
            fullText = fullText ? (fullText + '\n\n' + chunk) : chunk;
            if (onDelta) onDelta(chunk, fullText);
          }
        } else if (obj.type === 'error' && obj.message) {
          errText = String(obj.message);
        }
      };

      child.stdout.on('data', (chunk) => {
        buf += chunk.toString('utf8');
        let nl;
        while ((nl = buf.indexOf('\n')) >= 0) {
          const line = buf.slice(0, nl);
          buf = buf.slice(nl + 1);
          handleLine(line);
        }
      });

      child.stderr.on('data', (c) => {
        if (errText.length < 1000) errText += c.toString('utf8');
      });

      child.on('error', (err) => finish(false, err.message));
      child.on('close', (code) => {
        if (buf.trim()) handleLine(buf);
        finish(code === 0 || !!fullText || runState.aborted);
      });
    });
  }

  _runGemini({ sessionId, cwd, prompt, env, onStep, onDelta, attachedNames }) {
    return new Promise((resolve) => {
      const exe = process.platform === 'win32' ? 'cmd.exe' : 'gemini';
      const args = process.platform === 'win32'
        ? ['/d', '/s', '/c', 'gemini', '-p', prompt]
        : ['-p', prompt];

      if (onStep) onStep('Đang kết nối Gemini / Antigravity CLI cục bộ...');

      let child;
      try {
        child = cp.spawn(exe, args, {
          cwd,
          env: env || { ...process.env },
          stdio: ['pipe', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (err) {
        return resolve({ ok: false, live: false, fallbackReason: err.message, attachedNames });
      }

      const runState = { child, timer: null, aborted: false };
      this.activeRuns.set(sessionId, runState);

      if (child.stdin) {
        child.stdin.on('error', () => {});
        child.stdin.end();
      }

      let fullText = '';
      let errText = '';
      let done = false;

      const finish = (ok, fallbackReason = null) => {
        if (done) return;
        done = true;
        clearTimeout(runState.timer);
        if (this.activeRuns.get(sessionId) === runState) this.activeRuns.delete(sessionId);
        const textOut = maskSecrets(fullText.trim());
        resolve({
          ok: ok && (!!textOut || runState.aborted),
          live: true,
          text: textOut || (runState.aborted ? '(Đã dừng phản hồi theo yêu cầu của bạn.)' : ''),
          steps: [],
          cliSessionId: null,
          aborted: runState.aborted,
          fallbackReason: ok ? null : (fallbackReason || maskSecrets(errText).slice(0, 200)),
          attachedNames,
        });
      };

      runState.timer = setTimeout(() => {
        this.abort(sessionId);
        finish(false, 'Quá thời gian chờ phản hồi từ Gemini CLI (180s).');
      }, STREAM_TIMEOUT_MS);

      child.stdout.on('data', (c) => {
        const delta = maskSecrets(c.toString('utf8'));
        fullText += delta;
        if (onDelta) onDelta(delta, fullText);
      });
      child.stderr.on('data', (c) => {
        if (errText.length < 1000) errText += c.toString('utf8');
      });
      child.on('error', (err) => finish(false, err.message));
      child.on('close', (code) => finish(code === 0 || !!fullText || runState.aborted));
    });
  }
}

module.exports = {
  LiveChatEngine,
  buildAugmentedPrompt,
};
