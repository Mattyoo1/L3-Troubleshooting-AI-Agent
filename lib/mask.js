// 로그의 민감정보를 가린다.
//  masked      화면·저장용      [IP:████]
//  maskedForAI AI 전송용        {IP_1}  (같은 값은 같은 번호)
//  restore()   AI 답변의 {IP_1}을 원래 값으로 되돌린다(브라우저 안에서만).
const luhn = (s) => {
  const d = s.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0;
  for (let i = 0; i < d.length; i++) {
    let n = Number(d[d.length - 1 - i]);
    if (i % 2) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
};
const PLACEHOLDER = /^(\{[A-Z_]+_\d+\}|<[\w -]+>|\{\{.*\}\}|\$\{\w+\}|\*+|x+|your[-_ ]?(?:password|token|key|secret|api[-_ ]?key|value)(?:[-_ ]?here)?|null|none|true|false|undefined|not|is|was|has|for|from|in|the|and|or|required|missing|invalid|expired|incorrect|failed|error|authentication)[,.)}\]]*$/i;
const ENV_REF = /^\$[A-Z_][A-Z0-9_]*$/;
const KEYS = '(?:pass(?:word|wd|phrase)?|pwd|secret(?:[_-]?(?:access)?[_-]?key(?:[_-]?base)?)?|(?:api|access|account|private|encryption|signing|shared|master|session|license|client)[_-]?key(?:[_-]?data)?|client[_-]?secret|token|credential|비밀번호|암호)';
const re = (src, flags = 'gi') => new RegExp(src, flags);

// value: 가릴 부분을 돌려주는 정규식 그룹 번호(없으면 전체)
// 반복 길이를 제한한다. 제한이 없으면 긴 한 줄짜리 로그에서 화면이나 서버가 수십 초 멈춘다.
const RULES = [
  { type: 'PRIVATE_KEY', re: /-----BEGIN [A-Z ]{0,40}PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]{0,40}PRIVATE KEY-----|$)/g },
  { type: 'JWT', re: /\beyJ[A-Za-z0-9_-]{5,2000}\.[A-Za-z0-9_-]{3,}\.[A-Za-z0-9_-]{3,}/g },
  { type: 'DB_CRED', re: /\b([a-z][a-z0-9+.-]{0,30}:\/\/)([^\s:/@"'<>]{0,200}:[^\s"'<>]{1,500})(@)/gi, value: 2 },
  { type: 'SECRET', re: /(hooks\.slack\.com\/(?:services|workflows|triggers)\/)([\w/-]{4,300})/gi, value: 2 },
  { type: 'API_KEY', re: /\b(?:sk-[A-Za-z0-9_-]{16,}|AIza[A-Za-z0-9_-]{20,}|AQ\.[A-Za-z0-9_-]{16,}|gsk_[A-Za-z0-9]{20,}|xai-[A-Za-z0-9]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_\w{20,}|glpat-[\w-]{16,}|xox[abprse]-[\w-]{10,}|hv[sbr]\.[\w-]{10,}|(?:AKIA|ASIA)[A-Z0-9]{16}|re_[A-Za-z0-9_]{16,})/g },
  // 따옴표가 \" 로 이스케이프된 값(컨테이너 로그, JSON 속 JSON)
  { type: 'SECRET', re: re(`(${KEYS}\\\\*["']?\\s{0,8}[:=]\\s{0,8}\\\\+["'])([^\\n]{1,500}?)(?=\\\\+["']|$)`, 'gim'), value: 2 },
  { type: 'SECRET', re: /((?:proxy-)?authorization\\*["']?\s{0,8}[:=]\s{0,8}\\*["']?(?:(?:bearer|basic|token|apikey|digest|negotiate)\s+)?)([^\s"',;\\]+)/gi, value: 2 },
  { type: 'SECRET', re: /\b(bearer\s+)([A-Za-z0-9._~+/=-]{8,})/gi, value: 2 },
  { type: 'SECRET', re: /((?:set-)?cookie\\*["']?\s{0,8}[:=]\s{0,8}\\*["']?)([^\r\n"'\\]+)/gi, value: 2 },
  { type: 'SECRET', re: re(`(${KEYS}["']?\\s{0,8}[:=]\\s{0,8})("(?:\\\\.|[^"\\\\\\n]){0,500}"|'(?:\\\\.|[^'\\\\\\n]){0,500}'|["']?[^\\s"']+)`), value: 2 },
  { type: 'SECRET', re: /(\b[A-Z][A-Z0-9_]{0,60}_(?:KEY|PASS|PW)\s{0,8}=\s{0,8})("[^"\n]{0,500}"|'[^'\n]{0,500}'|[^\s"']+)/g, value: 2 },
  // 명령행으로 넘긴 비밀번호
  { type: 'SECRET', re: /((?:^|\s)--(?:password|passwd|pass|token|secret|api-key)(?:=|\s+))("[^"\n]{0,500}"|'[^'\n]{0,500}'|[^\s"']+)/gim, value: 2 },
  { type: 'SECRET', re: /(\b(?:mysql|mysqldump|mysqladmin|mariadb|mariadb-dump)\b[^\n|;]{0,200}?\s-p)("[^"\n]{0,500}"|'[^'\n]{0,500}'|[^\s"']+)/gi, value: 2 },
  { type: 'SECRET', re: /(\b(?:sshpass\s{1,8}-p|redis-cli\b[^\n|;]{0,200}?\s-a)\s{0,8})("[^"\n]{0,500}"|'[^'\n]{0,500}'|[^\s"']+)/gi, value: 2 },
  { type: 'SECRET', re: /(\bcurl\b[^\n|;]{0,300}?\s(?:-u|--user)[\s=]{0,8})("[^"\n]{0,500}"|'[^'\n]{0,500}'|[^\s"']+)/gi, value: 2 },
  { type: 'SECRET', re: /(\bIDENTIFIED\s+BY\s+)('[^'\n]{0,500}'|"[^"\n]{0,500}")/gi, value: 2 },
  { type: 'EMAIL', re: /[\w.%+-]{1,64}@(?:[A-Za-z0-9-]{1,63}\.){1,8}[A-Za-z]{2,24}/g },
  { type: 'RRN', re: /(?<!\d)\d{2}(?:0[1-9]|1[0-2])(?:0[1-9]|[12]\d|3[01])-?[1-8]\d{6}(?!\d)/g },
  { type: 'CARD', re: /(?<!\d)\d(?:[ -]?\d){12,18}(?!\d)/g, ok: luhn },
  { type: 'PHONE', re: /(?<!\d)01[016789][ .-]?\d{3,4}[ .-]?\d{4}(?!\d)/g },
  { type: 'IP', re: /(?<![\d.])(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)(?![\d.])/g,
    ok: (v, before) => !/(?:version|ver|build|release|v)[\s:=]*$/i.test(before) && !/^(127\.0\.0\.1|0\.0\.0\.0|255\.)/.test(v) },
  { type: 'IP', re: /(?<![\w:])(?:[0-9a-f]{1,4}:){7}[0-9a-f]{1,4}(?![\w:])/gi },
  { type: 'IP', re: /(?<![\w:])(?:[0-9a-f]{1,4}:){1,6}(?::[0-9a-f]{1,4}){1,6}(?![\w:])/gi },
  { type: 'USER', re: /((?:^|[\s,;(])(?:user(?:name)?|login)=)("[^"\n]*"|'[^'\n]*'|[^\s"',;)&]+)/gi, value: 2 },
  { type: 'USER', re: /(\/home\/)([\w.-]+)/g, value: 2 },
  { type: 'USER', re: /(\b(?:for(?: invalid)? user|Accepted \w+ for|Failed password for)\s+)([\w.-]+)/g, value: 2 },
  { type: 'HOST', re: /(\b[\w.-]{1,64}@)([A-Za-z][\w-]*(?:\.[\w-]+)*)/g, value: 2 },
  { type: 'HOST', re: /(^[A-Z][a-z]{2}\s+\d{1,2}\s\d\d:\d\d:\d\d\s)([\w.-]+)/gm, value: 2 },
  { type: 'HOST', re: /\b(?:[a-z0-9][a-z0-9-]{0,62}\.){1,8}(?:internal|local|lan|corp|intra|localdomain)\b/gi, ok: (v) => !/\.svc\.cluster\.local$/i.test(v) },
  { type: 'HOST', re: /\b(?:[a-z0-9][a-z0-9-]{0,62}\.){2,8}(?:com|net|org|io|dev|app|cloud|ai|kr|jp|cn|us|co|biz|info|gov|edu)\b/gi, ok: (v) => !PUBLIC_HOST.test(v) },
];
const PUBLIC_HOST = /(^|\.)(k8s\.io|docker\.io|quay\.io|ghcr\.io|gcr\.io|github\.com|githubusercontent\.com|kubernetes\.io|ubuntu\.com|debian\.org|redhat\.com|npmjs\.org|pypi\.org|googleapis\.com|openai\.com|anthropic\.com)$/i;

// 한 대화 동안 같은 값이 늘 같은 번호를 갖도록 상태를 들고 있는다.
export function createMasker() {
  const map = new Map();
  const byValue = new Map();
  const count = {};
  const tokenFor = (type, value) => {
    const k = `${type}\u0000${value}`;
    if (!byValue.has(k)) {
      count[type] = (count[type] || 0) + 1;
      const token = `{${type}_${count[type]}}`;
      byValue.set(k, token);
      map.set(token, value);
    }
    return byValue.get(k);
  };
  // 한 번 비밀로 판단한 값은 문맥이 달라져도 계속 가린다.
  // AI 답변에서 원래 값으로 되돌린 비밀번호가 다음 질문에 섞여 나가는 일을 막는다.
  const known = new Map();
  const remember = (type, value, token) => {
    if (type !== 'USER' && value.length >= 4) known.set(value, token);
    if (type === 'DB_CRED') {
      const pw = value.slice(value.indexOf(':') + 1);
      if (pw.length >= 4) known.set(pw, tokenFor('SECRET', pw));
    }
  };
  const hideKnown = (text) => {
    const values = [...known.keys()].filter((v) => text.includes(v)).sort((a, b) => b.length - a.length);
    // 이미 붙은 {IP_1} 같은 토큰은 건드리지 않는다.
    return values.reduce((t, v) => t.split(/(\{[A-Z_]+_\d+\})/).map((part, i) => (i % 2 ? part : part.split(v).join(known.get(v)))).join(''), text);
  };
  const toAI = (text) => {
    let ai = hideKnown(String(text ?? ''));
    for (const { type, re, value, ok } of RULES) {
      ai = ai.replace(re, (...args) => {
        const full = args[0];
        const at = args.findIndex((a) => typeof a === 'number');
        const target = value ? args[value] : full;
        const quoted = /^(["']).*\1$/s.test(target);
        const bare = quoted ? target.slice(1, -1) : target;
        if (!bare || PLACEHOLDER.test(bare) || ENV_REF.test(bare)) return full;
        if (ok && !ok(bare, args[at + 1].slice(Math.max(0, args[at] - 12), args[at]))) return full;
        const token = tokenFor(type, bare);
        remember(type, bare, token);
        const shown = quoted ? target[0] + token + target[0] : token;
        return value ? full.slice(0, args[1].length) + shown + full.slice(args[1].length + target.length) : shown;
      });
    }
    return hideKnown(ai);
  };
  const toScreen = (text) => toAI(text).replace(/\{([A-Z_]+)_\d+\}/g, (tok, type) => (map.has(tok) ? `[${type}:████]` : tok));
  const restore = (text) => String(text ?? '').replace(/\{[A-Z_]+_\d+\}/g, (tok) => map.get(tok) ?? tok);
  return { toAI, toScreen, restore };
}

export function maskSensitiveLog(text) {
  const m = createMasker();
  const maskedForAI = m.toAI(text);
  return { maskedForAI, masked: m.toScreen(text), changed: maskedForAI !== String(text ?? ''), restore: m.restore };
}
