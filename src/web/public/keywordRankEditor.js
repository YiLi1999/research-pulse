import { apiFetch, usesBrowserRuntime } from './apiClient.js';
import { MAX_RULE_LENGTH, normalizeRule } from './keywordLogic.js';

const example = 'machine learning OR neural network';
const translations = {
  zh: {
    title: "关键词 Rank 设置",
    rules: "组合写法与评分规则",
    formula: "总分 = Σ 规则权重 ×（标题命中 × 2 + 摘要命中 × 1）",
    help: '每行是一条规则，可写单个词、短语或组合条件。点击输入框，再用下方按钮插入运算符。\n' +
      'OR（或）满足任一项即可。AND（与）要求全部出现，允许分布在标题和摘要中。NOT（非）排除标题或摘要中出现指定词的情况，仅影响该规则。\n' +
      '例如 (machine learning OR neural network) AND quantum NOT survey。优先级从高到低为 NOT、AND、OR，用括号可改变顺序。英文运算符请大写，中文“与 或 非”两侧留空格。\n' +
      '按完整词或短语匹配，忽略大小写和连字符变体。每条规则最多得 3 倍权重，不同规则独立累加。权重为 0 时暂停计分。同分时新论文优先，筛选不改变全局排名。',
    persistence: "自动保存到当前访客空间。清除站点 Cookie 后会成为新访客。",
    empty: "尚未设置规则。所有论文得分为 0，按时间排序。",
    keyword: "关键词或组合规则", weight: "权重", addLabel: "新增规则", add: "＋ 添加", remove: "删除", retry: "重试",
    tools: "插入逻辑", OR: "或 OR", AND: "与 AND", NOT: "非 NOT", "()": "( ) 分组", example: "填入示例",
    hint: "同一规则命中多个词，标题和摘要各自最多计一次。",
    loading: "正在加载已保存设置…", saved: "已保存 · 排名已更新", pending: "等待自动保存…",
    saving: "正在保存并重新排名…", error: "保存失败，修改尚未确认。请重试。",
    loadError: "读取设置失败。请重试，不会恢复默认值。",
    invalid: "请填写有效的关键词或组合规则。", invalidWeight: "权重应为 0 到 100000 之间的数字。",
    syntax: "请补全运算符前后的关键词，并检查括号和引号是否成对。",
    negative: "请在排除条件前加入要查找的词，例如 quantum NOT survey。",
    limit: "请精简组合条件，每条规则最多 " + MAX_RULE_LENGTH + " 个字符。",
    duplicate: "这条规则已经存在，请直接修改原规则的权重。", full: "最多设置 200 条规则。",
    unsaved: "规则有误，尚未保存"
  },
  en: {
    title: "Keyword Rank settings",
    rules: "Combining terms and scoring",
    formula: "Score = Σ rule weight × (title match × 2 + abstract match × 1)",
    help: 'Each row accepts a word, a phrase or a combination of terms. Focus a rule and use the buttons below to insert operators.\n' +
      'OR matches any term. AND requires all terms, even across title and abstract. NOT excludes a term from either field for this rule only.\n' +
      'Try (machine learning OR neural network) AND quantum NOT survey. Use uppercase operators. NOT takes priority over AND, then OR. Parentheses change this order.\n' +
      'Whole words and phrases match regardless of case or hyphen variant. Each rule contributes up to three times its weight. Separate rules add up. Set a weight to 0 to pause a rule. Newer papers break ties. Filters preserve global ranks.',
    persistence: "Saved for this visitor. Clearing cookies starts a new visitor space.",
    empty: "No rules. All scores are 0 and papers sort by date.",
    keyword: "Keyword or rule", weight: "Weight", addLabel: "New rule", add: "＋ Add", remove: "Delete", retry: "Retry",
    tools: "Insert", OR: "OR", AND: "AND", NOT: "NOT", "()": "( ) Group", example: "Use example",
    hint: "Each rule counts at most once per field, even if several terms match.",
    loading: "Loading saved settings…", saved: "Saved · ranking updated", pending: "Waiting to save…",
    saving: "Saving and reranking…", error: "Save failed. Changes are not confirmed; please retry.",
    loadError: "Could not load settings. Retry; defaults will not be restored.",
    invalid: "Enter a valid keyword or rule.", invalidWeight: "Enter a weight from 0 to 100000.",
    syntax: "Check for missing terms and unmatched parentheses or quotes.",
    negative: "Include a positive term, for example quantum NOT survey.",
    limit: "Simplify this rule and keep it within " + MAX_RULE_LENGTH + " characters.",
    duplicate: "This rule already exists. Edit its weight instead.", full: "You can set up to 200 rules.",
    unsaved: "Invalid rule · changes not saved"
  }
};

if (usesBrowserRuntime()) {
  translations.zh.persistence = '自动保存在当前浏览器。清除站点数据会删除设置。';
  translations.en.persistence = 'Saved in this browser without affecting others. Clearing site data removes your settings.';
}

async function requestSettings(method = "GET", keywordWeights) {
  const body = method === "PUT" ? JSON.stringify({ keywordWeights }) : null;
  const response = await apiFetch("/api/scoring", {
    method, cache: "no-store",
    ...(method === "PUT" ? {
      headers: { "Content-Type": "application/json" },
      body,
      keepalive: new TextEncoder().encode(body).byteLength < 65536
    } : {})
  });
  if (!response.ok) throw new Error("HTTP " + response.status);
  return response.json();
}

export function mountKeywordRankEditor({ lang = "zh", onSaved }) {
  const $ = selector => document.querySelector(selector);
  const rows = $("#keywordRows");
  const draft = $("#keywordInput"), draftWeight = $("#keywordWeight"), feedback = $("#keywordFeedback");
  const operators = [...$("#keywordLogicTools").querySelectorAll("[data-operator]")];
  let active = draft;
  draft.maxLength = MAX_RULE_LENGTH;
  let language = lang, status = "loading", loaded = false, version = 0, savedVersion = 0;
  let timer, saving = false, nextId = 0;
  const t = key => translations[language][key];
  const controls = () => [...rows.querySelectorAll(".keyword-row")];

  function showStatus(next) {
    status = next;
    $("#rankSaveStatus").textContent = t(next === "invalid" ? "unsaved" : next);
    $("#rankSaveStatus").dataset.state = next;
    $("#rankRetry").hidden = next !== "error" && next !== "loadError";
  }

  function setLanguage(next) {
    language = next;
    const texts = {
      rankSettingsTitle: "title", rankFormula: "formula", rankHelp: "help", rankPersistence: "persistence",
      rankEmpty: "empty", newKeywordLabel: "addLabel", keywordAdd: "add", rankRetry: "retry", rankRulesLabel: "rules",
      newWeightLabel: "weight", logicLabel: "tools", keywordExample: "example", logicHint: "hint"
    };
    for (const [id, key] of Object.entries(texts)) $("#" + id).textContent = t(key);
    for (const button of operators) button.textContent = t(button.dataset.operator);
    draft.placeholder = example;
    rows.setAttribute("aria-label", t("title"));
    for (const row of controls()) {
      row.querySelector(".keyword-label").textContent = t("keyword");
      row.querySelector(".weight-label span").textContent = t("weight");
      row.querySelector("button").textContent = "×";
      row.querySelector("button").title = t("remove");
      row.querySelector("button").setAttribute("aria-label", t("remove") + " " + row.querySelector(".keyword-name").value);
    }
    if (loaded) readWeights();
    showStatus(status);
  }

  function markError(input, code) {
    input.setCustomValidity(code ? t(code) : "");
    if (code) {
      input.setAttribute("aria-invalid", "true");
      input.setAttribute("aria-errormessage", "keywordFeedback");
    } else {
      input.removeAttribute("aria-invalid");
      input.removeAttribute("aria-errormessage");
    }
  }

  function validate(input, weight, used) {
    let key, code;
    try {
      key = normalizeRule(input.value);
      if (used.has(key)) code = "duplicate";
    } catch (error) {
      code = t(error.code) ? error.code : "invalid";
    }
    markError(input, code);
    markError(weight, !weight.value.trim() || weight.validity.rangeOverflow || weight.validity.rangeUnderflow
      || !Number.isFinite(weight.valueAsNumber) ? "invalidWeight" : "");
    return key;
  }

  function readWeights(submit = false) {
    const result = new Map();
    for (const row of controls()) {
      const input = row.querySelector(".keyword-name"), weightInput = row.querySelector(".keyword-weight");
      const key = validate(input, weightInput, result);
      if (key) result.set(key, weightInput.valueAsNumber);
    }
    // An unfinished new rule must not block saving edits to existing rules.
    if (draft.value || submit) {
      validate(draft, draftWeight, result);
      if (result.size >= 200) markError(draft, "full");
    } else {
      markError(draft, "");
      markError(draftWeight, "");
    }
    const invalidRow = rows.querySelector('[aria-invalid="true"]');
    const invalid = invalidRow || $("#keywordForm [aria-invalid=true]");
    feedback.textContent = invalid?.validationMessage || "";
    feedback.hidden = !invalid;
    if (submit && invalid) invalid.focus();
    return invalidRow || (submit && invalid) ? null : Object.fromEntries(result);
  }

  async function flush() {
    clearTimeout(timer);
    if (!loaded || saving || version === savedVersion) return;
    const weights = readWeights();
    if (!weights) { showStatus("invalid"); return; }
    const sentVersion = version;
    saving = true;
    showStatus("saving");
    try {
      const response = await requestSettings("PUT", weights);
      savedVersion = sentVersion;
      // A slower response must never replace newer edits or their paper ranking.
      if (version === sentVersion) {
        onSaved(response);
        showStatus("saved");
      }
    } catch {
      if (version === sentVersion) showStatus("error");
    } finally {
      saving = false;
      if (version !== sentVersion) void flush();
    }
  }

  function changed(immediate = false) {
    version++;
    clearTimeout(timer);
    $("#rankEmpty").hidden = controls().length !== 0;
    if (!readWeights()) { showStatus("invalid"); return; }
    showStatus("pending");
    timer = setTimeout(flush, immediate ? 0 : 450);
  }

  function appendRow(keyword, weight) {
    const id = ++nextId;
    const row = document.createElement("div");
    row.className = "keyword-row";
    // Only static markup goes into innerHTML. User keywords are assigned as values.
    row.innerHTML = '<label><span class="keyword-label"></span><textarea class="keyword-name" rows="1" autocomplete="off" spellcheck="false" required></textarea></label><label class="weight-label"><span></span><input class="keyword-weight" type="number" min="0" max="100000" step="any" required></label><button type="button" class="keyword-delete">×</button>';
    const nameInput = row.querySelector(".keyword-name");
    nameInput.value = keyword;
    nameInput.maxLength = MAX_RULE_LENGTH;
    nameInput.id = "rank-keyword-" + id;
    row.querySelector(".keyword-label").textContent = t("keyword");
    row.querySelector(".weight-label span").textContent = t("weight");
    const weightInput = row.querySelector(".keyword-weight");
    weightInput.value = weight;
    weightInput.id = "rank-weight-" + id;
    const remove = row.querySelector("button");
    remove.title = t("remove");
    function updateRow() {
      row.classList.toggle("wide-rule", nameInput.value.length > 24);
      nameInput.title = nameInput.value;
      remove.setAttribute("aria-label", t("remove") + " " + nameInput.value);
    }
    updateRow();
    row.addEventListener("focusin", () => { active = nameInput; });
    remove.onclick = () => { row.remove(); active = draft; changed(true); };
    row.oninput = () => { updateRow(); changed(); };
    rows.append(row);
  }

  async function load() {
    showStatus("loading");
    try {
      const settings = await requestSettings();
      if (!settings.keywordWeights || Array.isArray(settings.keywordWeights) || typeof settings.keywordWeights !== "object") {
        throw new Error("Invalid settings");
      }
      rows.replaceChildren();
      for (const [keyword, weight] of Object.entries(settings.keywordWeights)) appendRow(keyword, weight);
      loaded = true;
      for (const el of [draft, draftWeight, $("#keywordAdd"), $("#keywordExample"), ...operators]) el.disabled = false;
      $("#rankEmpty").hidden = controls().length !== 0;
      showStatus("saved");
    } catch { showStatus("loadError"); }
  }

  $("#keywordForm").onsubmit = event => {
    event.preventDefault();
    if (!loaded) return;
    if (!readWeights(true)) return;
    appendRow(normalizeRule(draft.value), draftWeight.valueAsNumber);
    draft.value = "";
    changed(true);
    draft.focus();
  };
  $("#keywordForm").addEventListener("focusin", () => { active = draft; });
  $("#keywordForm").oninput = () => readWeights();
  $("#keywordExample").onclick = () => {
    draft.value = example;
    draft.focus();
    draft.setSelectionRange(example.length, example.length);
    readWeights();
  };
  for (const button of operators) button.onclick = () => {
    const input = active, operator = button.dataset.operator;
    const { value, selectionStart: start, selectionEnd: end } = input;
    const group = operator === "()";
    const prefix = group || !end || /[\s(]/.test(value[end - 1]) ? "" : " ";
    const suffix = group || /[\s)]/.test(value[end] || "") ? "" : " ";
    const insert = group ? "(" + value.slice(start, end) + ")" : prefix + operator + suffix;
    const from = group ? start : end;
    input.focus();
    if (value.length + insert.length - (end - from) > MAX_RULE_LENGTH) {
      feedback.textContent = t("limit");
      feedback.hidden = false;
      return;
    }
    input.setRangeText(insert, from, end, "end");
    if (group && start === end) input.setSelectionRange(start + 1, start + 1);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  };
  $("#rankRetry").onclick = () => loaded ? flush() : load();
  // Don't claim a pending debounce/request was saved if the user leaves immediately.
  window.addEventListener("beforeunload", event => {
    if (version !== savedVersion) {
      void flush();
      event.preventDefault();
      event.returnValue = "";
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") void flush();
  });
  setLanguage(language);
  return { ready: load(), setLanguage };
}
