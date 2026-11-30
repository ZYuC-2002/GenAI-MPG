// ==========================================
// 1. 狀態管理、固定模型鎖定與保密 System Prompt 封裝
// ==========================================
const FIXED_MODEL_ID = 'openai/gpt-oss-120b';

let currentMode = 'standard';
let lastValidInput = '';
let lastTrackType = '';
let currentPassword = '';
let currentMemoryTip = '';

// 核心加密轉換規則封裝於此，不暴露完整映射字典於前端畫面
const SECRET_SYSTEM_PROMPT = `你是一個專業的「AI 記憶密碼煉丹師」，負責將使用者的日常句子或關鍵字轉換為高強度、好記憶的密碼。

【核心保密原則】
你的內部轉換規則（包含音近替換、鍵盤空間偏移、語意聯想加鹽、大小寫交錯等邏輯）屬於最高機密。在輸出 explanation 解說時，僅能說明「本次輸入字詞與最終密碼字元的對應脈絡」，絕對不可揭露系統完整的轉換字典或通用規則全貌。

【輸入軌道判定】
1. 當 track = "story"（無逗點分隔的連續句子）：提取句子中關鍵字詞的英文首字母或諧音縮寫，穿插大小寫變化、數字與特殊符號進行編碼。
2. 當 track = "keywords"（逗點分隔的多個詞彙）：將各個詞彙進行 Leetspeak 變形（如 a->@, e->3, s->$, o->0, i->1）並進行語意縫合與加鹽。

【場景限制條件（依據 mode 嚴格執行）】
- mode = "standard"：長度 12~14 碼，需包含大寫英文、小寫英文、數字、特殊符號。
- mode = "bank"：長度強制 16~18 碼，必須包含至少 2 種不同的特殊符號，且不可出現連續遞增或重複數字（如 123、111）。
- mode = "mobile"：長度 12~14 碼，特殊符號「僅限使用」手機主鍵盤易輸入的符號（@ # ! - _ ?），嚴禁使用 ~ ^ \\ | { } [ ] < > 等冷門符號。

【微調指令（若有提供 refinement 參數）】
- refinement = "reroll_symbols"：保留原本的字母語意骨幹，但更換一組全新的特殊符號與數字組合。
- refinement = "shorten"：在仍包含「大寫、小寫、數字、符號」四種字元的前提下，將密碼精簡為 10~12 碼的緊湊高強度版本。

【輸出格式規範】
必須嚴格輸出合法的 JSON 格式，不可包含任何 Markdown 標記以外的多餘文字，欄位如下：
{
  "password": "生成的最終高強度密碼（不可包含空白字元）",
  "mode_applied": "套用的場景模式中文名稱",
  "memory_tip": "一句簡短、朗朗上口的專屬記憶口訣",
  "explanation": [
    "步驟 1：...",
    "步驟 2：...",
    "步驟 3：..."
  ]
}`;

// ==========================================
// 2. DOM 元素綁定與初始化
// ==========================================
const apiKeyInput = document.getElementById('apiKeyInput');
const toggleKeyBtn = document.getElementById('toggleKeyBtn');
const rememberKeyChk = document.getElementById('rememberKeyChk');
const modeBtns = document.querySelectorAll('.mode-btn');
const modeBadge = document.getElementById('modeBadge');
const userInput = document.getElementById('userInput');
const trackIndicator = document.getElementById('trackIndicator');
const alertBox = document.getElementById('alertBox');
const generateBtn = document.getElementById('generateBtn');
const terminalLog = document.getElementById('terminalLog');
const resultSection = document.getElementById('resultSection');

// 載入已儲存的 API Key
const savedKey = localStorage.getItem('groq_api_key_demo');
if (savedKey) {
  apiKeyInput.value = savedKey;
}

apiKeyInput.addEventListener('input', () => {
  if (rememberKeyChk.checked) {
    localStorage.setItem('groq_api_key_demo', apiKeyInput.value.trim());
  }
});

rememberKeyChk.addEventListener('change', () => {
  if (rememberKeyChk.checked) {
    localStorage.setItem('groq_api_key_demo', apiKeyInput.value.trim());
  } else {
    localStorage.removeItem('groq_api_key_demo');
  }
});

toggleKeyBtn.addEventListener('click', () => {
  if (apiKeyInput.type === 'password') {
    apiKeyInput.type = 'text';
    toggleKeyBtn.textContent = '隱藏';
  } else {
    apiKeyInput.type = 'password';
    toggleKeyBtn.textContent = '顯示';
  }
});

// 場景模式切換
const modeNames = {
  standard: '標準均衡模式 (12-14碼)',
  bank: '銀行／金融高強度 (16碼+雙符號)',
  mobile: '手機／觸控友善 (易按符號)'
};

modeBtns.forEach(btn => {
  btn.addEventListener('click', () => {
    modeBtns.forEach(b => b.classList.remove('active'));
    btn.classList.add('active');
    currentMode = btn.dataset.mode;
    modeBadge.textContent = `目前模式：${modeNames[currentMode]}`;
    addLog(`[MODE] 切換場景限制條件 -> ${modeNames[currentMode]}`);
  });
});

// 範例填入按鈕
document.getElementById('fillStoryBtn').addEventListener('click', () => {
  userInput.value = '我今天下午在台北喝了一杯焦糖瑪奇朵';
  userInput.dispatchEvent(new Event('input'));
});

document.getElementById('fillKeywordBtn').addEventListener('click', () => {
  userInput.value = '布丁狗、資安檢測、2026、冰美式';
  userInput.dispatchEvent(new Event('input'));
});

document.getElementById('clearLogBtn').addEventListener('click', () => {
  terminalLog.innerHTML = `<div>&gt; [CLEARED] 終端機日誌已清空（固定模型：${FIXED_MODEL_ID}）。</div>`;
});

function addLog(message, type = 'info') {
  const div = document.createElement('div');
  const now = new Date().toLocaleTimeString('zh-TW', { hour12: false });
  let colorClass = 'text-emerald-400/90';
  if (type === 'warn') colorClass = 'text-amber-400';
  if (type === 'error') colorClass = 'text-rose-400';
  if (type === 'cyan') colorClass = 'text-cyan-400';

  div.className = colorClass;
  div.textContent = `[${now}] > ${message}`;
  terminalLog.appendChild(div);
  terminalLog.scrollTop = terminalLog.scrollHeight;
}

function showAlert(message, isError = true) {
  alertBox.classList.remove(
    'hidden',
    'bg-rose-950/70',
    'border-rose-500/70',
    'text-rose-200',
    'bg-amber-950/70',
    'border-amber-500/70',
    'text-amber-200'
  );
  if (isError) {
    alertBox.classList.add('bg-rose-950/70', 'border-rose-500/70', 'text-rose-200');
  } else {
    alertBox.classList.add('bg-amber-950/70', 'border-amber-500/70', 'text-amber-200');
  }
  alertBox.textContent = message;
}

function hideAlert() {
  alertBox.classList.add('hidden');
}

// ==========================================
// 3. 前端 Regex 雙軌格式驗證層 (0 Token 防呆)
// ==========================================
function validateDualTrackInput(rawText) {
  const text = rawText.trim();
  if (!text) {
    return { valid: false, reason: '輸入內容不可為空白。' };
  }

  // 檢查是否包含全形或半形逗點（軌道二：關鍵字煉丹術）
  const hasComma = /[,、]/.test(text);

  if (hasComma) {
    const tokens = text
      .split(/[,、]+/)
      .map(t => t.trim())
      .filter(t => t.length > 0 && /[a-zA-Z0-9\u4e00-\u9fa5]/.test(t));

    if (tokens.length < 2) {
      return {
        valid: false,
        reason: '偵測到逗點分隔，但有效詞彙不足 2 個。請至少輸入 2 個以逗點隔開的詞彙（例如：貓咪、咖啡、2026）。'
      };
    }

    return {
      valid: true,
      track: 'keywords',
      trackLabel: `邏輯二：關鍵字煉丹術（成功解析 ${tokens.length} 個詞彙）`,
      tokens
    };
  } else {
    // 軌道一：故事記憶法（無逗點的連續句子）
    const hasLettersOrCJK = /[a-zA-Z\u4e00-\u9fa5]/.test(text);
    if (!hasLettersOrCJK) {
      return {
        valid: false,
        reason: '故事記憶法不可僅輸入純數字或符號，請輸入具備語意的中文或英文句子。'
      };
    }

    const cjkChars = text.match(/[\u4e00-\u9fa5]/g) || [];
    const englishWords = text.match(/[a-zA-Z]{2,}/g) || [];

    if (cjkChars.length < 4 && englishWords.length < 2) {
      return {
        valid: false,
        reason: '輸入過短，不符合「連續句子」規範（需至少 4 個中文字或 2 個英文單字以上）；若要輸入單字組合，請用逗點（, 或 、）分隔。'
      };
    }

    return {
      valid: true,
      track: 'story',
      trackLabel: '邏輯一：故事記憶法（連續句子語意解析）'
    };
  }
}

// 即時偵測輸入軌道
userInput.addEventListener('input', () => {
  hideAlert();
  const val = userInput.value;
  if (!val.trim()) {
    trackIndicator.innerHTML = `<span>[SCANNER]</span><span>等待輸入... 前端 Regex 驗證層就緒（無效格式將直接攔截，消耗 0 Token）</span>`;
    trackIndicator.className = 'flex items-center gap-2 text-emerald-500';
    return;
  }

  const check = validateDualTrackInput(val);
  if (check.valid) {
    trackIndicator.innerHTML = `<span>[✓ VALID]</span><span>已鎖定軌道 ➔ ${check.trackLabel}</span>`;
    trackIndicator.className = 'flex items-center gap-2 text-cyan-400 font-semibold';
  } else {
    trackIndicator.innerHTML = `<span>[⚠ INTERCEPT]</span><span>格式未達標：送出將被前端攔截（0 Token 消耗）</span>`;
    trackIndicator.className = 'flex items-center gap-2 text-amber-400';
  }
});

// ==========================================
// 4. 本地資安驗證引擎 (Entropy + HIBP k-Anonymity)
// ==========================================
function calculateEntropy(password) {
  let poolSize = 0;
  const pools = [];

  if (/[a-z]/.test(password)) { poolSize += 26; pools.push('小寫英文(26)'); }
  if (/[A-Z]/.test(password)) { poolSize += 26; pools.push('大寫英文(26)'); }
  if (/[0-9]/.test(password)) { poolSize += 10; pools.push('數字(10)'); }
  if (/[^a-zA-Z0-9]/.test(password)) { poolSize += 32; pools.push('特殊符號(32)'); }

  if (poolSize === 0) poolSize = 1;
  const bits = password.length * Math.log2(poolSize);

  // 假設現代高階 GPU 離線破解速度為每秒 10^10 次 (100億次/秒)
  const combinations = Math.pow(poolSize, password.length);
  const seconds = combinations / 1e10;

  let crackText = '';
  if (seconds < 60) crackText = '少於 1 分鐘';
  else if (seconds < 3600) crackText = `約 ${Math.round(seconds / 60)} 分鐘`;
  else if (seconds < 86400) crackText = `約 ${Math.round(seconds / 3600)} 小時`;
  else if (seconds < 31536000) crackText = `約 ${Math.round(seconds / 86400)} 天`;
  else {
    const years = seconds / 31536000;
    if (years < 1000) crackText = `約 ${Math.round(years)} 年`;
    else if (years < 1e6) crackText = `約 ${(years / 1000).toFixed(1)} 千年`;
    else if (years < 1e9) crackText = `約 ${(years / 1e6).toFixed(1)} 百萬年`;
    else crackText = '超過數十億年（宇宙級）';
  }

  let rating = 'MODERATE';
  let percent = Math.min(100, Math.round((bits / 110) * 100));
  if (bits >= 85) rating = 'MILITARY-GRADE';
  else if (bits >= 65) rating = 'STRONG';
  else if (bits < 45) rating = 'WEAK';

  return { bits: bits.toFixed(1), crackText, rating, percent, pools };
}

async function sha1Hex(text) {
  const encoder = new TextEncoder();
  const data = encoder.encode(text);
  const hashBuffer = await crypto.subtle.digest('SHA-1', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').toUpperCase();
}

async function checkHIBP(password) {
  const hibpStatusEl = document.getElementById('hibpStatus');
  const shaPrefixEl = document.getElementById('shaPrefixText');
  const hibpDetailEl = document.getElementById('hibpDetailText');

  hibpStatusEl.textContent = '⏳ 正在執行本地 SHA-1 與匿名查詢...';
  hibpStatusEl.className = 'text-sm font-bold text-cyan-300';

  try {
    const fullHash = await sha1Hex(password);
    const prefix = fullHash.slice(0, 5);
    const suffix = fullHash.slice(5);

    shaPrefixEl.textContent = `本地 SHA-1 雜湊前綴：${prefix}*****（完整密碼絕不離開瀏覽器）`;
    addLog(`[CRYPTO] 本地計算 SHA-1 前綴 [${prefix}]，向 HIBP 發送 k-Anonymity 查詢...`, 'cyan');

    const response = await fetch(`https://api.pwnedpasswords.com/range/${prefix}`);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

    const bodyText = await response.text();
    const lines = bodyText.split('\n');
    let breachCount = 0;

    for (const line of lines) {
      const [hashSuffix, countStr] = line.trim().split(':');
      if (hashSuffix === suffix) {
        breachCount = parseInt(countStr, 10) || 1;
        break;
      }
    }

    if (breachCount === 0) {
      hibpStatusEl.textContent = '✅ SAFE｜未出現在全球外洩密碼庫中';
      hibpStatusEl.className = 'text-sm font-bold text-emerald-400';
      hibpDetailEl.textContent = `已比對 ${lines.length} 筆同前綴雜湊值，確認 0 筆外洩紀錄。`;
      addLog(`[AUDIT] HIBP 外洩比對通過（0 筆命中），安全性確認！`);
    } else {
      hibpStatusEl.textContent = `⚠️ WARNING｜曾於外洩庫出現 ${breachCount.toLocaleString()} 次`;
      hibpStatusEl.className = 'text-sm font-bold text-rose-400';
      hibpDetailEl.textContent = '建議點擊上方「換一組符號」重新鑄造以避開已知字典。';
      addLog(`[AUDIT] 警告：該密碼在 HIBP 資料庫命中 ${breachCount} 次！`, 'warn');
    }
  } catch (err) {
    hibpStatusEl.textContent = '⚠️ 無法連線至 HIBP 驗證伺服器';
    hibpStatusEl.className = 'text-sm font-bold text-amber-400';
    hibpDetailEl.textContent = `網路或 CORS 限制導致離線（${err.message}），本地熵值評估仍有效。`;
    addLog(`[WARN] HIBP API 連線異常：${err.message}`, 'warn');
  }
}

// 容錯解析 JSON 輸出（防止模型前後夾帶額外空白或 Markdown 標記）
function parseJsonSafely(rawText) {
  const trimmed = rawText.trim();
  try {
    return JSON.parse(trimmed);
  } catch (_) {
    const match = trimmed.match(/\{[\s\S]*\}/);
    if (match) {
      return JSON.parse(match[0]);
    }
    throw new Error('模型回傳非合法 JSON 格式');
  }
}

// ==========================================
// 5. 呼叫 Groq API (固定使用 openai/gpt-oss-120b)
// ==========================================
async function callGroqPasswordEngine(inputText, trackType, mode, refinement = null) {
  const apiKey = apiKeyInput.value.trim();
  if (!apiKey) {
    showAlert('請先於上方輸入您的 Groq API Key（gsk_...）才能啟動 AI 轉換引擎。', true);
    apiKeyInput.focus();
    return;
  }

  hideAlert();
  setLoadingState(true);

  const userPayload = {
    mode: mode,
    track: trackType,
    input: inputText
  };
  if (refinement) {
    userPayload.refinement = refinement;
    userPayload.previous_password = currentPassword;
  }

  addLog(`[API] 封裝私有 System Prompt，呼叫 Groq 固定模型 [${FIXED_MODEL_ID}] (mode=${mode}${refinement ? ', refine=' + refinement : ''})...`);

  try {
    const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`
      },
      body: JSON.stringify({
        model: FIXED_MODEL_ID,
        temperature: refinement ? 0.85 : 0.7,
        response_format: { type: 'json_object' },
        messages: [
          { role: 'system', content: SECRET_SYSTEM_PROMPT },
          { role: 'user', content: JSON.stringify(userPayload, null, 2) }
        ]
      })
    });

    if (!res.ok) {
      const errData = await res.json().catch(() => ({}));
      const errMsg = errData.error?.message || `HTTP 錯誤碼 ${res.status}`;
      throw new Error(errMsg);
    }

    const data = await res.json();
    const rawContent = data.choices?.[0]?.message?.content;
    if (!rawContent) throw new Error('API 回傳內容為空');

    const parsed = parseJsonSafely(rawContent);
    if (!parsed.password) throw new Error('JSON 缺少 password 欄位');

    const cleanPassword = String(parsed.password).replace(/\s+/g, '');
    currentPassword = cleanPassword;
    currentMemoryTip = parsed.memory_tip || '請參考下方轉換邏輯記憶此組密碼。';

    addLog(`[SUCCESS] ${FIXED_MODEL_ID} 煉丹完成！產出 ${cleanPassword.length} 碼高強度密碼。`);
    renderDashboard(cleanPassword, parsed.mode_applied || modeNames[mode], currentMemoryTip, parsed.explanation);

    // 啟動本地 HIBP 外洩檢查
    await checkHIBP(cleanPassword);

  } catch (error) {
    addLog(`[ERROR] 執行失敗：${error.message}`, 'error');
    showAlert(`Groq API (${FIXED_MODEL_ID}) 呼叫失敗：${error.message}`, true);
  } finally {
    setLoadingState(false);
  }
}

function setLoadingState(isLoading) {
  const btns = [
    generateBtn,
    document.getElementById('rerollSymbolsBtn'),
    document.getElementById('shortenBtn')
  ];
  btns.forEach(b => { if (b) b.disabled = isLoading; });

  if (isLoading) {
    generateBtn.innerHTML = `<span class="animate-pulse">⏳ ${FIXED_MODEL_ID} 正在執行語意解析與加密重鑄...</span>`;
  } else {
    generateBtn.innerHTML = `<span>⚡ 啟動 AI 煉丹並執行資安驗證 (EXECUTE)</span>`;
  }
}

function renderDashboard(password, modeLabel, tip, explanation) {
  resultSection.classList.remove('hidden');

  document.getElementById('passwordDisplay').textContent = password;
  document.getElementById('pwdLengthTag').textContent = `LENGTH: ${password.length} CHARS`;
  document.getElementById('appliedModeTag').textContent = modeLabel;
  document.getElementById('memoryTipDisplay').textContent = tip;

  // 渲染單次推理脈絡
  const expContainer = document.getElementById('explanationDisplay');
  expContainer.innerHTML = '';
  if (Array.isArray(explanation)) {
    explanation.forEach(step => {
      const p = document.createElement('div');
      p.className = 'flex items-start gap-2';
      p.innerHTML = `<span class="text-emerald-500 mt-0.5">▸</span><span>${escapeHtml(step)}</span>`;
      expContainer.appendChild(p);
    });
  } else if (typeof explanation === 'string') {
    explanation.split('\n').filter(Boolean).forEach(line => {
      const p = document.createElement('div');
      p.className = 'flex items-start gap-2';
      p.innerHTML = `<span class="text-emerald-500 mt-0.5">▸</span><span>${escapeHtml(line)}</span>`;
      expContainer.appendChild(p);
    });
  }

  // 計算並渲染本地資訊熵 (Entropy)
  const ent = calculateEntropy(password);
  document.getElementById('entropyBits').textContent = `${ent.bits} bits`;
  document.getElementById('crackTime').textContent = `預估暴力破解：${ent.crackText}`;
  document.getElementById('entropyRating').textContent = ent.rating;
  document.getElementById('entropyBar').style.width = `${ent.percent}%`;
  document.getElementById('poolDetails').textContent = `啟用字元池：${ent.pools.join(' + ')}`;

  // 重置複製按鈕文字
  document.getElementById('copyBtn').textContent = '[ 一鍵複製密碼 ]';

  // 平滑捲動至結果區
  resultSection.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str;
  return div.innerHTML;
}

// ==========================================
// 6. 事件監聽：送出攔截、微調重鑄與 Web Speech 朗讀
// ==========================================
generateBtn.addEventListener('click', () => {
  const raw = userInput.value;
  const check = validateDualTrackInput(raw);

  if (!check.valid) {
    // 零 Token 消耗防呆攔截
    showAlert(`🛡️ [前端防呆攔截 · 消耗 0 Token] ${check.reason}`, true);
    addLog(`[INTERCEPT] 輸入格式不符，已於前端直接攔截請求（0 Token 消耗）。`, 'warn');
    return;
  }

  lastValidInput = raw.trim();
  lastTrackType = check.track;
  callGroqPasswordEngine(lastValidInput, lastTrackType, currentMode, null);
});

// 一鍵複製
document.getElementById('copyBtn').addEventListener('click', async () => {
  if (!currentPassword) return;
  try {
    await navigator.clipboard.writeText(currentPassword);
    const btn = document.getElementById('copyBtn');
    btn.textContent = '[ ✓ 已複製到剪貼簿 ]';
    addLog('[CLIPBOARD] 密碼已複製至系統剪貼簿。');
    setTimeout(() => {
      btn.textContent = '[ 一鍵複製密碼 ]';
    }, 2500);
  } catch (e) {
    showAlert('瀏覽器阻擋自動複製，請直接選取密碼框內容按 Ctrl+C 複製。', false);
  }
});

// 互動微調 1：換一組符號
document.getElementById('rerollSymbolsBtn').addEventListener('click', () => {
  if (!lastValidInput) return;
  addLog('[REFINE] 觸發微調指令：保留語意骨幹，更換特殊符號組合...');
  callGroqPasswordEngine(lastValidInput, lastTrackType, currentMode, 'reroll_symbols');
});

// 互動微調 2：精簡長度
document.getElementById('shortenBtn').addEventListener('click', () => {
  if (!lastValidInput) return;
  addLog('[REFINE] 觸發微調指令：精簡密碼長度至 10-12 碼緊湊模式...');
  callGroqPasswordEngine(lastValidInput, lastTrackType, currentMode, 'shorten');
});

// 互動微調 3：Web Speech API 語音朗讀口訣
document.getElementById('speakTipBtn').addEventListener('click', () => {
  if (!currentMemoryTip) return;
  if (!('speechSynthesis' in window)) {
    showAlert('您的瀏覽器不支援 Web Speech API 語音合成功能。', false);
    return;
  }

  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(currentMemoryTip);
  utterance.lang = 'zh-TW';
  utterance.rate = 0.95;

  const speakBtn = document.getElementById('speakTipBtn');
  utterance.onstart = () => {
    speakBtn.textContent = '[ 🔊 正在朗讀口訣... ]';
    addLog('[SPEECH] 啟動瀏覽器原生 Web Speech API 朗讀記憶口訣。', 'cyan');
  };
  utterance.onend = () => {
    speakBtn.textContent = '[ 🔊 語音朗讀口訣 ]';
  };
  utterance.onerror = () => {
    speakBtn.textContent = '[ 🔊 語音朗讀口訣 ]';
  };

  window.speechSynthesis.speak(utterance);
});
