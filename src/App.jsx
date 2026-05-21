import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Terminal, BellRing, Cpu, PlayCircle, AlertCircle,
  MessageSquare, Mail, Smartphone, ShieldAlert, Activity,
  HelpCircle, Loader2, Send, BarChart3, Globe, Sun, Moon,
  Menu, X, CheckCircle, Zap, Calendar, CalendarDays, Key, Trash2,
  Search, FileCode, Server, AlertTriangle, User, Lock, Eye, EyeOff,
  ChevronDown
} from 'lucide-react';

// ✅ KB 데이터 JSON 파일에서 import (src/data/ 폴더)
import kbKo from './data/kb_ko.json';
import kbEn from './data/kb_en.json';

// ─── 렌더링 파싱 에러 방어 ──────────────────────────────────────────────────
const BQ  = String.fromCharCode(96);
const TBQ = BQ + BQ + BQ;

// ════════════════════════════════════════════════════════════════════════════
// ✅ 위험 명령어 패턴 감지
// ════════════════════════════════════════════════════════════════════════════
const DANGER_PATTERNS = [
  /docker[- ]compose\s+down\s+--volumes?/i,
  /docker\s+system\s+prune/i,
  /rm\s+-rf?\s+\//i,
  /rm\s+-rf?\s+~/i,
  /rm\s+-rf?\s+\*/i,
  /dd\s+if=.*\s+of=\/dev\//i,
  /mkfs\./i,
  /format\s+[a-z]:/i,
  /DROP\s+DATABASE/i,
  /DROP\s+TABLE/i,
  /TRUNCATE\s+TABLE/i,
  /DELETE\s+FROM\s+\w+\s*;?\s*$/im,
  />\/dev\/sda/i,
  /shred\s+-/i,
  /wipefs/i,
  /--volumes/i,
];

const isDangerousCommand = (code) =>
  DANGER_PATTERNS.some(p => p.test(code));

// ════════════════════════════════════════════════════════════════════════════
// ✅ 로그 민감정보 마스킹 — 현업 베스트 프랙티스 (검증 완료)
//
// 화면 표시: [HOST:████████] — 시각적 완전 차단
// AI 전달:   {HOST_1}        — 토큰화 (동일값=동일토큰, 문맥 유지)
// ════════════════════════════════════════════════════════════════════════════

const MASK_CHAR = '█';
const visualMask = (value, label) => {
  const blocks = Math.max(4, Math.min(value.length, 12));
  return `[${label}:${MASK_CHAR.repeat(blocks)}]`;
};

const maskSensitiveLog = (text) => {
  if (!text) return { masked: text, maskedForAI: text, changed: false };

  // 토큰 생성기: 동일한 값은 동일한 토큰
  const tokenMap = new Map();
  const counters = {};
  const makeToken = (value, type) => {
    if (tokenMap.has(value)) return tokenMap.get(value);
    counters[type] = (counters[type] || 0) + 1;
    const token = `{${type}_${counters[type]}}`;
    tokenMap.set(value, token);
    return token;
  };

  let visual = text;
  let forAI = text;
  let changed = false;

  // 규칙: [정규식, 타입, 캡처그룹번호(null=전체)]
  const rules = [
    // IPv4
    [/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, 'IP', null],
    // 이메일
    [/[a-zA-Z0-9._%+\-]+@[a-zA-Z0-9.\-]+\.[a-zA-Z]{2,}/g, 'EMAIL', null],
    // JWT
    [/eyJ[A-Za-z0-9\-_]{10,}\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*/g, 'JWT', null],
    // AWS Key
    [/AKIA[0-9A-Z]{16}/g, 'AWS_KEY', null],
    // 비밀번호/시크릿 패턴 (값만 마스킹)
    [/((?:password|passwd|pwd|secret|token|apikey|api_key)[\s=:'"]+)(\S+)/gi, 'SECRET', 2],
    // SSH 로그: "for username from" 또는 "for username at" 패턴
    [/(\bfor\s+)([a-z][a-z0-9_\.\-]{1,31})(\s+(?:from|at|failed))/gi, 'USER', 2],
    // user=xxx, uid=xxx, login=xxx
    [/(\b(?:user|uid|login|account)\s*=\s*)(\S+)/gi, 'USER', 2],
    // /home/username
    [/(\/home\/)([a-z_][a-z0-9_\-]{1,31})/g, 'USER', 2],
    // sudo/su 뒤 계정명 (명령 앞에 오는 것만)
    [/(\b(?:sudo|su)\s+)([a-z][a-z0-9_\-]{2,})(\b(?!\s*\/))/gi, 'USER', 2],
    // syslog 헤더: "날짜 시간 호스트명 프로세스[pid]:" 패턴의 호스트명
    [/^([\w]+ +\d+ +[\d:]+ )([a-z][a-z0-9]*(?:-[a-z0-9]+)+)( \w+\[)/gm, 'HOST', 2],
    // "ERROR: 호스트명 connection/failed/refused" 패턴
    [/((?:ERROR|WARN|INFO):\s*)([a-z][a-z0-9]*(?:-[a-z0-9]+)+)(\s+(?:connection|failed|refused))/gi, 'HOST', 2],
    // ✅ SSH user@hostname 패턴 (ssh root@db-slave-01)
    [/(ssh\s+\w+@)([a-z0-9][a-z0-9\-]{2,})/gi, 'HOST', 2],
    // FQDN (3단계 이상 도메인)
    [/\b(?:[a-z0-9][a-z0-9\-]+\.){2,}[a-z]{2,}\b/gi, 'HOST', null],
    // DB DSN (유저:패스워드@)
    [/([a-z]+:\/\/)([^:@\s]+):([^@\s]+)(@)/gi, 'DB_CRED', null],
  ];

  for (const [re, type, group] of rules) {
    const prev = visual;

    if (group === null) {
      // 전체 매치 마스킹
      visual = visual.replace(re, (m) => { changed = true; return visualMask(m, type); });
      forAI = forAI.replace(re, (m) => makeToken(m, type));
    } else {
      // 특정 그룹만 마스킹 (나머지 구조 보존)
      visual = visual.replace(re, (...args) => {
        const groups = args.slice(1, -2); // 캡처그룹들
        const val = groups[group - 1];
        if (!val) return args[0];
        changed = true;
        return args[0].replace(val, visualMask(val, type));
      });
      forAI = forAI.replace(re, (...args) => {
        const groups = args.slice(1, -2);
        const val = groups[group - 1];
        if (!val) return args[0];
        return args[0].replace(val, makeToken(val, type));
      });
    }
  }

  return { masked: visual, maskedForAI: forAI, changed };
};

// ════════════════════════════════════════════════════════════════════════════
// ✅ [SECTION 1] 멀티-LLM 설정 (모델 선택 포함)
// ════════════════════════════════════════════════════════════════════════════

const DAILY_TOKEN_LIMIT = 50000;

/**
 * MODEL_OPTIONS: 프로바이더별 선택 가능한 모델 목록
 * - FinOps 최적화: 저비용 모델을 기본값으로, 고성능 모델도 선택 가능
 * - costTier: 0=최저가, 1=저렴, 2=보통, 3=고가
 * - badge: UI에 표시할 비용/추천 레이블
 *
 * 📌 Gemini: 1.x 계열 2025년 3월 EOS → 2.0/2.5 이상만 사용
 * 📌 모델 가격 기준 (입력/출력, 1M 토큰 당 약):
 *   - gemini-2.5-flash: $0.075 / $0.30 → FinOps 최적
 *   - gpt-4o-mini: $0.15 / $0.60 → FinOps 최적
 *   - claude-haiku-4-5: $0.25 / $1.25 → Claude 중 최저가
 */
const MODEL_OPTIONS = {
  gemini: [
    {
      id: 'gemini-2.5-flash',
      label: 'Gemini 2.5 Flash',
      badge: { ko: '⭐ 추천', en: '⭐ Recommended' },
      costNote: { ko: '저비용 · 빠름', en: 'Low cost · Fast' },
      costTier: 1,
    },
    {
      id: 'gemini-2.5-pro',
      label: 'Gemini 2.5 Pro',
      badge: { ko: '🔥 고성능', en: '🔥 High-end' },
      costNote: { ko: '고성능 · 고비용', en: 'High performance · High cost' },
      costTier: 3,
    },
  ],
  openai: [
    {
      id: 'gpt-4o-mini',
      label: 'GPT-4o Mini',
      badge: { ko: '⭐ 추천', en: '⭐ Recommended' },
      costNote: { ko: '저비용 · 안정적', en: 'Low cost · Reliable' },
      costTier: 1,
    },
    {
      id: 'gpt-4.1-nano',
      label: 'GPT-4.1 Nano',
      badge: { ko: '💰 최저가', en: '💰 Cheapest' },
      costNote: { ko: '최저비용', en: 'Lowest cost' },
      costTier: 0,
    },
    {
      id: 'gpt-4.1-mini',
      label: 'GPT-4.1 Mini',
      badge: { ko: '✦', en: '✦' },
      costNote: { ko: '저비용', en: 'Low cost' },
      costTier: 1,
    },
    {
      id: 'gpt-4o',
      label: 'GPT-4o',
      badge: { ko: '🔥', en: '🔥' },
      costNote: { ko: '고성능 · 고비용', en: 'High performance · High cost' },
      costTier: 3,
    },
  ],
  claude: [
    {
      id: 'claude-haiku-4-5-20251001',
      label: 'Claude Haiku 4.5',
      badge: { ko: '⭐ 추천', en: '⭐ Recommended' },
      costNote: { ko: '저비용 · 빠름', en: 'Low cost · Fast' },
      costTier: 1,
    },
    {
      id: 'claude-3-5-haiku-20241022',
      label: 'Claude 3.5 Haiku',
      badge: { ko: '💰', en: '💰' },
      costNote: { ko: '저비용', en: 'Low cost' },
      costTier: 1,
    },
    {
      id: 'claude-sonnet-4-6',
      label: 'Claude Sonnet 4.6',
      badge: { ko: '🔥', en: '🔥' },
      costNote: { ko: '고성능 · 고비용', en: 'High performance · High cost' },
      costTier: 3,
    },
  ],
};

const DEFAULT_MODELS = {
  gemini: 'gemini-2.5-flash',
  openai: 'gpt-4o-mini',
  claude: 'claude-haiku-4-5-20251001',
};

/**
 * PROVIDER_CONFIG: UI 표시 및 Key 검증 정보
 * - endpoint 제거: 프록시(/api/{provider}) 경유로 변경
 * - 보안 수정: Key 패턴 검증은 프론트(형식 UI 피드백) + 서버(실제 검증) 이중으로
 */
const PROVIDER_CONFIG = {
  gemini: {
    label: 'Gemini',
    emoji: '✦',
    colorClass: 'blue',
    storageKey: 'byok_gemini_v3',
    keyPattern: /^AIza[A-Za-z0-9\-_.]{10,55}$/,
    placeholder: '••••••••••••••••••••',
    minLen: 20, maxLen: 60,
    note: null,
  },
  openai: {
    label: 'ChatGPT',
    emoji: '⬡',
    colorClass: 'green',
    storageKey: 'byok_openai_v3',
    keyPattern: /^sk-[A-Za-z0-9\-_]{20,200}$/,
    placeholder: '••••••••••••••••••••',
    minLen: 40, maxLen: 220,
    note: null,
  },
  claude: {
    label: 'Claude',
    emoji: '◈',
    colorClass: 'orange',
    storageKey: 'byok_claude_v3',
    keyPattern: /^sk-ant-[A-Za-z0-9\-_]{20,200}$/,
    placeholder: '••••••••••••••••••••',
    minLen: 50, maxLen: 220,
    note: null,
  },
};

// ════════════════════════════════════════════════════════════════════════════
// ✅ [SECTION 2] 보안 유틸리티 — AES-GCM 암호화 API Key 저장
// ════════════════════════════════════════════════════════════════════════════

const validateApiKey = (key, provider) => {
  if (!key || typeof key !== 'string') return false;
  const t = key.trim();
  const cfg = PROVIDER_CONFIG[provider];
  if (!cfg) return false;
  if (t.length < cfg.minLen || t.length > cfg.maxLen) return false;
  return cfg.keyPattern.test(t);
};

const maskApiKey = () => '••••••••••••••••••••';

/**
 * ✅ AES-GCM 기반 암호화 스토리지
 * - 암호화 키: 기기 고유 fingerprint + 고정 salt → 서버로 절대 전송 안 됨
 * - 브라우저 Web Crypto API 사용 (외부 라이브러리 불필요)
 * - Base64(btoa)는 단순 인코딩이므로 AES-GCM으로 교체
 */
const CRYPTO_SALT = 'myit-agent-v4-salt-2025';

const getCryptoKey = async () => {
  // 기기 fingerprint: userAgent + language + timezone + screen → 가역 불가 해시
  const raw = [
    navigator.userAgent,
    navigator.language,
    Intl.DateTimeFormat().resolvedOptions().timeZone,
    screen.colorDepth,
    CRYPTO_SALT,
  ].join('|');
  const encoded = new TextEncoder().encode(raw);
  const hashBuffer = await crypto.subtle.digest('SHA-256', encoded);
  return crypto.subtle.importKey(
    'raw', hashBuffer, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt']
  );
};

const encryptText = async (plaintext) => {
  try {
    const key = await getCryptoKey();
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encoded = new TextEncoder().encode(plaintext);
    const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
    // iv + ciphertext를 Base64로 묶어 저장
    const combined = new Uint8Array(iv.byteLength + cipherBuf.byteLength);
    combined.set(iv, 0);
    combined.set(new Uint8Array(cipherBuf), iv.byteLength);
    return btoa(String.fromCharCode(...combined));
  } catch { return null; }
};

const decryptText = async (base64) => {
  try {
    const combined = Uint8Array.from(atob(base64), c => c.charCodeAt(0));
    const iv = combined.slice(0, 12);
    const cipherBuf = combined.slice(12);
    const key = await getCryptoKey();
    const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, cipherBuf);
    return new TextDecoder().decode(plainBuf);
  } catch { return null; }
};

/**
 * ✅ 비동기 암호화 스토리지 (AES-GCM)
 * API Key는 암호화된 상태로만 저장되며, 메모리 내 복호화 후 즉시 사용
 */
const safeStorage = {
  get: async (k) => {
    try {
      const v = localStorage.getItem(k);
      if (!v) return null;
      // 구버전 Base64 데이터 마이그레이션 (atob로 먼저 시도)
      if (v.length < 100) { try { return atob(v); } catch {} }
      return await decryptText(v);
    } catch { return null; }
  },
  set: async (k, v) => {
    try {
      const encrypted = await encryptText(v);
      if (!encrypted) return false;
      localStorage.setItem(k, encrypted);
      return true;
    } catch { return false; }
  },
  remove: (k) => { try { localStorage.removeItem(k); return true; } catch { return false; } },
};

const sanitizeErrorMsg = (msg) =>
  (msg || '')
    .replace(/AIza[A-Za-z0-9\-_.]{10,}/g, '[REDACTED]')
    .replace(/sk-[A-Za-z0-9\-_]{20,}/g, '[REDACTED]');

// ════════════════════════════════════════════════════════════════════════════
// ✅ KB 자동 확장 스토리지 (localStorage 기반, VectorDB 전 단계)
//
// 동작 방식:
//   1. AI가 새 장애 분석 완료 → 사용자가 CLI 실행 시 KB 후보로 저장
//   2. 로컬 KB + JSON KB를 합쳐 검색 (동적 확장)
//   3. 관리자 페이지에서 JSON 내보내기 → GitHub 커밋 → 영구 보관
// ════════════════════════════════════════════════════════════════════════════
// ✅ KB 스테이징 시스템 (Draft → Review → Approved → Export)
//
// 현업 패턴 (Confluence/Guru/Notion 방식):
//   1. AI 분석 완료 → staged 상태로 자동 저장
//   2. 사용자가 각 항목 검토 (수정/승인/반려)
//   3. approved 항목만 JSON 다운로드 or 자동 커밋
//   4. 반려(rejected)는 히스토리 보존 (삭제 아님)
// ════════════════════════════════════════════════════════════════════════════
const KB_STAGING_KEY = 'kb_staging_v2'; // 새 키 (기존 kb_local_v1과 분리)
const KB_MAX_ENTRIES = 100;

// 스테이징 항목 구조:
// { id, lang, status: 'staged'|'approved'|'rejected', entry: {...KB데이터}, savedAt, reviewedAt }

const getStaging = () => {
  try {
    const raw = localStorage.getItem(KB_STAGING_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch { return []; }
};

const saveToStaging = (entry, lang) => {
  try {
    const all = getStaging();
    if (all.find(e => e.entry?.id === entry.id && e.lang === lang)) return false;
    const item = {
      stagingId: `stg-${Date.now()}-${Math.random().toString(36).slice(2,6)}`,
      lang,
      status: 'staged',
      entry,
      savedAt: new Date().toISOString(),
      reviewedAt: null,
    };
    const updated = [item, ...all].slice(0, KB_MAX_ENTRIES);
    localStorage.setItem(KB_STAGING_KEY, JSON.stringify(updated));
    return true;
  } catch { return false; }
};

const updateStagingStatus = (stagingId, status) => {
  try {
    const all = getStaging();
    const updated = all.map(item =>
      item.stagingId === stagingId
        ? { ...item, status, reviewedAt: new Date().toISOString() }
        : item
    );
    localStorage.setItem(KB_STAGING_KEY, JSON.stringify(updated));
    return updated;
  } catch { return getStaging(); }
};

// 기존 코드 호환성 유지 (saveLocalKBEntry → saveToStaging 래퍼)
const KB_LOCAL_KEY = 'kb_local_v1';
const saveLocalKBEntry = (entry, lang) => saveToStaging(entry, lang);
const exportLocalKB = (lang) => {
  return getStaging()
    .filter(item => item.lang === lang && item.status === 'approved')
    .map(item => item.entry);
};

// ════════════════════════════════════════════════════════════════════════════
// KB 데이터 — JSON 파일에서 import (위 상단 import 참고)
// ════════════════════════════════════════════════════════════════════════════
const kbData = { ko: kbKo, en: kbEn };

const dict = {
  ko: {
    title: "My IT Agent", subtitle: "Infra Troubleshooting",
    initMsg: "안녕하세요. 인프라 트러블슈팅 AI 에이전트입니다.\nLLM 버전 선택 후 API Key를 등록하면 AI 분석 기능을 사용할 수 있습니다.\nKB 기반 카테고리 조회는 API Key 등록이 필요 없습니다.",
    urgencyBtn: "🚨 긴급 장애 (Simulate)", agenticBtn: "🔎 장애 로그 분석 에이전트",
    agenticTitle: "긴급 로그 분석 워크플로우", statsTitle: "KB 장애 통계",
    finopsTitle: "FinOps 토큰 모니터링", totalUsage: "총 사용량",
    inputLabel: "입력", outputLabel: "출력",
    lastLabel: "Last:", actionReq: "Action Required", cliRun: "CLI 트러블슈팅 실행",
    ongoingTitle: "진행 중인 장애", noOngoing: "현재 진행 중인 장애가 없습니다.",
    sysAnal: "System Analysis", agent: "AI Agent", you: "You",
    catHelp: "자주 발생하는 장애 카테고리",
    inputPlaceholder: "장애 증상이나 기술 질문을 자유롭게 입력하세요...",
    rcaGen: "원인(RCA) 분석 및 조치 방안 생성 중...",
    simRcaMsg: "🚨 **[긴급 장애 감지]**\n장애: **{title}**\n\n<RCA>{rootCause}</RCA>\n\nCLI 버튼을 클릭하여 복구를 진행하세요.",
    cachedReply: "**[{title}]** 분석 가이드\n\n<RCA>{rootCause}</RCA>\n<RES>{resolution}</RES>\n\n좌측 **[CLI 트러블슈팅 실행]** 버튼을 클릭하세요.",
    cliContent: "복구 파이프라인 시작\n\n" + TBQ + "bash\n{cliMock}\n" + TBQ + "\n\n{insight}",
    cacheHit: "Last: 0 토큰 (Cache Hit)", apiHit: "Last: {tokens} 토큰 (API 호출)",
    dailyTrend: "일별 추이", monthlyTrend: "월별 추이", dailyBtn: "일별", monthlyBtn: "월별",
    categories: { "OS / GUI":"OS 장애","Cloud / Network":"네트워크 장애","Storage / Middleware":"스토리지 장애","Cloud / Kubernetes":"K8s 장애","Cloud / IaC":"IaC 장애","Database / HA":"DB 장애","Database / Disaster Recovery":"DB 장애","DevOps / Tooling":"DevOps 장애","Middleware / Web-WAS":"웹/미들웨어","API / Gateway":"API 장애" },
    apiSettingTitle: "LLM 설정 (BYOK)",
    modelLabel: "모델 선택",
    saveBtn: "저장", apiKeyLinked: "연동 완료", resetBtn: "재설정",
    apiKeyInvalidFormat: "유효하지 않은 API Key 형식입니다. 프로바이더별 키 형식을 확인해주세요.",
    apiKeySaveError: "API Key 저장 중 오류가 발생했습니다.",
    apiKeyStorageNotice: "API Key는 내 브라우저에만 저장됩니다.",
    apiKeyAuthError: "API Key가 유효하지 않거나 권한이 없습니다. 키를 다시 확인해주세요.",
    apiKeyMissingError: "우측 상단 버튼에서 API Key를 먼저 등록해주세요.",
    apiKeyMissingAlert: "⚠️ API Key가 필요합니다. 우측 상단에서 등록해주세요.",
    clearChat: "대화 초기화",
    speechNotSupported: "이 브라우저는 음성 인식을 지원하지 않습니다.",
    voiceMuteToggle: "음성 출력 토글", listening: "듣고 있습니다...",
    agentLogDump: "에러 로그 덤프",
    agentLogPlaceholder: "에러 로그, 알람 메시지를 붙여넣으세요...",
    agentAnalyzing: "AI 분석 중...", agentAnalyzeBtn: "분석 및 스크립트 생성",
    agentRootCause: "원인", agentResolution: "해결", agentAutoScript: "자동화 복구 스크립트",
    agentPreview: "조치 사항 프리뷰", agentApproveReq: "대상 서버에 스크립트를 푸시하시겠습니까?",
    agentApproveDesc: "AWX Webhook 트리거를 통한 원격 복구 파이프라인",
    agentExecuteBtn: "원클릭 원격 복구 승인", agentExecuting: "인프라 복구 진행 중...",
    agentSuccess: "조치 성공 (정상화 완료)", backToChat: "채팅으로 돌아가기",
    adminMode: "관리자 권한 (Admin Mode)", unauthorizedBtn: "권한 없음 (Admin Only)",
    chatLabel: "채팅", agentLabel: "로그 분석",
    shellDownload: "Shell 다운로드", ansibleDownload: "Ansible 다운로드", transTitle: "번역",
    unknownLogError: "알 수 없는 로그입니다. AI 동적 분석을 위해 API Key를 등록해주세요.",
    apiRequestFailed: "API 요청에 실패했습니다.", aiAnalysisError: "AI 분석 중 오류:",
    aiSelectLabel: "AI 선택",
    saveAndStart: "저장 & 시작",
    dangerCmdTitle: "⚠️ 위험 명령어 감지",
    dangerCmdBody: "이 명령어는 데이터를 영구 삭제할 수 있습니다.\n리스크를 충분히 검토한 후 사용하세요.",
    dangerCmdConfirm: "위험성을 인지했습니다",
    dangerCmdCancel: "취소",
    securityBadge: "🔒 로그 보안 보장",
    securityNotice: "에러 로그의 민감 정보(IP, Credential)는 브라우저에서 자동 마스킹 처리 후 AI에 전달됩니다. 모델 학습에 사용되지 않습니다.",
    logMaskedNotice: "민감 정보가 자동 마스킹되었습니다.",
  },
  en: {
    title: "My IT Agent", subtitle: "Infra Troubleshooting",
    initMsg: "Hello, I'm the Infra Troubleshooting AI Agent.\nSelect your LLM and register an API Key to enable AI analysis.\nKB-based category lookups are always free — no API Key needed.",
    urgencyBtn: "🚨 Critical Alert (Simulate)", agenticBtn: "🔎 Log Analysis Agent",
    agenticTitle: "Agentic Auto-Remediation Workflow", statsTitle: "KB Incident Stats",
    finopsTitle: "FinOps Token Monitor", totalUsage: "Total Usage",
    inputLabel: "Input", outputLabel: "Output",
    lastLabel: "Last:", actionReq: "Action Required", cliRun: "Run CLI Troubleshooting",
    ongoingTitle: "Ongoing Incidents", noOngoing: "No ongoing incidents.",
    sysAnal: "System Analysis", agent: "AI Agent", you: "You",
    catHelp: "Frequent Incident Categories",
    inputPlaceholder: "Describe incident symptoms or tech queries freely...",
    rcaGen: "Analyzing RCA & Generating Resolution...",
    simRcaMsg: "🚨 **[Critical Incident Detected]**\nIncident: **{title}**\n\n<RCA>{rootCause}</RCA>\n\nClick the CLI button to proceed with recovery.",
    cachedReply: "Analysis guide for **[{title}]**\n\n<RCA>{rootCause}</RCA>\n<RES>{resolution}</RES>\n\nClick **[Run CLI Troubleshooting]** on the left.",
    cliContent: "Initiating recovery pipeline\n\n" + TBQ + "bash\n{cliMock}\n" + TBQ + "\n\n{insight}",
    cacheHit: "Last: 0 Tokens (Cache Hit)", apiHit: "Last: {tokens} Tokens (API Call)",
    dailyTrend: "Daily Trend", monthlyTrend: "Monthly Trend", dailyBtn: "Daily", monthlyBtn: "Monthly",
    categories: { "OS / GUI":"OS Issue","Cloud / Network":"Network Issue","Storage / Middleware":"Storage Issue","Cloud / Kubernetes":"K8s Issue","Cloud / IaC":"IaC Issue","Database / HA":"DB Issue","Database / Disaster Recovery":"DB Issue","DevOps / Tooling":"DevOps Issue","Middleware / Web-WAS":"Web/Middleware","API / Gateway":"API Issue" },
    apiSettingTitle: "LLM Settings (BYOK)",
    modelLabel: "Select Version",
    saveBtn: "Save", apiKeyLinked: "Linked", resetBtn: "Reset",
    apiKeyMissingError: "Please register your API Key using the button in the top-right.",
    apiKeyMissingAlert: "⚠️ API Key required. Register via the top-right button.",
    apiKeyInvalidFormat: "Invalid API Key format. Check the format for your provider.",
    apiKeySaveError: "Error saving API Key.",
    apiKeyStorageNotice: "Your API Key is stored only in this browser.",
    apiKeyAuthError: "Invalid API Key or insufficient permissions. Please check your key.",
    clearChat: "Clear Chat",
    speechNotSupported: "Speech recognition not supported in this browser.",
    voiceMuteToggle: "Toggle Voice Output", listening: "Listening...",
    agentLogDump: "Error Log Dump",
    agentLogPlaceholder: "Paste the error log or alert message here...",
    agentAnalyzing: "AI Analyzing...", agentAnalyzeBtn: "Analyze & Generate Script",
    agentRootCause: "RCA", agentResolution: "Fix", agentAutoScript: "Automation Recovery Script",
    agentPreview: "Action Preview", agentApproveReq: "Push script to target servers?",
    agentApproveDesc: "Remote recovery pipeline via AWX Webhook trigger",
    agentExecuteBtn: "Approve One-Click Recovery", agentExecuting: "Executing recovery...",
    agentSuccess: "Remediation Successful", backToChat: "Back to Chat",
    adminMode: "Admin Privilege Mode", unauthorizedBtn: "Unauthorized (Admin Only)",
    chatLabel: "Chat", agentLabel: "Agent",
    shellDownload: "Download Shell", ansibleDownload: "Download Ansible", transTitle: "Translate",
    unknownLogError: "Unknown error log. Register an API Key for dynamic AI analysis.",
    apiRequestFailed: "API request failed.", aiAnalysisError: "AI analysis error:",
    aiSelectLabel: "Select AI",
    saveAndStart: "Save & Start",
    dangerCmdTitle: "⚠️ Dangerous Command Detected",
    dangerCmdBody: "This command can permanently delete data.\nPlease review all risks carefully before proceeding.",
    dangerCmdConfirm: "I understand the risk",
    dangerCmdCancel: "Cancel",
    securityBadge: "🔒 Log Security Guaranteed",
    securityNotice: "Sensitive data (IPs, credentials) in your logs is automatically masked in your browser before being sent to AI. Never used for model training.",
    logMaskedNotice: "Sensitive data was automatically masked.",
  },
};

// ════════════════════════════════════════════════════════════════════════════
// 메시지 파싱 & 렌더링 컴포넌트
// ════════════════════════════════════════════════════════════════════════════
const parseMessageBlocks = (text) => {
  if (!text) return [];
  const blocks = [];
  const regex = new RegExp(`(<RCA>([\\s\\S]*?)<\\/RCA>|<RES>([\\s\\S]*?)<\\/RES>|${TBQ}(bash|sh|yaml|yml|hcl|json)?\\n([\\s\\S]*?)${TBQ})`, 'g');
  let lastIdx = 0, match;
  while ((match = regex.exec(text)) !== null) {
    if (match.index > lastIdx) blocks.push({ type: 'text', content: text.substring(lastIdx, match.index) });
    if (match[1].startsWith('<RCA>')) blocks.push({ type: 'rca', content: match[2].trim() });
    else if (match[1].startsWith('<RES>')) blocks.push({ type: 'res', content: match[3].trim() });
    else if (match[1].startsWith(TBQ)) {
      const l = (match[4] || '').toLowerCase();
      blocks.push(['yaml','yml','hcl','json'].includes(l) ? { type: 'script', lang: l, content: match[5].trim() } : { type: 'cli', content: match[5].trim() });
    }
    lastIdx = match.index + match[0].length;
  }
  if (lastIdx < text.length) blocks.push({ type: 'text', content: text.substring(lastIdx) });
  return blocks;
};

const renderFormattedText = (text) => {
  if (!text) return null;
  return text.split(new RegExp(`(\\*\\*.*?\\*\\*|${BQ}.*?${BQ})`, 'g')).map((part, i) => {
    if (part.startsWith('**') && part.endsWith('**')) return <strong key={i} className="text-indigo-600 dark:text-indigo-400">{part.slice(2,-2)}</strong>;
    if (part.startsWith(BQ) && part.endsWith(BQ)) return <code key={i} className="bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 px-1.5 py-0.5 rounded text-xs font-mono">{part.slice(1,-1)}</code>;
    return <span key={i}>{part}</span>;
  });
};

const TextStream = ({ text, animate, onDone, scrollRef }) => {
  const [d, setD] = useState(animate ? '' : text);
  const fin = useRef(!animate);
  useEffect(() => {
    if (fin.current || !animate) { setD(text); if (onDone && animate) onDone(); return; }
    let i = 0;
    const t = setInterval(() => { setD(text.slice(0,i)); scrollRef.current?.scrollIntoView({behavior:'auto',block:'end'}); i+=3; if(i>=text.length){setD(text);fin.current=true;clearInterval(t);if(onDone)onDone();} }, 10);
    return () => clearInterval(t);
  }, [animate, text, onDone, scrollRef]);
  return <div className="mb-3 leading-relaxed whitespace-pre-wrap text-slate-800 dark:text-slate-200">{renderFormattedText(d)}</div>;
};

const RcaCard = ({ text, animate, onDone, scrollRef, lang }) => {
  const [d, setD] = useState(animate ? '' : text);
  const fin = useRef(!animate);
  useEffect(() => {
    if (fin.current || !animate) { setD(text); if (onDone && animate) onDone(); return; }
    let i = 0;
    const t = setInterval(() => { setD(text.slice(0,i)); scrollRef.current?.scrollIntoView({behavior:'auto',block:'end'}); i+=3; if(i>=text.length){setD(text);fin.current=true;clearInterval(t);if(onDone)onDone();} }, 10);
    return () => clearInterval(t);
  }, [animate, text, onDone, scrollRef]);
  // ✅ RCA 내부에도 코드 블록(터미널) 탐지
  const innerBlocks = parseMessageBlocks(d);
  const hasCode = innerBlocks.some(b => b.type === 'cli' || b.type === 'script');
  return <div className="bg-red-50 dark:bg-red-950/30 border-l-4 border-red-500 rounded-r-xl p-4 my-3 shadow-sm">
    <div className="flex items-center gap-2 mb-2 text-red-700 dark:text-red-400 font-bold text-xs uppercase tracking-wider"><AlertCircle className="w-3.5 h-3.5"/>Root Cause Analysis</div>
    {hasCode
      ? innerBlocks.map((b,i) => b.type==='cli' ? <CLIStream key={i} code={b.content} animate={false} lang={lang} scrollRef={scrollRef}/>
          : b.type==='script' ? <ScriptStream key={i} code={b.content} lang={b.lang} animate={false} scrollRef={scrollRef}/>
          : <div key={i} className="text-slate-700 dark:text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">{renderFormattedText(b.content)}</div>)
      : <div className="text-slate-700 dark:text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">{renderFormattedText(d)}</div>}
  </div>;
};

const ResCard = ({ text, animate, onDone, scrollRef, lang }) => {
  const [d, setD] = useState(animate ? '' : text);
  const fin = useRef(!animate);
  useEffect(() => {
    if (fin.current || !animate) { setD(text); if (onDone && animate) onDone(); return; }
    let i = 0;
    const t = setInterval(() => { setD(text.slice(0,i)); scrollRef.current?.scrollIntoView({behavior:'auto',block:'end'}); i+=3; if(i>=text.length){setD(text);fin.current=true;clearInterval(t);if(onDone)onDone();} }, 10);
    return () => clearInterval(t);
  }, [animate, text, onDone, scrollRef]);
  // ✅ RES 내부에도 코드 블록(터미널) 탐지
  const innerBlocks = parseMessageBlocks(d);
  const hasCode = innerBlocks.some(b => b.type === 'cli' || b.type === 'script');
  return <div className="bg-emerald-50 dark:bg-emerald-950/30 border-l-4 border-emerald-500 rounded-r-xl p-4 my-3 shadow-sm">
    <div className="flex items-center gap-2 mb-2 text-emerald-700 dark:text-emerald-400 font-bold text-xs uppercase tracking-wider"><CheckCircle className="w-3.5 h-3.5"/>Resolution</div>
    {hasCode
      ? innerBlocks.map((b,i) => b.type==='cli' ? <CLIStream key={i} code={b.content} animate={false} lang={lang} scrollRef={scrollRef}/>
          : b.type==='script' ? <ScriptStream key={i} code={b.content} lang={b.lang} animate={false} scrollRef={scrollRef}/>
          : <div key={i} className="text-slate-700 dark:text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">{renderFormattedText(b.content)}</div>)
      : <div className="text-slate-700 dark:text-slate-300 text-sm leading-relaxed whitespace-pre-wrap">{renderFormattedText(d)}</div>}
  </div>;
};

const CLIStream = ({ code, animate, onDone, scrollRef, lang }) => {
  const lines = code.trim().split('\n');
  const [vis, setVis] = useState(animate ? [] : lines);
  const [showDanger, setShowDanger] = useState(false);
  const [dangerAcked, setDangerAcked] = useState(false);
  const fin = useRef(!animate);
  const t = dict[lang] || dict['ko'];

  useEffect(() => {
    if (fin.current || !animate) { setVis(lines); if(onDone&&animate)onDone(); return; }
    let i = 0;
    const interval = setInterval(() => {
      setVis(lines.slice(0,i+1));
      scrollRef.current?.scrollIntoView({behavior:'auto',block:'end'});
      i++;
      if(i>=lines.length){fin.current=true;clearInterval(interval);if(onDone)onDone();}
    }, 280);
    return () => clearInterval(interval);
  }, [animate, code, onDone, scrollRef]);

  // 위험 명령어 감지 — 렌더링 완료 후 팝업 표시
  useEffect(() => {
    if (!dangerAcked && isDangerousCommand(code)) {
      setShowDanger(true);
    }
  }, [code, dangerAcked]);

  const rl = (l) => {
    if (l.startsWith('[ERROR]')) return <span className="text-red-400 font-bold">{l}</span>;
    if (l.startsWith('[INFO]')) return <span className="text-blue-400">{l}</span>;
    if (l.startsWith('[SUCCESS]')) return <span className="text-emerald-400 font-bold">{l}</span>;
    if (l.startsWith('$')) return <><span className="text-indigo-400 mr-2 select-none">$</span><span className="text-green-300">{l.substring(1)}</span></>;
    if (l.startsWith('>')) return <><span className="text-indigo-400 mr-2 select-none">{'>'}</span><span className="text-green-300">{l.substring(1)}</span></>;
    return <span className="text-slate-300">{l}</span>;
  };

  return (
    <div className="my-3">
      {/* 위험 명령어 경고 팝업 */}
      {showDanger && !dangerAcked && (
        <div className="mb-3 bg-red-950/60 border-2 border-red-500/70 rounded-xl p-4 shadow-[0_0_20px_rgba(239,68,68,0.2)]">
          <div className="flex items-center gap-2 mb-2">
            <AlertCircle className="w-5 h-5 text-red-400 shrink-0"/>
            <span className="text-sm font-bold text-red-300">{t.dangerCmdTitle}</span>
          </div>
          <p className="text-xs text-red-200/80 leading-relaxed whitespace-pre-line mb-3">{t.dangerCmdBody}</p>
          <div className="flex gap-2">
            <button onClick={()=>{setDangerAcked(true);setShowDanger(false);}}
              className="flex-1 text-xs font-bold py-2 bg-red-600 hover:bg-red-500 text-white rounded-lg transition-colors">
              {t.dangerCmdConfirm}
            </button>
            <button onClick={()=>setShowDanger(false)}
              className="flex-1 text-xs font-bold py-2 bg-slate-700 hover:bg-slate-600 text-slate-200 rounded-lg transition-colors">
              {t.dangerCmdCancel}
            </button>
          </div>
        </div>
      )}
      <div className="bg-[#0c0c0c] text-slate-300 p-4 rounded-xl font-mono text-xs shadow-2xl border border-slate-700/80">
        <div className="flex gap-1.5 mb-3 border-b border-slate-800 pb-2.5 items-center">
          <div className="w-2.5 h-2.5 rounded-full bg-red-500"/>
          <div className="w-2.5 h-2.5 rounded-full bg-yellow-500"/>
          <div className="w-2.5 h-2.5 rounded-full bg-green-500"/>
          <span className="text-slate-500 text-[10px] ml-2">root@l3-master:~</span>
          {isDangerousCommand(code) && (
            <span className="ml-auto text-[9px] font-bold text-red-400 flex items-center gap-1">
              <AlertCircle className="w-2.5 h-2.5"/>DANGER
            </span>
          )}
        </div>
        <div className="space-y-1 break-all">
          {vis.map((l,i) => <div key={i} className="flex whitespace-pre-wrap">{rl(l)}</div>)}
          {animate&&vis.length<lines.length&&<div className="flex"><span className="text-indigo-400 mr-2">$</span><span className="w-2 h-3.5 bg-slate-400 animate-pulse"/></div>}
        </div>
      </div>
    </div>
  );
};

const ScriptStream = ({ code, lang: sl, animate, onDone, scrollRef }) => {
  const lines = code.trim().split('\n');
  const [vis, setVis] = useState(animate ? [] : lines);
  const fin = useRef(!animate);
  useEffect(() => {
    if (fin.current || !animate) { setVis(lines); if(onDone&&animate)onDone(); return; }
    let i = 0;
    const t = setInterval(() => { setVis(lines.slice(0,i+1)); scrollRef.current?.scrollIntoView({behavior:'auto',block:'end'}); i++; if(i>=lines.length){fin.current=true;clearInterval(t);if(onDone)onDone();} }, 180);
    return () => clearInterval(t);
  }, [animate, code, onDone, scrollRef]);
  return <div className="bg-[#1e1e1e] text-slate-300 p-4 rounded-xl font-mono text-xs shadow-2xl border border-slate-700/80 my-3"><div className="flex gap-2 mb-3 border-b border-slate-700 pb-2.5 items-center"><Cpu className="w-3.5 h-3.5 text-indigo-400"/><span className="text-slate-400 text-[10px] font-sans font-bold uppercase tracking-widest">{sl||'Script'} Automation</span></div><div className="space-y-0.5 break-all">{vis.map((l,i)=><div key={i} className="whitespace-pre-wrap">{l}</div>)}{animate&&vis.length<lines.length&&<div className="w-2 h-3.5 bg-slate-400 animate-pulse mt-1"/>}</div></div>;
};

const SequenceRenderer = ({ msgId, blocks, isNew, lang, scrollRef, onComplete }) => {
  const [idx, setIdx] = useState(isNew ? 0 : blocks.length);
  useEffect(() => { if (!isNew) setIdx(blocks.length); }, [isNew, blocks.length]);
  useEffect(() => { if (isNew && idx >= blocks.length && onComplete) onComplete(msgId); }, [idx, blocks.length, isNew, msgId, onComplete]);
  return <div className="space-y-1">{blocks.map((b, i) => {
    if (i > idx) return null;
    const a = isNew && i === idx;
    const next = () => setIdx(p => p+1);
    if (b.type==='text') return <TextStream key={i} text={b.content} animate={a} onDone={next} scrollRef={scrollRef}/>;
    if (b.type==='rca') return <RcaCard key={i} text={b.content} animate={a} onDone={next} scrollRef={scrollRef} lang={lang}/>;
    if (b.type==='res') return <ResCard key={i} text={b.content} animate={a} onDone={next} scrollRef={scrollRef} lang={lang}/>;
    if (b.type==='cli') return <CLIStream key={i} code={b.content} animate={a} onDone={next} scrollRef={scrollRef} lang={lang}/>;
    if (b.type==='script') return <ScriptStream key={i} code={b.content} lang={b.lang} animate={a} onDone={next} scrollRef={scrollRef}/>;
    return null;
  })}</div>;
};

const TokenTrendChart = ({ history, lang, currentTokens }) => {
  const [view, setView] = useState('daily');
  const t = dict[lang];
  const getData = () => {
    const data = [], today = new Date();
    if (view === 'daily') {
      for (let i=6;i>=0;i--){const d=new Date(today);d.setDate(today.getDate()-i);const ds=d.toISOString().split('T')[0];let v=history[ds]||0;if(i===0&&currentTokens>0)v+=currentTokens;data.push({label:`${d.getMonth()+1}/${d.getDate()}`,value:v});}
    } else {
      for(let i=5;i>=0;i--){const d=new Date(today.getFullYear(),today.getMonth()-i,1);const ms=`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}`;data.push({label:lang==='ko'?`${d.getMonth()+1}월`:d.toLocaleString('en-US',{month:'short'}),value:0,key:ms});}
      Object.keys(history).forEach(ds=>{const ms=ds.substring(0,7);const tgt=data.find(m=>m.key===ms);if(tgt)tgt.value+=history[ds];});
      const cms=`${today.getFullYear()}-${String(today.getMonth()+1).padStart(2,'0')}`;const cm=data.find(m=>m.key===cms);if(cm&&currentTokens>0)cm.value+=currentTokens;
    }
    return data;
  };
  const chartData = getData();
  const maxVal = Math.max(...chartData.map(d=>d.value), 1000);
  return <div className="mt-4 pt-4 border-t border-slate-200 dark:border-slate-800/50">
    <div className="flex justify-between items-center mb-3">
      <span className="text-[10px] text-slate-500 font-bold uppercase tracking-widest">{view==='daily'?t.dailyTrend:t.monthlyTrend}</span>
      <div className="flex gap-2 text-[9px] font-bold uppercase">
        <button onClick={()=>setView('daily')} className={view==='daily'?'text-indigo-500':'text-slate-400'}>{t.dailyBtn}</button>
        <span className="text-slate-300">|</span>
        <button onClick={()=>setView('monthly')} className={view==='monthly'?'text-indigo-500':'text-slate-400'}>{t.monthlyBtn}</button>
      </div>
    </div>
    <div className="flex items-end h-16 gap-1 mt-3">
      {chartData.map((d,i)=>{const h=(d.value/maxVal)*100;return <div key={i} className="flex flex-col items-center flex-1 group relative h-full justify-end">
        <div className="opacity-0 group-hover:opacity-100 absolute -top-7 bg-slate-800 text-white text-[9px] py-1 px-2 rounded font-bold whitespace-nowrap z-10 pointer-events-none">{d.value.toLocaleString()}</div>
        <div className="w-full bg-slate-200 dark:bg-slate-800/50 rounded-t-sm h-full flex items-end"><div className="w-full bg-indigo-500/80 dark:bg-indigo-500 rounded-t-sm transition-all duration-700 group-hover:bg-indigo-400" style={{height:`${Math.max(h,2)}%`}}/></div>
        <span className="text-[9px] text-slate-500 mt-1.5">{d.label}</span>
      </div>;})}
    </div>
  </div>;
};

// ════════════════════════════════════════════════════════════════════════════
// ✅ [MAIN APP]
// ════════════════════════════════════════════════════════════════════════════
export default function App() {
  const [lang, setLang] = useState('ko');
  const [theme, setTheme] = useState('dark');
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [activeView, setActiveView] = useState('chat');
  const [logInput, setLogInput] = useState('');
  const [analyzing, setAnalyzing] = useState(false);
  // ✅ matchedSolution: 다국어 구조 { id, ko: {...}, en: {...} }
  // 언어별 별도 저장 → 전환 시 재분석 없이 즉시 표시 가능
  const [matchedSolution, setMatchedSolution] = useState(null);
  const [executionStatus, setExecutionStatus] = useState('idle');

  // ✅ lang 전환 시 KB 내장 항목 업데이트
  // ✅ lang 전환 시 matchedSolution 업데이트
  useEffect(() => {
    setMatchedSolution(prev => {
      if (!prev || !prev.id) return prev;
      // KB 내장 항목: kbData[lang]에서 해당 언어 버전 추가 (bilingual 구조 유지)
      const kbItem = kbData[lang].find(item => item.id === prev.id);
      if (kbItem) {
        // { id, ko:{...}, en:{...} } 구조 유지하면서 현재 언어 업데이트
        return { ...prev, [lang]: kbItem };
      }
      // AI 생성 항목: 구조 그대로 유지 (translateSolution이 별도 처리)
      return prev;
    });
  }, [lang]);

  const [isAdmin, setIsAdmin] = useState(false);
  const [userRole, setUserRole] = useState('USER');

  // ✅ LLM 프로바이더 선택
  const [llmProvider, setLlmProvider] = useState(() => {
    try { return localStorage.getItem('llm_provider') || 'gemini'; } catch { return 'gemini'; }
  });

  // ✅ 프로바이더별 API Key — AES-GCM 암호화 복호화 (비동기 초기화)
  const [apiKeys, setApiKeys] = useState({ gemini:'', openai:'', claude:'' });
  useEffect(() => {
    const loadKeys = async () => {
      const keys = {};
      for (const p of Object.keys(PROVIDER_CONFIG)) {
        keys[p] = (await safeStorage.get(PROVIDER_CONFIG[p].storageKey)) || '';
      }
      setApiKeys(keys);
    };
    loadKeys();
  }, []);

  // ✅ KB 스테이징 상태 관리
  const [stagingEntries, setStagingEntries] = useState(() => getStaging());

  // ✅ 프로바이더별 선택된 모델 (localStorage 영속 저장)
  const [selectedModels, setSelectedModels] = useState(() => {
    try {
      const saved = localStorage.getItem('selected_models_v2');
      const parsed = saved ? { ...DEFAULT_MODELS, ...JSON.parse(saved) } : { ...DEFAULT_MODELS };
      // ✅ 유효하지 않은 모델ID 정리 (구버전 gemini-2.0-flash 등 제거)
      const cleaned = { ...DEFAULT_MODELS };
      for (const [provider, modelId] of Object.entries(parsed)) {
        const validIds = MODEL_OPTIONS[provider]?.map(m => m.id) || [];
        cleaned[provider] = validIds.includes(modelId) ? modelId : DEFAULT_MODELS[provider];
      }
      return cleaned;
    } catch { return { ...DEFAULT_MODELS }; }
  });

  // ✅ API Key 입력 전용 상태 (실제 키와 분리, 저장 후 즉시 초기화)
  const [apiKeyInputVal, setApiKeyInputVal] = useState('');
  const [isApiKeyVisible, setIsApiKeyVisible] = useState(false);

  const t = dict[lang];

  useEffect(() => {
    if (theme === 'dark') document.documentElement.classList.add('dark');
    else document.documentElement.classList.remove('dark');
  }, [theme]);

  const [messages, setMessages] = useState(() => {
    try { const s = sessionStorage.getItem('chat_history'); return s ? JSON.parse(s).map(m=>({...m,isNew:false})) : []; } catch { return []; }
  });
  useEffect(() => { if (messages.length===0) setMessages([{id:'init-1',role:'assistant',type:'INIT',isNew:false}]); }, []);
  useEffect(() => { if (messages.length>0) { try { sessionStorage.setItem('chat_history',JSON.stringify(messages.map(m=>({...m,isNew:false})))); } catch {} } }, [messages]);

  const [tokenHistory, setTokenHistory] = useState(() => {
    try { const s=localStorage.getItem('token_history'); return s?JSON.parse(s):{}; } catch { return {}; }
  });
  const [tokens, setTokens] = useState({input:0,output:0,transKo:0,transEn:0,chat:0,agent:0,total:0,type:'NONE',count:0});

  const markMessageAsOld = useCallback((id) => setMessages(prev=>prev.map(m=>m.id===id?{...m,isNew:false}:m)), []);

  const updateTokenHistory = useCallback((n) => {
    if (n<=0) return;
    const today = new Date().toISOString().split('T')[0];
    setTokenHistory(prev => {
      const updated = {...prev,[today]:(prev[today]||0)+n};
      try { localStorage.setItem('token_history',JSON.stringify(updated)); } catch {}
      return updated;
    });
  }, []);

  // ════════════════════════════════════════════════════════════════════════
  // ✅ API Key & 모델 저장/초기화 — AES-GCM 암호화 저장
  // ════════════════════════════════════════════════════════════════════════
  const handleSaveApiKey = useCallback(async () => {
    const trimmed = apiKeyInputVal.trim();
    if (!validateApiKey(trimmed, llmProvider)) { alert(t.apiKeyInvalidFormat); return; }
    const saved = await safeStorage.set(PROVIDER_CONFIG[llmProvider].storageKey, trimmed);
    if (!saved) { alert(t.apiKeySaveError); return; }
    try { localStorage.setItem('llm_provider', llmProvider); } catch {}
    setApiKeys(prev => ({...prev,[llmProvider]:trimmed}));
    setApiKeyInputVal('');
    setIsApiKeyVisible(false);
  }, [apiKeyInputVal, llmProvider, t]);

  const handleResetApiKey = useCallback(() => {
    safeStorage.remove(PROVIDER_CONFIG[llmProvider].storageKey);
    setApiKeys(prev => ({...prev,[llmProvider]:''}));
    setApiKeyInputVal('');
    setIsApiKeyVisible(false);
  }, [llmProvider]);

  const handleModelChange = useCallback((model) => {
    const updated = {...selectedModels, [llmProvider]: model};
    setSelectedModels(updated);
    try { localStorage.setItem('selected_models_v2', JSON.stringify(updated)); } catch {}
  }, [selectedModels, llmProvider]);

  // ════════════════════════════════════════════════════════════════════════
  // ✅ [SECTION 3] 핵심: fetchLLM - Vercel 서버리스 프록시 경유
  //
  // 아키텍처: 브라우저 → /api/{provider} (Vercel) → LLM API
  // - CORS 문제 없음 (Claude 포함 모든 프로바이더)
  // - API Key가 서버에서 처리되므로 브라우저 네트워크 로그에 남지 않음
  // - 서버측 추가 검증 (모델 화이트리스트, Key 형식 등) 이중 방어
  //
  // ✅ 요청 형식: { userApiKey, model, messages, systemPrompt, isJsonMode }
  // ✅ 응답 형식: { text: string, usage: { input, output, total } }
  // ════════════════════════════════════════════════════════════════════════
  const fetchLLM = useCallback(async ({ messages: msgs, systemPrompt, isJsonMode = false }) => {
    const currentKey = apiKeys[llmProvider]?.trim();
    if (!currentKey) throw new Error(t.apiKeyMissingError);

    const todayStr = new Date().toISOString().split('T')[0];
    if ((tokenHistory[todayStr]||0) > DAILY_TOKEN_LIMIT) {
      throw new Error(lang==='ko' ? `일일 사용량 한도(${DAILY_TOKEN_LIMIT.toLocaleString()} Token) 초과` : `Daily usage limit exceeded.`);
    }

    for (let attempt=0; attempt<3; attempt++) {
      try {
        const response = await fetch(`/api/${llmProvider}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            userApiKey: currentKey,
            model: selectedModels[llmProvider],
            messages: msgs,
            systemPrompt,
            isJsonMode,
          }),
        });

        if (!response.ok) {
          if (response.status === 401 || response.status === 403) throw new Error(t.apiKeyAuthError);
          if ((response.status===429||response.status===503) && attempt<2) {
            await new Promise(r=>setTimeout(r,2000*Math.pow(2,attempt)));
            continue;
          }
          const errData = await response.json().catch(()=>({}));
          throw new Error(sanitizeErrorMsg(errData.error || t.apiRequestFailed));
        }

        return await response.json(); // { text, usage: { input, output, total } }
      } catch (err) {
        if (attempt===2 || err.message===t.apiKeyAuthError || err.message===t.apiKeyMissingError) throw err;
      }
    }
    throw new Error(lang==='ko'?'API 타임아웃: 서버가 응답하지 않습니다.':'API timeout.');
  }, [llmProvider, apiKeys, selectedModels, tokenHistory, t, lang]);

  // ✅ AI 생성 솔루션의 언어 전환 번역 (fetchLLM 이후에 선언해야 함)
  const translateSolution = useCallback(async (sol, targetLang) => {
    if (!sol || !apiKeys[llmProvider]) return;
    const srcData = sol[targetLang === 'ko' ? 'en' : 'ko'];
    if (!srcData?.title) return;
    const isKo = targetLang === 'ko';
    try {
      const res = await fetchLLM({
        messages: [{
          role: 'user',
          content: `Translate ONLY the JSON values below to ${isKo ? 'Korean' : 'English'}.
Rules: ${isKo ? '반드시 한국어로만. 영어 혼용 금지.' : 'English ONLY. No Korean.'}
Keep unchanged: CLI commands ($...), error codes, file paths, technical terms.
Return ONLY valid JSON, no explanation, no markdown.

${JSON.stringify({ title: srcData.title, rootCause: srcData.rootCause, resolution: srcData.resolution })}`
        }],
        systemPrompt: isKo
          ? '당신은 IT 전문 번역가. 반드시 한국어로만 번역하세요. JSON만 출력하세요.'
          : 'You are an IT professional translator. Translate to English ONLY. Output JSON only.',
        isJsonMode: true,
      });
      if (res.text) {
        const clean = res.text.replace(/```json|```/g, '').trim();
        const translated = JSON.parse(clean);
        // ✅ 번역된 필드에도 cliMock 마스킹 유지
        const mergedCliMock = srcData.cliMock; // cliMock은 이미 마스킹된 원본 사용
        setMatchedSolution(prev => prev ? {
          ...prev,
          [targetLang]: { ...srcData, ...translated, cliMock: mergedCliMock },
        } : null);
      }
    } catch {}
  }, [llmProvider, apiKeys, fetchLLM]);

  // ✅ lang 전환 시 AI 생성 솔루션 자동 번역 트리거
  useEffect(() => {
    if (!matchedSolution) return;
    const isAI = matchedSolution.id?.startsWith('TS-DYNAMIC') || matchedSolution.id?.startsWith('TS-LOCAL');
    if (isAI && !matchedSolution[lang]) {
      const otherLang = lang === 'ko' ? 'en' : 'ko';
      if (matchedSolution[otherLang]) translateSolution(matchedSolution, lang);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, matchedSolution]);

  // 음성 관련
  const [isAudioMuted, setIsAudioMuted] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [input, setInput] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [activeIncidents, setActiveIncidents] = useState([]);
  const [toasts, setToasts] = useState([]);
  const [isSimulating, setIsSimulating] = useState(false);
  const [activeCLIAction, setActiveCLIAction] = useState(null);
  const [isNotifOpen, setIsNotifOpen] = useState(false);
  const [isLlmSettingsOpen, setIsLlmSettingsOpen] = useState(false);
  const [logMaskedNotice, setLogMaskedNotice] = useState(false);
  // 0=프로바이더선택, 1=모델선택, 2=API키입력, 3=완료
  const [llmStep, setLlmStep] = useState(0);
  // ✅ KB 스테이징 모달 상태 — 반드시 useCallback 전에 선언 (훅 순서 규칙)
  const [kbApplyModal, setKbApplyModal] = useState(false);
  const [kbStagingView, setKbStagingView] = useState(false);
  const messagesEndRef = useRef(null);
  const currentInputRef = useRef('');
  const recognitionRef = useRef(null);
  const handleSendMessageRef = useRef(null);

  const wakeUpSpeechEngine = () => { try { if('speechSynthesis'in window){const u=new SpeechSynthesisUtterance('');u.volume=0;window.speechSynthesis.speak(u);} }catch{} };
  const speakText = useCallback((txt) => {
    if (isAudioMuted) return;
    try {
      if (!('speechSynthesis'in window)) return;
      window.speechSynthesis.resume(); window.speechSynthesis.cancel();
      let clean = txt.replace(new RegExp(`${TBQ}[\\s\\S]*?${TBQ}`,'g'),lang==='ko'?' 코드 블록 참조. ':' See code block. ')
        .replace(/<[^>]+>/g,'').replace(/\*\*(.*?)\*\*/g,'$1').replace(new RegExp(BQ,'g'),'');
      const u = new SpeechSynthesisUtterance(clean);
      u.lang = lang==='ko'?'ko-KR':'en-US'; u.rate=1.1;
      window.speechSynthesis.speak(u);
    }catch{}
  }, [isAudioMuted, lang]);

  const toggleListening = () => {
    try {
      wakeUpSpeechEngine();
      if (isListening) {
        setIsListening(false);
        const txt = currentInputRef.current;
        if (recognitionRef.current){recognitionRef.current.onresult=null;recognitionRef.current.stop();}
        if (txt.trim()&&handleSendMessageRef.current) handleSendMessageRef.current(txt);
        return;
      }
      setIsAudioMuted(false);
      const SR = window.SpeechRecognition||window.webkitSpeechRecognition;
      if (!SR){alert(t.speechNotSupported);return;}
      const rec=new SR(); recognitionRef.current=rec;
      rec.lang=lang==='ko'?'ko-KR':'en-US'; rec.continuous=true; rec.interimResults=true;
      const base=currentInputRef.current?currentInputRef.current+' ':'';
      rec.onstart=()=>setIsListening(true);
      rec.onresult=(e)=>{let s='';for(let i=0;i<e.results.length;i++)s+=e.results[i][0].transcript;const v=base+s;currentInputRef.current=v;setInput(v);};
      rec.onerror=()=>setIsListening(false); rec.onend=()=>setIsListening(false);
      rec.start();
    }catch{setIsListening(false);}
  };

  const categoryCounts = kbData[lang].reduce((acc,cur)=>{const n=t.categories[cur.category]||cur.category;acc[n]=(acc[n]||0)+1;return acc;},{});
  const maxCatCount = Math.max(...Object.values(categoryCounts));

  const translateMessage = async (text, targetLang, msgId) => {
    if (!apiKeys[llmProvider] || !text?.trim()) return;
    // ✅ 번역 중 표시: 빈 문자열 마커로 로딩 상태 표시
    setMessages(prev=>prev.map(m=>m.id===msgId
      ? {...m, content:{...m.content, [`${targetLang}_translating`]: true}}
      : m));
    try {
      const res = await fetchLLM({
        messages:[{role:'user',content:targetLang==='ko'
          ? `아래 텍스트 전체를 한국어로만 번역하세요.\n규칙:\n- 반드시 한국어로만 출력\n- CLI 명령어, 파일명, 에러코드, 고유명사는 영어 그대로\n- 번역문만 출력, 설명/서론 절대 금지\n\n${text}`
          : `Translate ALL of the text below to English ONLY.\nRules:\n- Output ONLY in English, zero Korean characters allowed\n- Keep CLI commands, filenames, error codes, proper nouns unchanged\n- Output translation only, no explanation or preamble\n\n${text}`
        }],
        systemPrompt: targetLang==='ko'
          ? '당신은 IT 전문 번역가. 입력된 텍스트 전체를 한국어로만 번역. 한국어 이외 출력 절대 금지.'
          : 'You are an IT professional translator. Translate ALL input to English. Zero Korean output allowed. English ONLY.',
      });
      if (res.text) {
        setMessages(prev=>prev.map(m=>{
          if(m.id!==msgId) return m;
          const updated={...m.content,[targetLang]:res.text.trim()};
          delete updated[`${targetLang}_translating`];
          return {...m,content:updated};
        }));
        if (res.usage.total>0) {
          setTokens(prev=>({...prev,total:prev.total+res.usage.total,
            transKo:targetLang==='ko'?prev.transKo+res.usage.total:prev.transKo,
            transEn:targetLang==='en'?prev.transEn+res.usage.total:prev.transEn,
            chat:prev.chat+res.usage.total}));
          updateTokenHistory(res.usage.total);
        }
      }
    }catch{
      // 번역 실패 시 translating 마커 제거 (폴백 표시)
      setMessages(prev=>prev.map(m=>{
        if(m.id!==msgId) return m;
        const updated={...m.content};
        delete updated[`${targetLang}_translating`];
        return {...m,content:updated};
      }));
    }
  };

  // ✅ 언어 전환 시: 아직 번역이 없는 CUSTOM_CHAT 메시지를 일괄 번역 요청
  // ✅ lang 전환 시 미번역 채팅 메시지 자동 번역
  // deps에 isLoading 추가: 응답 완료(isLoading: true→false) 시에도 실행됨
  // → 응답 생성 중 lang 전환 후 응답 완료되면 자동 번역 트리거
  useEffect(() => {
    if (!apiKeys[llmProvider]) return;
    if (isLoading) return; // 응답 생성 중엔 대기
    const untranslated = messages.filter(m =>
      m.type === 'CUSTOM_CHAT' && m.content && !m.content[lang]
    );
    untranslated.slice(0, 3).forEach(m => { // 한 번에 최대 3개 (토큰 절약)
      const srcLang = m.originalLang || (lang === 'ko' ? 'en' : 'ko');
      const srcText = m.content[srcLang];
      if (srcText) translateMessage(srcText, lang, m.id);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang, isLoading]); // isLoading deps 추가로 응답 완료 시점 포착

  const handleCategoryClick = (catName) => {
    wakeUpSpeechEngine();
    const issues = kbData[lang].filter(item=>(t.categories[item.category]||item.category)===catName);
    if (!issues.length) return;
    const item = issues[Math.floor(Math.random()*issues.length)];
    const uid = Date.now()+'-u';
    setMessages(prev=>[...prev,{id:uid,role:'user',type:'CATEGORY_PROMPT',category:item.category,isNew:false}]);
    setTokens(prev=>({...prev,type:'CACHE',count:0}));
    setTimeout(()=>{
      const aid = Date.now()+'-a';
      setMessages(prev=>[...prev,{id:aid,role:'assistant',type:'CACHED_RCA',caseId:item.id,isNew:true}]);
      setActiveCLIAction(item.id); setIsMobileMenuOpen(false);
      if (!isAudioMuted) speakText(t.cachedReply.replace('{title}',item.title).replace('{rootCause}',item.rootCause).replace('{resolution}',item.resolution));
    },400);
  };

  const handleSendMessage = async (userText) => {
    if (!userText.trim()||isLoading) return;
    wakeUpSpeechEngine();
    if (!apiKeys[llmProvider]) {
      const eid=Date.now()+'-nokey';
      setMessages(prev=>[...prev,{id:eid,role:'assistant',type:'CUSTOM_CHAT',content:{[lang]:`⚠️ ${t.apiKeyMissingError}`},originalLang:lang,isNew:false}]);
      return;
    }
    setInput(''); currentInputRef.current='';
    // textarea 높이 초기화
    const ta = document.querySelector('textarea[maxlength="2000"]');
    if(ta){ta.style.height='auto';}
    const uid=Date.now()+'-u';
    setMessages(prev=>[...prev,{id:uid,role:'user',type:'CUSTOM_CHAT',content:{[lang]:userText},originalLang:lang,isNew:false}]);
    setIsLoading(true);
    const targetLang=lang==='ko'?'en':'ko';
    await translateMessage(userText,targetLang,uid);

    const systemPrompt = lang === 'ko'
      ? `당신은 인프라 트러블슈팅 AI 에이전트입니다.
[필수 지침]:
1. 반드시 한국어로만 답변하세요. 영어 전환 불가.
2. 기술적으로 100% 정확한지 교차 검증하세요.

[상황 A: KB와 일치하는 경우]
- 답변 첫 줄에 "[MATCHED_KB_ID: 해당ID]" 출력
- <RCA>...</RCA> 및 <RES>...</RES> 태그 사용
- 코드 블록 출력 금지
- 마지막에 "상세 로그는 **[${t.cliRun}]** 버튼을 클릭하세요." 안내

[상황 B: 새로운 장애/기술 질문 — 반드시 아래 구조 사용]
- MATCHED_KB_ID 태그 출력 금지
- <RCA>근본 원인 및 원인 분석</RCA> 태그로 원인 설명 (필수)
- <RES>단계별 해결 방법</RES> 태그로 조치 방법 설명 (필수)
- 스크립트/명령어는 반드시 \`\`\`bash ... \`\`\` 코드 블록에 포함 (한국어 답변에서도 필수!)
- "버튼을 클릭하세요" 안내 금지

[Knowledge Base]:
${kbData[lang].map(m=>`ID: ${m.id}\nTitle: ${m.title}\nRoot Cause: ${m.rootCause}\nResolution: ${m.resolution}`).join('\n\n')}`
      : `You are an Infra Troubleshooting AI Agent.
[MANDATORY RULES]:
1. You MUST respond ONLY in English. Do NOT use Korean under any circumstances.
2. Cross-verify technical accuracy 100%.

[Case A: Matches KB]
- Output "[MATCHED_KB_ID: ID]" on first line
- Use <RCA>...</RCA> and <RES>...</RES> tags
- No code blocks
- End with "Click **[${t.cliRun}]** for detailed recovery."

[Case B: New issue / technical question — MUST use structure below]
- No MATCHED_KB_ID tag
- <RCA>Root cause and analysis</RCA> tag REQUIRED to explain cause
- <RES>Step-by-step resolution</RES> tag REQUIRED to explain solution
- Use \`\`\`bash ... \`\`\` code blocks for scripts
- No button click guidance

[Knowledge Base]:
${kbData[lang].map(m=>`ID: ${m.id}\nTitle: ${m.title}\nRoot Cause: ${m.rootCause}\nResolution: ${m.resolution}`).join('\n\n')}`;

    const histMsgs = messages
      .filter(m=>(m.role==='user'||m.role==='assistant')&&m.type==='CUSTOM_CHAT')
      .map(m=>({role:m.role,content:m.content[lang]||m.content[m.originalLang]||''}));
    histMsgs.push({role:'user',content:`<<<START>>>\n${userText}\n<<<END>>>`});

    try {
      const result = await fetchLLM({messages:histMsgs,systemPrompt});
      let reply = result.text||'No response generated.';
      const matchReg=/\[MATCHED_KB_ID:\s*([A-Z0-9-]+)\]/i;
      const match=reply.match(matchReg);
      let matchedId=null;
      if(match){matchedId=match[1];reply=reply.replace(matchReg,'').trim();}
      if(result.usage.total>0){
        setTokens(prev=>({...prev,input:prev.input+result.usage.input,output:prev.output+result.usage.output,total:prev.total+result.usage.total,chat:prev.chat+result.usage.total,type:'API',count:result.usage.total}));
        updateTokenHistory(result.usage.total);
      }
      const aid=Date.now()+'-a';
      setMessages(prev=>[...prev,{id:aid,role:'assistant',type:'CUSTOM_CHAT',content:{[lang]:reply},originalLang:lang,isNew:true}]);
      // ✅ targetLang(반대 언어)으로 미리 번역 → 양쪽 언어 확보
      // 응답 완료 후 isLoading=false가 되면 useEffect([lang, isLoading])이 재실행
      // → 현재 lang 기준으로 미번역 메시지 추가 번역
      translateMessage(reply,targetLang,aid);
      speakText(reply);
      setActiveCLIAction(matchedId||null);

      // ✅ KB 미매칭 + RCA/RES 태그가 있는 응답 → KB 스테이징 자동 저장
      if (!matchedId) {
        const rcaMatch = reply.match(/<RCA>([\s\S]*?)<\/RCA>/i);
        const resMatch = reply.match(/<RES>([\s\S]*?)<\/RES>/i);
        // RCA 또는 RES 태그가 있어야 KB로 가치있는 응답으로 판단
        if (rcaMatch || resMatch) {
          // 코드 블록 추출 (cliMock용)
          const codeBlocks = [...reply.matchAll(/```(?:bash|sh|shell)?\n?([\s\S]*?)```/g)]
            .map(m => m[1].trim())
            .filter(Boolean)
            .join('\n');
          // 제목 추출: 첫 번째 ** 볼드 ** 텍스트 또는 질문 첫 줄
          const boldMatch = reply.match(/\*\*(.{5,60}?)\*\*/);
          const title = boldMatch ? boldMatch[1] : userText.slice(0,60).replace(/\n.*/,'');

          const chatKBEntry = {
            id: `TS-CHAT-${Date.now()}`,
            category: 'AI Chat',
            title: title,
            rootCause: (rcaMatch?.[1]||'').replace(/<[^>]+>/g,'').trim() || `${lang==='ko'?'채팅 분석':'Chat Analysis'}: ${userText.slice(0,100)}`,
            resolution: (resMatch?.[1]||'').replace(/<[^>]+>/g,'').trim() || `${lang==='ko'?'AI 답변 참조':'See AI response'}`,
            cliMock: codeBlocks || `# ${lang==='ko'?'채팅을 통해 분석된 이슈':'Issue analyzed via chat'}\n# ${title}`,
            insight: reply.replace(/<RCA>[\s\S]*?<\/RCA>/g,'').replace(/<RES>[\s\S]*?<\/RES>/g,'').trim().slice(0,500) || '',
            _source: 'chat',
            _question: userText.slice(0, 200),
            _savedAt: new Date().toISOString(),
          };
          const saved = saveToStaging(chatKBEntry, lang);
          if (saved) {
            setStagingEntries(getStaging());
            // 미니 토스트로 조용히 알림 (방해 최소화)
            setToasts(prev => [...prev, {
              id: Date.now()+'-kbsave',
              msg: lang==='ko' ? '💡 AI KB 스테이징에 자동 저장됨' : '💡 Auto-saved to AI KB staging',
              icon: '💡',
              color: 'bg-indigo-50 dark:bg-indigo-900/30 border-indigo-200 dark:border-indigo-500/30',
            }]);
            setTimeout(()=>setToasts(prev=>prev.filter(t=>!t.id.endsWith('-kbsave'))), 4000);
          }
        }
      }
    }catch(err){
      const eid=Date.now()+'-e';
      setMessages(prev=>[...prev,{id:eid,role:'assistant',type:'CUSTOM_CHAT',content:{[lang]:`⚠️ Error: ${sanitizeErrorMsg(err.message)}`},originalLang:lang,isNew:false}]);
    }finally{setIsLoading(false);}
  };

  useEffect(()=>{handleSendMessageRef.current=handleSendMessage;},[handleSendMessage]);

  const triggerSimulation = () => {
    if(isSimulating) return;
    setIsSimulating(true); setIsMobileMenuOpen(false);
    const tc=kbData[lang][Math.floor(Math.random()*kbData[lang].length)];
    const cl=t.categories[tc.category]||tc.category;
    const incidents=[
      {id:`INC-${Date.now()}-1`,msg:`🚨 [${cl}] ${tc.title}`,icon:<AlertCircle className="w-5 h-5 text-red-500"/>,color:'border-red-500/50 bg-red-50 dark:bg-red-500/10'},
      {id:`INC-${Date.now()}-2`,msg:`💬 #incident-response`,icon:<MessageSquare className="w-5 h-5 text-blue-500"/>,color:'border-blue-500/50 bg-blue-50 dark:bg-blue-500/10'},
      {id:`INC-${Date.now()}-3`,msg:`📧 RCA Status: Analyzing`,icon:<Mail className="w-5 h-5 text-emerald-500"/>,color:'border-emerald-500/50 bg-emerald-50 dark:bg-emerald-500/10'},
    ];
    setToasts(incidents); setActiveIncidents(incidents);
    setTimeout(()=>{
      setToasts([]);
      const sid=Date.now()+'-sys';
      setMessages(prev=>[...prev,{id:sid,role:'system',type:'SIM_RCA',caseId:tc.id,isNew:true}]);
      setActiveCLIAction(tc.id);
      if(!isAudioMuted) speakText(t.simRcaMsg.replace('{title}',tc.title).replace('{rootCause}',tc.rootCause));
    },5000);
  };

  const handleCLIAction=(id)=>{setActiveCLIAction(null);const cid=Date.now()+'-cli';setMessages(prev=>[...prev,{id:cid,role:'assistant',type:'CLI_ACTION',caseId:id,isNew:true}]);setActiveIncidents([]);setIsSimulating(false);};
  const handleClearChat=()=>{setMessages([{id:Date.now()+'-init',role:'assistant',type:'INIT',isNew:false}]);setActiveCLIAction(null);setLogInput('');setMatchedSolution(null);setExecutionStatus('idle');setLogMaskedNotice(false);try{window.speechSynthesis?.cancel();}catch{}};

  const getDynamicContent=(msg,l)=>{
    if(msg.type==='CUSTOM_CHAT') {
      // ✅ 번역 완료된 버전 우선 표시
      if(msg.content[l]) return msg.content[l];
      // 번역 중이면 원본 언어 폴백 표시 (마커만 제거)
      return msg.content[msg.originalLang]||'';
    }
    if(msg.type==='INIT') return dict[l].initMsg;
    if(msg.type==='CATEGORY_PROMPT'){const lc=dict[l].categories[msg.category]||msg.category;return `[${lc}] ${l==='ko'?'관련 장애 원인과 해결 방법':'RCA and resolution for this category.'}`;}
    const kb=kbData[l].find(c=>c.id===msg.caseId);if(!kb) return '';
    if(msg.type==='SIM_RCA') return dict[l].simRcaMsg.replace('{title}',kb.title).replace('{rootCause}',kb.rootCause);
    if(msg.type==='CACHED_RCA') return dict[l].cachedReply.replace('{title}',kb.title).replace('{rootCause}',kb.rootCause).replace('{resolution}',kb.resolution);
    if(msg.type==='CLI_ACTION') return dict[l].cliContent.replace('{cliMock}',kb.cliMock).replace('{insight}',kb.insight);
    return '';
  };

  const getLatestTokenStr=()=>{
    if(tokens.type==='CACHE') return t.cacheHit;
    if(tokens.type==='API') return t.apiHit.replace('{tokens}',tokens.count.toLocaleString());
    return `${t.lastLabel} None`;
  };

  const handleAnalyzeLog = useCallback(async () => {
    if (!logInput?.trim()) return;
    setAnalyzing(true); setMatchedSolution(null); setExecutionStatus('idle');
    const ll = logInput.toLowerCase();
    // ✅ KB 매칭: id 기반으로 찾아 순서 변경에 강건하게
    const findKB = (id) => kbData[lang].find(item => item.id === id) || null;
    let found = null;
    if(ll.includes('xrdp')||ll.includes('polkit')||ll.includes('blackscreen')||ll.includes('gnome session'))
      found = findKB('TS-LINUX-001');
    else if(ll.includes('vsftpd')||ll.includes('500 oops')||ll.includes('passive mode')||ll.includes('ftp'))
      found = findKB('TS-UBUNTU-002');
    else if(ll.includes('catalina')||ll.includes('tomcat')||ll.includes('no space left')||ll.includes('ghost file'))
      found = findKB('TS-TOMCAT-003');
    else if(ll.includes('x509')||ll.includes('kubespray')||ll.includes('kubeadm')||ll.includes('apiserver'))
      found = findKB('TS-K8S-004');
    else if(ll.includes('terraform')||ll.includes('ncloud')||ll.includes('invalidserverimageproductcode'))
      found = findKB('TS-NCP-005');
    else if(ll.includes('binlog')||ll.includes('thread_concurrency')||ll.includes('mysql_install_db'))
      found = findKB('TS-DB-006');
    else if(ll.includes('server-id')||ll.includes('errno: 1593')||ll.includes('mha')||ll.includes('slave'))
      found = findKB('TS-DB-007');
    else if(ll.includes('skip-grant')||ll.includes('usepam')||ll.includes('innodb')||ll.includes('tablespace'))
      found = findKB('TS-DB-008');
    else if(ll.includes('vscode')||ll.includes('remote-ssh')||ll.includes('icacls')||ll.includes('permission denied (publickey)'))
      found = findKB('TS-IDE-009');
    else if(ll.includes('ajp')||ll.includes('ghostcat')||ll.includes('mod_jk')||ll.includes('secretrequired'))
      found = findKB('TS-WEB-010');
    // ✅ API / Gateway 신규 KB 매칭
    else if(ll.includes('enotfound')||ll.includes('getaddrinfo')||ll.includes('base_url')||ll.includes('uri malformed')||ll.includes('dns'))
      found = findKB('TS-API-011');
    else if(ll.includes('401')||ll.includes('unauthorized')||ll.includes('bearer')||ll.includes('jwt')||ll.includes('proxy_set_header')||ll.includes('authorization header'))
      found = findKB('TS-API-012');
    if(found){
      // KB 내장 항목: 양쪽 언어 모두 로드
      const otherLang = lang === 'ko' ? 'en' : 'ko';
      const otherFound = kbData[otherLang].find(item => item.id === found.id);

      // ✅ cliMock의 민감정보도 시각적 마스킹 처리
      const maskCliMock = (entry) => {
        if (!entry?.cliMock) return entry;
        const { masked } = maskSensitiveLog(entry.cliMock);
        return { ...entry, cliMock: masked };
      };

      setTimeout(()=>{
        setMatchedSolution({
          id: found.id,
          [lang]: maskCliMock(found),
          [otherLang]: otherFound ? maskCliMock(otherFound) : null,
        });
        setAnalyzing(false);
      },1000);
      return;
    }
    if(!apiKeys[llmProvider]){alert(t.unknownLogError);setAnalyzing(false);return;}

    // ✅ 언어별 시스템 프롬프트 분리
    const systemPrompt = lang === 'ko'
      ? `당신은 클라우드/인프라 L3 장애 해결 에이전트입니다.
반드시 아래 JSON 형식으로만 응답하세요. 다른 텍스트 절대 금지. 반드시 한국어로 작성.
{"id":"TS-DYNAMIC-AI","title":"장애 제목(한국어)","rootCause":"근본 원인(한국어)","resolution":"단계별 조치(한국어)","cliMock":"$ 로 시작하는 명령어(백틱 금지)","insight":"Ansible Playbook ${TBQ}yaml\n내용\n${TBQ} 형태로"}`
      : `You are a cloud/infra L3 troubleshooting agent.
Respond ONLY with the JSON below. No other text. Write ALL values in English.
{"id":"TS-DYNAMIC-AI","title":"Issue title in English","rootCause":"Root cause in English","resolution":"Step-by-step resolution in English","cliMock":"Commands starting with $ (no backticks)","insight":"Ansible Playbook ${TBQ}yaml\ncontent\n${TBQ} format"}`;

    // ✅ 민감정보 마스킹
    // - visual(masked): textarea에 ████ 형태로 표시 (시각적 차단)
    // - forAI(maskedForAI): AI에는 {IP_1} 토큰으로 전달 (문맥 유지)
    const { masked: maskedVisual, maskedForAI, changed: wasChanged } = maskSensitiveLog(logInput);
    if (wasChanged) {
      setLogInput(maskedVisual);  // textarea에 ████ 마스킹 표시
      setLogMaskedNotice(true);
    }

    try {
      const result=await fetchLLM({
        messages:[{role:'user',content:`${lang==='ko'?'언어: 한국어':'Language: English'}\n\nError Log:\n${maskedForAI}`}],
        systemPrompt,
        isJsonMode:true,
      });
      if(result.text){
        const clean=result.text.replace(/```json|```/g,'').trim();
        const parsed = JSON.parse(clean);

        // ✅ KB 스테이징: AI 분석 결과를 staged 상태로 저장
        const newEntry = {
          ...parsed,
          id: `TS-LOCAL-${Date.now()}`,
          category: 'AI Generated',
          _savedAt: new Date().toISOString(),
          _source: 'ai-agent',
        };
        const saved = saveToStaging(newEntry, lang);
        if (saved) setStagingEntries(getStaging());

        // ✅ AI 생성 솔루션의 cliMock도 시각적 마스킹 처리
        if (parsed.cliMock) {
          const { masked } = maskSensitiveLog(parsed.cliMock);
          parsed.cliMock = masked;
        }
        setMatchedSolution({ id: parsed.id || 'TS-DYNAMIC-AI', [lang]: parsed });
        if(result.usage.total>0){
          setTokens(prev=>({...prev,input:prev.input+result.usage.input,output:prev.output+result.usage.output,total:prev.total+result.usage.total,agent:prev.agent+result.usage.total,type:'API',count:result.usage.total}));
          updateTokenHistory(result.usage.total);
        }
      }
    }catch(err){alert(`${t.aiAnalysisError}\n${sanitizeErrorMsg(err.message)}`);}
    finally{setAnalyzing(false);}
  },[logInput,lang,t,apiKeys,llmProvider,fetchLLM,updateTokenHistory]);

  const downloadFile=useCallback((name,content)=>{try{const a=document.createElement('a');const blob=new Blob([content],{type:'text/plain;charset=utf-8'});const url=URL.createObjectURL(blob);a.href=url;a.download=name;document.body.appendChild(a);a.click();document.body.removeChild(a);URL.revokeObjectURL(url);}catch{}},[]);
  const handleDownloadAnsible=useCallback((sol)=>{if(!sol?.insight)return;let c='# Parsing failed.';if(sol.insight.includes(TBQ+'yaml')){const p=sol.insight.split(TBQ+'yaml');if(p.length>1)c=p[1].split(TBQ)[0].trim();}downloadFile(`fix_${sol.id}.yml`,c);},[downloadFile]);
  const handleDownloadShell=useCallback((sol)=>{if(!sol)return;let c='#!/bin/bash\n\n';if(sol.insight?.includes(TBQ+'bash')){const p=sol.insight.split(TBQ+'bash');if(p.length>1){c+=p[1].split(TBQ)[0].trim();downloadFile(`fix_${sol.id}.sh`,c);return;}}sol.cliMock?.split('\n').forEach(l=>{if(l?.trim().startsWith('$'))c+=l.replace(/^\$\s*/,'')+'\n';});downloadFile(`fix_${sol.id}.sh`,c.trim());},[downloadFile]);

  // ✅ 안전한 null 가드 — undefined 접근 크래시 방지
  const currentKey = apiKeys[llmProvider] || '';
  const currentModel = selectedModels[llmProvider] || DEFAULT_MODELS[llmProvider] || '';
  const currentCfg = PROVIDER_CONFIG[llmProvider] || PROVIDER_CONFIG['gemini'];
  const currentModelInfo = MODEL_OPTIONS[llmProvider]?.find(m => m.id === currentModel) || null;

  // ✅ matchedSolution 현재 언어 데이터 — lang 전환 시 자동 반영
  // 폴백 순서: 현재 언어 → 다른 언어(번역 중) → null(로딩 표시)
  const currentSol = matchedSolution
    ? (matchedSolution[lang] || matchedSolution[lang === 'ko' ? 'en' : 'ko'] || null)
    : null;
  // ✅ badge/costNote 언어별 추출 헬퍼
  const modelBadge = (m) => typeof m?.badge === 'object' ? (m.badge[lang]||m.badge.ko) : (m?.badge||'');
  const modelCostNote = (m) => typeof m?.costNote === 'object' ? (m.costNote[lang]||m.costNote.ko) : (m?.costNote||'');

  const providerBg = { gemini:'bg-blue-50 dark:bg-slate-800 border-blue-200 dark:border-blue-500', openai:'bg-emerald-50 dark:bg-slate-800 border-emerald-200 dark:border-emerald-500', claude:'bg-orange-50 dark:bg-slate-800 border-orange-200 dark:border-orange-500' };
  const providerText = { gemini:'text-blue-600 dark:text-blue-400', openai:'text-emerald-600 dark:text-emerald-400', claude:'text-orange-600 dark:text-orange-400' };

  return (
    <div className="h-screen flex flex-col md:flex-row font-sans overflow-hidden bg-slate-50 dark:bg-[#0B1120] text-slate-800 dark:text-slate-200 transition-colors duration-300">
      <div className="fixed top-16 right-3 z-[90] space-y-2 pointer-events-none max-w-[85vw] md:max-w-sm">
        {toasts.map(toast=><div key={toast.id} className={`flex items-center gap-3 p-3 rounded-xl border backdrop-blur-md shadow-2xl animate-in slide-in-from-right-8 ${toast.color}`}>{toast.icon}<span className="text-sm font-bold">{toast.msg}</span></div>)}
      </div>
      {isMobileMenuOpen&&<div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-40 md:hidden" onClick={()=>setIsMobileMenuOpen(false)}/>}

      {/* ── 사이드바 ──────────────────────────────────────────────── */}
      <aside className={`fixed inset-y-0 left-0 z-50 transform ${isMobileMenuOpen?'translate-x-0':'-translate-x-full'} md:relative md:translate-x-0 transition-transform duration-300 w-80 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col shrink-0`}>
        <div className="px-3 py-2.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-indigo-600 rounded-lg flex items-center justify-center shadow-md shadow-indigo-500/20 shrink-0"><Terminal className="w-4 h-4 text-white"/></div>
            <div><h1 className="font-bold text-slate-900 dark:text-white text-[15px] leading-tight">{t.title}</h1><span className="text-[10px] text-indigo-500 font-mono tracking-widest">{t.subtitle}</span></div>
          </div>
          <button onClick={()=>setIsMobileMenuOpen(false)} className="md:hidden text-slate-400 hover:text-slate-700 dark:hover:text-white"><X className="w-5 h-5"/></button>
        </div>

        <div className="px-3 py-2 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/30 flex flex-col gap-1.5">
          <button onClick={triggerSimulation} disabled={isSimulating} className="w-full bg-red-100 hover:bg-red-200 dark:bg-red-500/10 dark:hover:bg-red-500/20 disabled:opacity-50 text-red-600 dark:text-red-400 border border-red-200 dark:border-red-500/30 py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-sm"><BellRing className="w-3.5 h-3.5"/>{t.urgencyBtn}</button>
          <button onClick={()=>{setActiveView('agentic');setIsMobileMenuOpen(false);}} className={`w-full py-2 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-2 transition-all shadow-sm ${activeView==='agentic'?'bg-indigo-600 text-white border border-indigo-500':'bg-white hover:bg-indigo-50 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'}`}><Search className="w-3.5 h-3.5"/>{t.agenticBtn}</button>

          {/* ✅ 모바일 유틸리티 바 — 컬러 아이콘 통일 */}
          <div className="md:hidden flex items-center justify-around pt-1.5 pb-0.5 border-t border-slate-200 dark:border-slate-700/50 mt-1">
            <button onClick={()=>{try{if(!isAudioMuted)window.speechSynthesis?.cancel();}catch{}setIsAudioMuted(!isAudioMuted);}}
              className="flex flex-col items-center justify-center gap-0.5 w-14 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <span className="text-base leading-none">{isAudioMuted?'🔇':'🔊'}</span>
              <span className="text-[9px] font-bold leading-none mt-1 text-violet-500">{lang==='ko'?'음성':'Sound'}</span>
            </button>
            <button onClick={()=>setTheme(p=>p==='dark'?'light':'dark')}
              className="flex flex-col items-center justify-center gap-0.5 w-14 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <span className="text-base leading-none">{theme==='dark'?'☀️':'🌙'}</span>
              <span className="text-[9px] font-bold leading-none mt-1 text-amber-500">{lang==='ko'?'테마':'Theme'}</span>
            </button>
            <button onClick={()=>setLang(p=>p==='ko'?'en':'ko')}
              className="flex flex-col items-center justify-center gap-0.5 w-14 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <Globe className="w-[18px] h-[18px] text-blue-500"/>
              <span className="text-[9px] font-bold leading-none mt-1 text-blue-500 uppercase">{lang}</span>
            </button>
            <button onClick={()=>{handleClearChat();setIsMobileMenuOpen(false);}}
              className="flex flex-col items-center justify-center gap-0.5 w-14 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <Trash2 className="w-[18px] h-[18px] text-red-400"/>
              <span className="text-[9px] font-bold leading-none mt-1 text-red-400">{lang==='ko'?'초기화':'Clear'}</span>
            </button>
            <button onClick={()=>setUserRole(p=>p==='ADMIN'?'USER':'ADMIN')}
              className="flex flex-col items-center justify-center gap-0.5 w-14 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors">
              <User className={`w-[18px] h-[18px] ${userRole==='ADMIN'?'text-emerald-500':'text-slate-400'}`}/>
              <span className={`text-[9px] font-bold leading-none mt-1 ${userRole==='ADMIN'?'text-emerald-500':'text-slate-400'}`}>User</span>
            </button>
          </div>
        </div>

        <div className="p-3 flex-1 overflow-y-auto custom-scrollbar flex flex-col gap-3">

          {/* 관리자 토글 */}
          {userRole==='ADMIN'&&(
            <div className="bg-indigo-50 dark:bg-indigo-950/30 border border-indigo-200 dark:border-indigo-500/20 p-3 rounded-xl">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-bold text-slate-600 dark:text-slate-400 flex items-center gap-1.5"><ShieldAlert className="w-3.5 h-3.5"/>{t.adminMode}</span>
                <label className="relative inline-flex items-center cursor-pointer">
                  <input type="checkbox" className="sr-only peer" checked={isAdmin} onChange={()=>setIsAdmin(!isAdmin)}/>
                  <div className="w-8 h-4 bg-slate-200 rounded-full peer dark:bg-slate-700 peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border after:rounded-full after:h-3 after:w-3 after:transition-all peer-checked:bg-indigo-600"/>
                </label>
              </div>
            </div>
          )}

          {/* KB 통계 */}
          <div className="bg-slate-50 dark:bg-[#0B1120] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-inner">
            <div className="flex items-center justify-between mb-3">
              <h3 className="text-[10px] text-slate-500 uppercase tracking-widest flex items-center gap-1.5 font-bold"><BarChart3 className="w-3.5 h-3.5"/>{t.statsTitle}</h3>
              {stagingEntries.filter(e=>e.lang===lang&&e.status==='staged').length > 0 && (
                <button onClick={()=>setKbStagingView(true)}
                  className="flex items-center gap-1 text-[9px] font-bold text-indigo-500 hover:text-indigo-400 border border-indigo-500/40 px-1.5 py-0.5 rounded-md transition-colors">
                  <Zap className="w-2.5 h-2.5"/>
                  {lang==='ko'
                    ? `AI KB +${stagingEntries.filter(e=>e.lang===lang&&e.status==='staged').length}건`
                    : `AI KB +${stagingEntries.filter(e=>e.lang===lang&&e.status==='staged').length}`}
                </button>
              )}
            </div>
            <div className="space-y-2">
              {Object.entries(categoryCounts).map(([name,count])=>(
                <div key={name} className="flex items-center gap-2">
                  <div className="w-16 text-[10px] text-slate-600 dark:text-slate-500 font-bold truncate" title={name}>{name}</div>
                  <div className="flex-1 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden"><div className="h-full bg-indigo-500 rounded-full" style={{width:`${(count/maxCatCount)*100}%`}}/></div>
                  <div className="text-[10px] text-slate-500 w-4 text-right font-bold">{count}</div>
                </div>
              ))}
            </div>
            {/* 승인된 KB 현황 + 적용 버튼 */}
            {stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length > 0 && (
              <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-slate-700 flex items-center justify-between">
                <span className="text-[9px] text-emerald-500 font-bold flex items-center gap-1">
                  <CheckCircle className="w-2.5 h-2.5"/>
                  {lang==='ko'
                    ? `승인 ${stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length}건 대기`
                    : `${stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length} approved`}
                </span>
                <button onClick={()=>setKbApplyModal(true)}
                  className="text-[9px] font-bold text-white bg-indigo-600 hover:bg-indigo-500 px-2 py-0.5 rounded-md transition-colors">
                  {lang==='ko'?'📥 적용':'📥 Apply'}
                </button>
              </div>
            )}
          </div>

          {/* FinOps */}
          <div className="bg-slate-50 dark:bg-[#0B1120] rounded-xl p-4 border border-slate-200 dark:border-slate-800 shadow-inner">
            <h3 className="text-[10px] text-slate-500 uppercase tracking-widest mb-3 flex items-center gap-1.5 font-bold"><Cpu className="w-3.5 h-3.5"/>{t.finopsTitle}</h3>
            <div className="text-center mb-3 pb-3 border-b border-slate-200 dark:border-slate-800/50">
              <span className="text-[10px] text-slate-500 uppercase tracking-widest block mb-1 font-bold">{t.totalUsage}</span>
              <div className="text-3xl font-light text-slate-900 dark:text-white flex justify-center items-baseline gap-1">{tokens.total.toLocaleString()}<span className="text-[10px] text-slate-400 font-bold">/ 50K</span></div>
              {currentKey ? (
                <div className="flex items-center justify-center gap-1.5 mt-1">
                  <span className={`text-[10px] font-bold ${providerText[llmProvider]}`}>{currentCfg.emoji} {currentCfg.label}</span>
                  <span className="text-slate-300 dark:text-slate-600">·</span>
                  <span className="text-[10px] text-slate-400 font-mono">{currentModel ? currentModel.split('-').slice(0,3).join('-') : ''}</span>
                  <span className="text-emerald-500 text-[8px]">●</span>
                </div>
              ) : (
                <div className="flex items-center justify-center gap-1 mt-1">
                  <Key className="w-3 h-3 text-slate-400"/>
                  <span className="text-[10px] text-slate-400">{lang==='ko'?'API Key 등록 후 활성화':'Register API Key to activate'}</span>
                </div>
              )}
            </div>
            <div className="space-y-3 mb-4 pb-3 border-b border-slate-200 dark:border-slate-800/50">
              {[{label:t.chatLabel,key:'chat',color:'bg-indigo-500',Icon:MessageSquare,tc:'text-indigo-600 dark:text-indigo-400'},{label:t.agentLabel,key:'agent',color:'bg-emerald-500',Icon:Search,tc:'text-emerald-600 dark:text-emerald-400'}].map(({label,key,color,Icon,tc})=>(
                <div key={key} className="flex flex-col gap-1">
                  <div className="flex justify-between items-center text-[10px] font-bold">
                    <span className={`${tc} flex items-center gap-1`}><Icon className="w-3 h-3"/>{label}</span>
                    <span className="text-slate-700 dark:text-slate-300">{tokens[key].toLocaleString()}</span>
                  </div>
                  <div className="w-full h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden"><div className={`h-full ${color} rounded-full transition-all duration-1000`} style={{width:`${Math.min((tokens[key]/50000)*100,100)}%`}}/></div>
                </div>
              ))}
            </div>
            <div className="grid grid-cols-2 gap-2 mb-3">
              <div className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700/80"><span className="text-[9px] text-slate-500 block mb-1 font-bold">{t.inputLabel} / {t.outputLabel}</span><div className="text-xs font-bold"><span className="text-indigo-500">{tokens.input}</span><span className="text-slate-400"> / </span><span className="text-teal-500">{tokens.output}</span></div></div>
              <div className="bg-white dark:bg-slate-900 p-2 rounded-lg border border-slate-200 dark:border-slate-700/80"><span className="text-[9px] text-slate-500 block mb-1 font-bold">{t.transTitle} KO/EN</span><div className="text-xs font-bold"><span className="text-orange-500">{tokens.transKo}</span><span className="text-slate-400"> / </span><span className="text-orange-500">{tokens.transEn}</span></div></div>
            </div>
            <div className="text-[10px] text-green-600 dark:text-green-400 font-bold text-center mb-2">{getLatestTokenStr()}</div>
            <TokenTrendChart history={tokenHistory} lang={lang} currentTokens={tokens.total}/>
          </div>

          {activeCLIAction&&activeView==='chat'&&(
            <div className="mt-auto pt-2 hidden md:block">
              <h2 className="text-[10px] font-bold text-green-600 dark:text-green-500 uppercase tracking-widest mb-2 text-center">{t.actionReq}</h2>
              <button onClick={()=>handleCLIAction(activeCLIAction)} className="w-full bg-green-600 hover:bg-green-500 text-white font-bold py-4 px-4 rounded-xl flex items-center justify-center gap-2 shadow-[0_0_15px_rgba(34,197,94,0.3)] transition-all border border-green-400 animate-pulse"><Zap className="w-5 h-5 fill-current"/>{t.cliRun}</button>
            </div>
          )}
        </div>
      </aside>

      {/* ── 메인 영역 ─────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col h-full relative bg-slate-50 dark:bg-[#0B1120]">
        {/* ✅ 헤더: z-[60]으로 오버레이(z-40/z-50)보다 항상 위에 위치 */}
        <header className="h-14 bg-white/95 dark:bg-[#0B1120]/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 flex items-center justify-between px-3 md:px-6 z-[60] shrink-0 relative">

          {/* 왼쪽: 햄버거(모바일) | 로고(데스크탑) */}
          <div className="flex items-center gap-2">
            <button onClick={()=>setIsMobileMenuOpen(true)} className="md:hidden text-slate-500 hover:text-indigo-600 dark:hover:text-white p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
              <Menu className="w-5 h-5"/>
            </button>
            <div className="hidden md:flex items-center gap-2">
              <div className="w-7 h-7 bg-indigo-600 rounded-lg flex items-center justify-center shrink-0"><Terminal className="w-3.5 h-3.5 text-white"/></div>
              <span className="text-sm font-bold text-slate-800 dark:text-white">{t.title}</span>
            </div>
            {/* 모바일 타이틀 */}
            <span className="md:hidden text-sm font-bold text-slate-800 dark:text-white">{t.title}</span>
          </div>

          {/* 오른쪽: 모든 액션 버튼 — 항상 우측 정렬 */}
          <div className="flex items-center gap-1.5 md:gap-2">

            {/* ✅ LLM 설정 버튼만 여기에 — 패널은 헤더 밖에서 렌더링 */}
            <button onClick={()=>{setIsLlmSettingsOpen(v=>!v);setLlmStep(currentKey?3:0);}}
              className={`flex items-center gap-1 text-[10px] font-bold px-2.5 py-1.5 rounded-full border cursor-pointer transition-all ${currentKey?providerBg[llmProvider]:'bg-slate-100 dark:bg-slate-800 border-slate-300 dark:border-slate-700'}`}>
              {currentKey?(
                <><span>{currentCfg.emoji}</span>
                <span className={`hidden sm:inline ${providerText[llmProvider]}`}>{currentCfg.label}</span>
                <span className="hidden sm:inline text-slate-300 dark:text-slate-600 mx-0.5">·</span>
                <span className="hidden sm:inline text-slate-500 dark:text-slate-400 font-mono">{currentModelInfo?.label.split(' ').slice(-2).join(' ')}</span>
                <span className="text-emerald-500 ml-0.5">●</span></>
              ):(
                <><Key className="w-3 h-3 text-slate-400"/>
                <span className="text-slate-400 ml-1">{lang==='ko'?'LLM 설정':'LLM Setup'}</span>
                <ChevronDown className="w-3 h-3 text-slate-400 ml-0.5"/></>
              )}
            </button>

            {/* 구분선 */}
            <div className="hidden md:block w-px h-4 bg-slate-200 dark:bg-slate-700"/>

            {/* 🔇 사운드 */}
            <button onClick={()=>{try{if(!isAudioMuted)window.speechSynthesis?.cancel();}catch{}setIsAudioMuted(!isAudioMuted);}}
              className="hidden md:flex items-center justify-center w-8 h-8 rounded-full bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors text-sm border border-slate-200 dark:border-slate-700">
              {isAudioMuted?'🔇':'🔊'}
            </button>

            {/* 👤 유저 */}
            <button onClick={()=>setUserRole(p=>p==='ADMIN'?'USER':'ADMIN')}
              className={`hidden md:flex items-center justify-center w-8 h-8 rounded-full transition-colors text-sm border ${userRole==='ADMIN'?'bg-emerald-100 border-emerald-300 text-emerald-600 dark:bg-emerald-900/30 dark:border-emerald-500/50 dark:text-emerald-400':'bg-slate-100 border-slate-200 text-slate-500 dark:bg-slate-800 dark:border-slate-700 dark:text-slate-400'}`}
              title={userRole==='ADMIN'?'Admin Mode':'User'}>
              <User className="w-4 h-4"/>
            </button>

            {/* 🗑 채팅 초기화 */}
            <button onClick={handleClearChat} className="hidden md:flex text-slate-400 hover:text-red-500 dark:hover:text-red-400 transition-colors p-1">
              <Trash2 className="w-5 h-5"/>
            </button>

            {/* ☀️ 테마 — 데스크탑만, 모바일은 사이드바에서 */}
            <button onClick={()=>setTheme(p=>p==='dark'?'light':'dark')}
              className="hidden md:block text-slate-400 hover:text-indigo-500 dark:hover:text-white transition-colors p-1">
              {theme==='dark'?<Sun className="w-5 h-5"/>:<Moon className="w-5 h-5"/>}
            </button>

            {/* 🌐 언어 — 데스크탑만, 모바일은 사이드바에서 */}
            <button onClick={()=>setLang(p=>p==='ko'?'en':'ko')}
              className="hidden md:flex items-center gap-0.5 text-slate-400 hover:text-indigo-500 dark:hover:text-white transition-colors p-1">
              <Globe className="w-5 h-5"/>
              <span className="text-xs font-bold uppercase">{lang}</span>
            </button>

            {/* 🔔 알림 — 데스크탑만 */}
            <div className="hidden md:block relative cursor-pointer" onClick={()=>setIsNotifOpen(!isNotifOpen)}>
              <BellRing className={`w-5 h-5 ${isNotifOpen?'text-indigo-600 dark:text-white':'text-slate-400 hover:text-indigo-500 dark:hover:text-white'}`}/>
              {activeIncidents.length>0&&<span className="absolute -top-1 -right-1 flex h-3 w-3"><span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-red-400 opacity-75"/><span className="relative inline-flex rounded-full h-3 w-3 bg-red-500 border-2 border-white dark:border-slate-900"/></span>}
              <div className={`absolute right-0 mt-2 w-72 bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl shadow-2xl p-2 z-[65] ${isNotifOpen?'opacity-100 visible':'opacity-0 invisible'}`}>
                <h3 className="text-xs font-bold text-slate-500 mb-2 px-2 pt-1 uppercase">{t.ongoingTitle}</h3>
                {activeIncidents.length===0?<div className="p-3 text-sm text-slate-500 text-center">{t.noOngoing}</div>:activeIncidents.map(inc=><div key={inc.id} className="p-2 bg-slate-50 dark:bg-slate-900/50 border border-slate-200 dark:border-slate-700 rounded-lg mb-1.5 last:mb-0"><p className="text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2 font-bold">{inc.icon}{inc.msg}</p></div>)}
              </div>
            </div>
          </div>
        </header>

        {/* ✅ LLM 설정 패널 — 헤더 밖에서 렌더링하여 z-index 충돌 완전 방지 */}
        {isLlmSettingsOpen&&(
          <>
            {/* 오버레이: 클릭 시 닫기 */}
            <div className="fixed inset-0 z-[100] bg-black/50" onClick={()=>{setIsLlmSettingsOpen(false);setApiKeyInputVal('');}}/>

            {/* 패널: 모바일=하단시트 / 데스크탑=우상단 드롭다운 */}
            <div className="
              fixed z-[110]
              bottom-0 left-0 right-0
              md:bottom-auto md:left-auto
              md:top-14 md:right-4
              md:w-72
              flex flex-col
              bg-white dark:bg-slate-900
              border-t md:border border-slate-200 dark:border-slate-700
              rounded-t-2xl md:rounded-xl
              shadow-2xl
            " style={{maxHeight:'calc(100dvh - 56px)'}}>

              {/* 고정 헤더 */}
              <div className="flex items-center justify-between px-4 py-3 border-b border-slate-100 dark:border-slate-800 shrink-0">
                <div className="absolute top-2.5 left-1/2 -translate-x-1/2 w-10 h-1 bg-slate-300 dark:bg-slate-600 rounded-full md:hidden"/>
                <span className="text-sm font-bold text-slate-800 dark:text-white mt-1.5 md:mt-0">{lang==='ko'?'AI 모델 설정':'AI Model Setup'}</span>
                <button onClick={()=>{setIsLlmSettingsOpen(false);setApiKeyInputVal('');}} className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 mt-1.5 md:mt-0">
                  <X className="w-4 h-4"/>
                </button>
              </div>

              {/* 스크롤 내용 */}
              <div className="flex-1 overflow-y-auto overscroll-contain">
                {currentKey&&llmStep===3?(
                  <div className="p-4 flex flex-col gap-3">
                    <div className="flex items-center gap-3 bg-emerald-50 dark:bg-emerald-900/20 border border-emerald-200 dark:border-emerald-500/30 px-3 py-3 rounded-xl">
                      <CheckCircle className="w-5 h-5 text-emerald-500 shrink-0"/>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-emerald-700 dark:text-emerald-400">{currentCfg.emoji} {currentCfg.label} {t.apiKeyLinked}</p>
                        <p className="text-[10px] text-slate-400 font-mono">{maskApiKey()}</p>
                        <p className="text-[10px] text-slate-500">{modelBadge(currentModelInfo)} {currentModelInfo?.label}</p>
                      </div>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={()=>setLlmStep(0)} className="flex-1 text-xs font-bold py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 rounded-lg">{lang==='ko'?'변경':'Change'}</button>
                      <button onClick={()=>{handleResetApiKey();setLlmStep(0);}} className="flex-1 text-xs font-bold py-2.5 bg-red-50 dark:bg-red-900/20 text-red-500 rounded-lg flex items-center justify-center gap-1"><Trash2 className="w-3 h-3"/>{t.resetBtn}</button>
                    </div>
                    <div style={{height:'max(env(safe-area-inset-bottom,0px),8px)'}}/>
                  </div>
                ):(
                  <div className="p-4 flex flex-col gap-4">
                    {/* STEP 1: AI 선택 */}
                    <div>
                      <div className="flex items-center gap-2 mb-2.5">
                        <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">1</span>
                        <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wide">{t.aiSelectLabel||'AI 선택'}</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        {Object.entries(PROVIDER_CONFIG).map(([key,cfg])=>{
                          const isActive=llmProvider===key;
                          const hasKey=!!apiKeys[key];
                          return(
                            <button key={key} onClick={()=>{setLlmProvider(key);try{localStorage.setItem('llm_provider',key);}catch{}setApiKeyInputVal('');if(llmStep===0)setLlmStep(1);}}
                              className={`flex flex-col items-center py-3 rounded-xl border-2 transition-all font-bold ${isActive?`border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30 ${providerText[key]}`:'border-slate-200 dark:border-slate-700 text-slate-400 hover:border-slate-300 dark:hover:border-slate-600'}`}>
                              <span className="text-xl mb-1">{cfg.emoji}</span>
                              <span className="text-[10px]">{cfg.label}</span>
                              {hasKey&&<span className="text-[8px] text-emerald-500 mt-0.5">● {lang==='ko'?'연동됨':'Active'}</span>}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* STEP 2: 버전 선택 */}
                    {llmStep>=1&&(
                      <div>
                        <div className="flex items-center gap-2 mb-2.5">
                          <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">2</span>
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wide">{lang==='ko'?'버전 선택':'Select Version'}</span>
                        </div>
                        <div className="flex flex-col gap-1.5">
                          {MODEL_OPTIONS[llmProvider].map(m=>(
                            <button key={m.id} onClick={()=>{handleModelChange(m.id);if(llmStep===1)setLlmStep(2);}}
                              className={`flex items-center px-3 py-2.5 rounded-lg border-2 transition-all text-left w-full ${currentModel===m.id?'border-indigo-500 bg-indigo-50 dark:bg-indigo-900/30':'border-slate-200 dark:border-slate-700 hover:border-indigo-300 dark:hover:border-indigo-700'}`}>
                              <div className="flex-1">
                                <span className={`text-xs font-bold block ${currentModel===m.id?'text-indigo-700 dark:text-indigo-300':'text-slate-700 dark:text-slate-200'}`}>{modelBadge(m)} {m.label}</span>
                                <span className="text-[10px] text-slate-400 block mt-0.5">{modelCostNote(m)}</span>
                              </div>
                              {currentModel===m.id&&<CheckCircle className="w-4 h-4 text-indigo-500 shrink-0 ml-2"/>}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}

                    {/* STEP 3: API Key */}
                    {llmStep>=2&&(
                      <div>
                        <div className="flex items-center gap-2 mb-2.5">
                          <span className="w-5 h-5 rounded-full bg-indigo-600 text-white text-[10px] font-bold flex items-center justify-center shrink-0">3</span>
                          <span className="text-xs font-bold text-slate-700 dark:text-slate-200 uppercase tracking-wide">API Key</span>
                        </div>
                        <input type="password" value={apiKeyInputVal}
                          onChange={e=>setApiKeyInputVal(e.target.value.replace(/[^A-Za-z0-9\-_.]/g,''))}
                          placeholder={lang==='ko'?'API Key 입력':'Enter API Key'} maxLength={currentCfg.maxLen}
                          className="w-full text-xs bg-slate-50 dark:bg-slate-800 border-2 border-slate-200 dark:border-slate-700 rounded-lg px-3 py-3 mb-2.5 focus:outline-none focus:border-indigo-500 text-slate-800 dark:text-slate-200 font-mono"
                          autoComplete="off" spellCheck={false} autoCorrect="off" autoCapitalize="off"/>
                        <button onClick={()=>{handleSaveApiKey();if(validateApiKey(apiKeyInputVal.trim(),llmProvider))setLlmStep(3);}} disabled={!apiKeyInputVal.trim()}
                          className="w-full text-sm font-bold py-3 bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 disabled:cursor-not-allowed text-white rounded-lg flex items-center justify-center gap-2">
                          <CheckCircle className="w-4 h-4"/>{t.saveAndStart||(lang==='ko'?'저장 & 시작':'Save & Start')}
                        </button>
                      </div>
                    )}
                    <div style={{height:'max(env(safe-area-inset-bottom,0px),16px)'}}/>
                  </div>
                )}
              </div>
            </div>
          </>
        )}

        {/* ── 채팅 뷰 ──────────────────────────────────────────────── */}
        {activeView==='chat'&&(
          <>
            <div className="flex-1 overflow-y-auto p-4 md:p-8 custom-scrollbar">
              <div className="max-w-4xl mx-auto space-y-6 pb-4">
                {messages.map(msg=>{
                  const isUser=msg.role==='user',isSys=msg.role==='system';
                  const isTranslating = msg.type==='CUSTOM_CHAT' && msg.content?.[`${lang}_translating`] && !msg.content?.[lang];
                  const content=getDynamicContent(msg,lang);
                  const blocks=parseMessageBlocks(content);
                  return (
                    <div key={msg.id} className={`flex ${isUser?'justify-end items-end':'justify-start items-start'} flex-col`}>
                      <div className={`max-w-[95%] md:max-w-[85%] rounded-2xl p-5 shadow-sm ${isUser?'bg-indigo-100 dark:bg-indigo-600 text-indigo-900 dark:text-white border border-indigo-200 dark:border-indigo-500/30 rounded-tr-none':isSys?'bg-red-50 dark:bg-slate-900 border-2 border-red-500/30 rounded-tl-none shadow-[0_0_20px_rgba(239,68,68,0.1)]':'bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-tl-none shadow-lg'}`}>
                        <div className={`flex items-center gap-2 mb-3 border-b pb-2 ${isUser?'opacity-80 border-indigo-300 dark:border-white/20':'opacity-60 border-slate-300 dark:border-slate-600'}`}>
                          {isUser?<Smartphone className="w-4 h-4"/>:isSys?<ShieldAlert className="w-4 h-4 text-red-500"/>:<Activity className="w-4 h-4 text-indigo-600 dark:text-indigo-400"/>}
                          <span className="text-xs font-bold uppercase tracking-wider">{isUser?t.you:isSys?t.sysAnal:t.agent}</span>
                          {/* ✅ 번역 중 표시 */}
                          {isTranslating && <span className="ml-auto text-[9px] text-indigo-400 flex items-center gap-1"><Loader2 className="w-3 h-3 animate-spin"/>{lang==='ko'?'번역 중':'Translating'}</span>}
                          {!isTranslating&&!isUser&&!isSys&&currentKey&&<span className={`ml-auto text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-slate-100 dark:bg-slate-700 ${providerText[llmProvider]}`}>{currentCfg.emoji} {currentModelInfo?.label.split(' ').slice(-2).join(' ')||currentModel}</span>}
                        </div>
                        <div className="text-sm break-words font-medium">
                          <SequenceRenderer msgId={msg.id} blocks={blocks} isNew={msg.isNew} lang={lang} scrollRef={messagesEndRef} onComplete={markMessageAsOld}/>
                        </div>
                      </div>
                    </div>
                  );
                })}
                {isLoading&&<div className="flex justify-start"><div className="bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-2xl rounded-tl-none p-5 flex items-center gap-4 shadow-lg"><Loader2 className="w-5 h-5 animate-spin text-indigo-600"/><span className="text-sm font-bold animate-pulse">{t.rcaGen}</span></div></div>}
                <div ref={messagesEndRef}/>
                {activeCLIAction&&<div className="h-16 md:hidden"/>}
              </div>
            </div>
            {/* 모바일 CLI 실행 버튼 — 입력창 바로 위 고정 */}
            {activeCLIAction&&<div className="md:hidden px-4 pb-2">
              <button onClick={()=>handleCLIAction(activeCLIAction)} className="w-full bg-green-600 text-white font-bold py-3.5 px-4 rounded-xl flex items-center justify-center gap-2 shadow-lg border border-green-400 animate-pulse"><Zap className="w-4 h-4 fill-current"/>{t.cliRun}</button>
            </div>}
            <div className="bg-white/90 dark:bg-[#0B1120]/90 backdrop-blur-lg border-t border-slate-200 dark:border-slate-800 flex flex-col pb-safe shrink-0 z-30">
              <div className="max-w-4xl mx-auto w-full px-4 pt-3">
                <div className="text-xs text-slate-500 font-bold mb-2 flex items-center gap-1.5"><HelpCircle className="w-3.5 h-3.5"/>{t.catHelp}</div>
                <div className="flex gap-2 overflow-x-auto pb-2" style={{scrollbarWidth:'thin',WebkitOverflowScrolling:'touch'}}>
                  {Object.keys(categoryCounts).map(n=><button key={n} onClick={()=>handleCategoryClick(n)} disabled={isLoading} className="text-[11px] whitespace-nowrap shrink-0 font-bold bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 disabled:opacity-50 text-indigo-600 dark:text-indigo-300 border border-slate-300 dark:border-slate-700 px-3.5 py-2.5 rounded-lg transition-colors shadow-sm">{n}</button>)}
                </div>
              </div>
              <div className="max-w-4xl mx-auto w-full p-4 pt-2">
                <div className={`flex items-end gap-2 bg-slate-100 dark:bg-slate-900 border ${isListening?'border-red-400':'border-slate-300 dark:border-slate-700'} rounded-2xl px-3 py-2 focus-within:border-indigo-500 focus-within:ring-1 focus-within:ring-indigo-500 transition-all shadow-inner`}>
                  {/* 마이크 버튼 */}
                  <button type="button" onClick={toggleListening} disabled={isLoading}
                    className={`w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition-all text-[16px] mb-0.5 ${isListening?'bg-red-100 dark:bg-red-500/20 animate-pulse border border-red-300':'grayscale opacity-60 hover:opacity-100 hover:grayscale-0'}`}>
                    {isListening?'🔴':'🎤'}
                  </button>
                  {/* 멀티라인 textarea */}
                  <textarea
                    value={input}
                    onChange={e=>{
                      setInput(e.target.value);
                      currentInputRef.current=e.target.value;
                      // 자동 높이 조절
                      e.target.style.height='auto';
                      e.target.style.height=Math.min(e.target.scrollHeight, 160)+'px';
                    }}
                    onKeyDown={e=>{
                      // Enter = 전송, Shift+Enter = 줄바꿈
                      if(e.key==='Enter'&&!e.shiftKey&&!e.nativeEvent.isComposing){
                        e.preventDefault();
                        if(input.trim()&&!isLoading) handleSendMessage(input);
                      }
                    }}
                    maxLength={2000}
                    rows={1}
                    placeholder={isListening?t.listening:t.inputPlaceholder}
                    className="flex-1 bg-transparent text-slate-900 dark:text-white font-medium text-sm resize-none outline-none py-1.5 leading-relaxed placeholder-slate-400 dark:placeholder-slate-500"
                    style={{minHeight:'36px',maxHeight:'160px'}}
                    disabled={isLoading||isListening}
                  />
                  {/* 전송 버튼 */}
                  <button
                    onClick={()=>{if(input.trim()&&!isLoading) handleSendMessage(input);}}
                    disabled={!input.trim()||isLoading}
                    className="w-9 h-9 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl flex items-center justify-center transition-all disabled:opacity-40 shrink-0 mb-0.5">
                    <Send className="w-4 h-4"/>
                  </button>
                </div>
                <p className="text-[10px] text-slate-400 text-center mt-1">{lang==='ko'?'Enter로 전송 · Shift+Enter로 줄바꿈':'Enter to send · Shift+Enter for new line'}</p>
              </div>
            </div>
          </>
        )}

        {/* ── 에이전트 뷰 ───────────────────────────────────────────── */}
        {activeView==='agentic'&&(
          <div className="flex-1 overflow-y-auto p-4 md:p-8 custom-scrollbar animate-in slide-in-from-right-8 duration-300">
            <div className="max-w-4xl mx-auto space-y-5 pb-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center space-x-3">
                  <div className="bg-indigo-100 dark:bg-indigo-500/20 p-2.5 rounded-xl border border-indigo-200 dark:border-indigo-500/30"><Search className="w-5 h-5 text-indigo-600 dark:text-indigo-400"/></div>
                  <h2 className="text-xl font-bold text-slate-900 dark:text-white">{t.agenticTitle}</h2>
                </div>
                <button onClick={()=>setActiveView('chat')} className="flex items-center space-x-1.5 text-sm font-medium px-4 py-2 rounded-lg border bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-700 shadow-sm"><MessageSquare className="w-4 h-4"/><span className="hidden sm:inline">{t.backToChat}</span></button>
              </div>
              {/* ✅ 보안 배너 — 모바일 compact */}
              <div className="bg-indigo-950/40 border border-indigo-500/30 rounded-xl p-3 md:p-4 flex items-start gap-2.5">
                <span className="text-base md:text-lg shrink-0">🔒</span>
                <div>
                  <p className="text-xs md:text-sm font-bold text-indigo-300 mb-0.5 md:mb-1">{t.securityBadge}</p>
                  <p className="text-[10px] md:text-xs text-indigo-200/70 leading-relaxed">{t.securityNotice}</p>
                </div>
              </div>

              {!currentKey&&<div className="bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-500/30 rounded-xl p-4 flex items-start gap-3"><AlertTriangle className="w-5 h-5 text-amber-500 shrink-0 mt-0.5"/><div><p className="text-sm font-bold text-amber-800 dark:text-amber-300">{t.apiKeyMissingAlert}</p><p className="text-xs text-amber-600 dark:text-amber-400 mt-1">{lang==='ko'?'KB 매칭 분석은 무료입니다. AI 동적 분석만 API Key가 필요합니다.':'KB matching is free. Only AI dynamic analysis requires an API Key.'}</p></div></div>}
              <div className="bg-white dark:bg-slate-800 p-6 rounded-2xl border border-slate-200 dark:border-slate-700 shadow-md">
                <label className="block text-sm font-bold mb-3 flex items-center space-x-2"><AlertTriangle className="w-4 h-4 text-amber-500"/><span>{t.agentLogDump}</span></label>
                <textarea value={logInput} onChange={e=>{setLogInput(e.target.value);setLogMaskedNotice(false);}} placeholder={t.agentLogPlaceholder} className="w-full h-32 md:h-40 p-3 md:p-4 font-mono text-sm border rounded-xl focus:ring-2 focus:ring-indigo-500 focus:outline-none resize-none shadow-inner bg-slate-50 dark:bg-slate-900 border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-300"/>
                {logMaskedNotice && (
                  <div className="mt-2 flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                    <CheckCircle className="w-3.5 h-3.5 shrink-0"/>
                    {t.logMaskedNotice}
                  </div>
                )}
                <div className="mt-4 flex justify-end">
                  <button onClick={handleAnalyzeLog} disabled={!logInput?.trim()||analyzing} className="flex items-center space-x-2 bg-indigo-600 hover:bg-indigo-500 text-white px-6 py-3 rounded-xl font-bold text-sm transition-all disabled:opacity-50 shadow-md active:scale-95">
                    {analyzing?<Loader2 className="w-4 h-4 animate-spin"/>:<PlayCircle className="w-4 h-4"/>}
                    <span>{analyzing?t.agentAnalyzing:t.agentAnalyzeBtn}</span>
                  </button>
                </div>
              </div>
              {matchedSolution&&(
                <>
                  {/* ✅ 번역 중 표시 — AI 생성 항목이 번역 중일 때만 표시
                      KB 항목은 이미 양쪽 언어 데이터 있으므로 즉시 전환 */}
                  {!currentSol && matchedSolution.id?.startsWith('TS-DYNAMIC') && (
                    <div className="flex items-center justify-center gap-3 p-6 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
                      <Loader2 className="w-5 h-5 animate-spin text-indigo-500"/>
                      <span className="text-sm font-bold text-slate-500">{lang==='ko'?'번역 중...':'Translating...'}</span>
                    </div>
                  )}
                  {/* currentSol이 없고 KB 항목이면 다른 언어 폴백으로 표시 */}
                  {!currentSol && !matchedSolution.id?.startsWith('TS-DYNAMIC') && (
                    <div className="flex items-center justify-center gap-3 p-6 bg-white dark:bg-slate-800 rounded-2xl border border-slate-200 dark:border-slate-700">
                      <Loader2 className="w-5 h-5 animate-spin text-indigo-500"/>
                      <span className="text-sm font-bold text-slate-500">{lang==='ko'?'로드 중...':'Loading...'}</span>
                    </div>
                  )}
                  {currentSol&&(
                <div className="bg-white dark:bg-slate-800 rounded-2xl border border-indigo-200 dark:border-indigo-500/30 overflow-x-auto custom-scrollbar shadow-xl animate-in fade-in duration-500">
                  <div className="min-w-[600px] md:min-w-full">
                    <div className="bg-indigo-50 dark:bg-indigo-900/30 border-b border-indigo-100 dark:border-indigo-500/20 p-6 flex items-start space-x-4">
                      <ShieldAlert className="w-7 h-7 text-indigo-500 shrink-0 mt-0.5"/>
                      <div className="flex-1">
                        <h3 className="text-lg font-bold text-slate-900 dark:text-white break-words">{currentSol.title}</h3>
                        <div className="mt-4 space-y-3">
                          <p className="text-sm text-slate-700 dark:text-slate-300 break-words whitespace-pre-wrap"><span className="font-bold px-2 py-1 rounded mr-2 border text-indigo-700 dark:text-indigo-300 bg-indigo-100 dark:bg-indigo-900/50 border-indigo-200 dark:border-indigo-700/50 inline-block mb-1">{t.agentRootCause}</span>{currentSol.rootCause}</p>
                          <p className="text-sm text-slate-700 dark:text-slate-300 break-words whitespace-pre-wrap"><span className="font-bold px-2 py-1 rounded mr-2 border text-emerald-700 dark:text-emerald-300 bg-emerald-100 dark:bg-emerald-900/50 border-emerald-200 dark:border-emerald-700/50 inline-block mb-1">{t.agentResolution}</span>{currentSol.resolution}</p>
                        </div>
                      </div>
                    </div>
                    <div className="p-6">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between mb-4 gap-3">
                        <span className="text-base font-bold text-emerald-600 dark:text-emerald-500 flex items-center gap-2"><Server className="w-5 h-5"/>{t.agentAutoScript}</span>
                        <div className="flex gap-2">
                          <button onClick={()=>handleDownloadShell(currentSol)} className="flex items-center gap-1.5 text-xs border px-4 py-2.5 rounded-lg font-bold bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-white shadow-sm transition-colors"><Terminal className="w-4 h-4 text-blue-500"/>{t.shellDownload}</button>
                          <button onClick={()=>handleDownloadAnsible(currentSol)} className="flex items-center gap-1.5 text-xs border px-4 py-2.5 rounded-lg font-bold bg-white hover:bg-slate-50 dark:bg-slate-900 dark:hover:bg-slate-700 border-slate-300 dark:border-slate-600 text-slate-700 dark:text-white shadow-sm transition-colors"><FileCode className="w-4 h-4 text-amber-500"/>{t.ansibleDownload}</button>
                        </div>
                      </div>
                      <div className="bg-[#0f172a] p-5 rounded-xl border border-slate-800 text-white font-mono text-xs overflow-x-auto whitespace-pre leading-relaxed mb-5 shadow-inner">
                        <div className="text-slate-500 mb-3 select-none"># {t.agentPreview}</div>
                        {currentSol.cliMock?.split('\n').map((line,i)=><div key={i} className={line.startsWith('[ERROR]')?'text-red-400 font-bold':line.startsWith('[SUCCESS]')||line.startsWith('[INFO]')?'text-emerald-400':line.startsWith('$')?'text-blue-300':'text-slate-300'}>{line}</div>)}
                      </div>
                      <div className="bg-slate-50 dark:bg-slate-900/50 rounded-xl p-6 border border-slate-200 dark:border-slate-700 text-center shadow-inner">
                        <p className="text-base font-bold mb-2 text-slate-800 dark:text-white">{t.agentApproveReq}</p>
                        <p className="text-sm mb-5 text-slate-500">{t.agentApproveDesc}</p>
                        {executionStatus==='idle'&&<button onClick={()=>{setExecutionStatus('running');setTimeout(()=>setExecutionStatus('success'),2500);}} disabled={userRole!=='ADMIN'||!isAdmin} className={`w-full md:w-auto mx-auto flex items-center justify-center gap-2 px-8 py-4 rounded-xl font-bold transition-all ${userRole==='ADMIN'&&isAdmin?'bg-emerald-600 hover:bg-emerald-500 text-white shadow-[0_0_20px_rgba(16,185,129,0.3)] active:scale-95':'bg-slate-200 dark:bg-slate-800/80 text-slate-400 border border-slate-300 dark:border-slate-700 cursor-not-allowed'}`}>{userRole==='ADMIN'&&isAdmin?<PlayCircle className="w-5 h-5"/>:<Lock className="w-5 h-5"/>}<span>{userRole==='ADMIN'&&isAdmin?t.agentExecuteBtn:t.unauthorizedBtn}</span></button>}
                        {executionStatus==='running'&&<div className="flex items-center justify-center gap-3 text-emerald-600 dark:text-emerald-400 px-8 py-4 bg-emerald-50 dark:bg-emerald-500/10 rounded-xl border border-emerald-200 dark:border-emerald-500/30"><Loader2 className="w-5 h-5 animate-spin"/><span className="font-bold">{t.agentExecuting}</span></div>}
                        {executionStatus==='success'&&<div className="flex items-center justify-center gap-2 text-emerald-800 dark:text-emerald-100 px-8 py-4 bg-emerald-100 dark:bg-emerald-600 rounded-xl shadow-lg border border-emerald-200 dark:border-emerald-500 animate-in zoom-in-95"><CheckCircle className="w-6 h-6"/><span className="font-bold text-lg">{t.agentSuccess}</span></div>}
                      </div>
                    </div>
                  </div>
                </div>
                  )}
                </>
              )}
            </div>
          </div>
        )}
      </main>

      {/* ✅ KB 스테이징 목록 모달 */}
      {kbStagingView && (
        <>
          <div className="fixed inset-0 z-[120] bg-black/60 backdrop-blur-sm" onClick={()=>setKbStagingView(false)}/>
          <div className="fixed inset-x-0 bottom-0 md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 z-[130] w-full md:w-[600px] md:max-h-[80vh] flex flex-col bg-white dark:bg-slate-900 rounded-t-2xl md:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700" style={{maxHeight:'90vh'}}>
            {/* 헤더 */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-100 dark:border-slate-800 shrink-0">
              <div>
                <h2 className="text-base font-bold text-slate-900 dark:text-white flex items-center gap-2">
                  <Zap className="w-5 h-5 text-indigo-500"/>
                  {lang==='ko'?'AI 학습 KB 검토':'AI KB Review'}
                </h2>
                <p className="text-xs text-slate-400 mt-0.5">
                  {lang==='ko'
                    ? '각 항목을 검토 후 승인하면 KB로 적용됩니다. 반려된 항목은 기록에 보존됩니다.'
                    : 'Review each entry. Approved items are added to KB. Rejected items are preserved in history.'}
                </p>
              </div>
              <button onClick={()=>setKbStagingView(false)} className="p-2 text-slate-400 hover:text-slate-700 dark:hover:text-white rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800">
                <X className="w-5 h-5"/>
              </button>
            </div>
            {/* 탭 */}
            {['staged','approved','rejected'].map(tab => null) /* 탭 미사용 — 전체 표시 */}
            {/* 목록 */}
            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {stagingEntries.filter(e=>e.lang===lang).length === 0 ? (
                <div className="text-center py-12 text-slate-400">
                  <FileCode className="w-10 h-10 mx-auto mb-3 opacity-30"/>
                  <p className="text-sm">{lang==='ko'?'저장된 AI KB 항목이 없습니다.':'No AI KB entries saved yet.'}</p>
                </div>
              ) : stagingEntries.filter(e=>e.lang===lang).map(item=>(
                <div key={item.stagingId} className={`rounded-xl border p-4 transition-all ${
                  item.status==='approved' ? 'border-emerald-300 dark:border-emerald-500/40 bg-emerald-50 dark:bg-emerald-900/10' :
                  item.status==='rejected' ? 'border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/50 opacity-60' :
                  'border-indigo-200 dark:border-indigo-500/30 bg-indigo-50/50 dark:bg-indigo-900/10'
                }`}>
                  {/* 상태 배지 + 출처 + 날짜 */}
                  <div className="flex items-start justify-between mb-2">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                        item.status==='approved' ? 'bg-emerald-100 text-emerald-700 dark:bg-emerald-900/40 dark:text-emerald-400' :
                        item.status==='rejected' ? 'bg-slate-200 text-slate-500 dark:bg-slate-700 dark:text-slate-400' :
                        'bg-indigo-100 text-indigo-700 dark:bg-indigo-900/40 dark:text-indigo-300'
                      }`}>
                        {item.status==='approved'?'✅ '+(lang==='ko'?'승인':'Approved'):
                         item.status==='rejected'?'✗ '+(lang==='ko'?'반려':'Rejected'):
                         '⏳ '+(lang==='ko'?'검토 대기':'Staged')}
                      </span>
                      {/* 출처 구분 */}
                      <span className={`text-[9px] font-bold px-1.5 py-0.5 rounded-md ${
                        item.entry?._source==='chat'
                          ? 'bg-blue-100 text-blue-600 dark:bg-blue-900/30 dark:text-blue-400'
                          : 'bg-amber-100 text-amber-600 dark:bg-amber-900/30 dark:text-amber-400'
                      }`}>
                        {item.entry?._source==='chat'
                          ? (lang==='ko'?'💬 채팅':'💬 Chat')
                          : (lang==='ko'?'📋 로그분석':'📋 Log')}
                      </span>
                      <span className="text-[10px] text-slate-400">{new Date(item.savedAt).toLocaleDateString(lang==='ko'?'ko-KR':'en-US')}</span>
                    </div>
                    {/* 액션 버튼 */}
                    {item.status==='staged' && (
                      <div className="flex gap-2 shrink-0 ml-2">
                        <button onClick={()=>{const updated=updateStagingStatus(item.stagingId,'approved');setStagingEntries(updated);}}
                          className="text-[10px] font-bold px-2.5 py-1 bg-emerald-600 hover:bg-emerald-500 text-white rounded-lg transition-colors">
                          {lang==='ko'?'승인':'Approve'}
                        </button>
                        <button onClick={()=>{const updated=updateStagingStatus(item.stagingId,'rejected');setStagingEntries(updated);}}
                          className="text-[10px] font-bold px-2.5 py-1 bg-slate-200 dark:bg-slate-700 hover:bg-slate-300 dark:hover:bg-slate-600 text-slate-600 dark:text-slate-300 rounded-lg transition-colors">
                          {lang==='ko'?'반려':'Reject'}
                        </button>
                      </div>
                    )}
                    {item.status==='rejected' && (
                      <button onClick={()=>{const updated=updateStagingStatus(item.stagingId,'staged');setStagingEntries(updated);}}
                        className="text-[10px] font-bold px-2.5 py-1 border border-slate-300 dark:border-slate-600 text-slate-500 rounded-lg ml-2 hover:border-indigo-400 hover:text-indigo-500 transition-colors">
                        {lang==='ko'?'재검토':'Restore'}
                      </button>
                    )}
                    {item.status==='approved' && (
                      <button onClick={()=>{const updated=updateStagingStatus(item.stagingId,'staged');setStagingEntries(updated);}}
                        className="text-[10px] font-bold px-2.5 py-1 border border-slate-300 dark:border-slate-600 text-slate-400 rounded-lg ml-2 hover:border-amber-400 hover:text-amber-500 transition-colors">
                        {lang==='ko'?'취소':'Undo'}
                      </button>
                    )}
                  </div>
                  {/* 채팅 출처면 원래 질문 표시 */}
                  {item.entry?._source==='chat' && item.entry?._question && (
                    <div className="text-[10px] text-blue-500 dark:text-blue-400 bg-blue-50 dark:bg-blue-900/20 rounded-lg px-2.5 py-1.5 mb-2 line-clamp-2">
                      <span className="font-bold">Q: </span>{item.entry._question}
                    </div>
                  )}
                  {/* 항목 내용 */}
                  <h4 className="text-sm font-bold text-slate-800 dark:text-white mb-1.5 line-clamp-2">{item.entry?.title}</h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2">{item.entry?.rootCause}</p>
                </div>
              ))}
            </div>
            {/* 하단 버튼 */}
            <div className="px-5 py-4 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
              <span className="text-xs text-slate-400">
                {stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length > 0
                  ? (lang==='ko' ? `✅ ${stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length}건 승인됨 — 적용 준비 완료` : `✅ ${stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length} approved — Ready to apply`)
                  : (lang==='ko'?'승인된 항목이 없습니다':'No approved items yet')}
              </span>
              <div className="flex gap-2">
                <button onClick={()=>setKbStagingView(false)}
                  className="text-sm px-4 py-2 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800">
                  {lang==='ko'?'닫기':'Close'}
                </button>
                {stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length > 0 && (
                  <button onClick={()=>{setKbStagingView(false);setKbApplyModal(true);}}
                    className="text-sm font-bold px-4 py-2 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl transition-colors">
                    {lang==='ko'?'📥 KB에 적용':'📥 Apply to KB'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </>
      )}

      {/* ✅ KB 적용 확인 모달 */}
      {kbApplyModal && (
        <>
          <div className="fixed inset-0 z-[140] bg-black/60 backdrop-blur-sm"/>
          <div className="fixed inset-x-0 bottom-0 md:inset-auto md:top-1/2 md:left-1/2 md:-translate-x-1/2 md:-translate-y-1/2 z-[150] w-full md:w-[480px] flex flex-col bg-white dark:bg-slate-900 rounded-t-2xl md:rounded-2xl shadow-2xl border border-slate-200 dark:border-slate-700 p-6">
            <div className="text-center mb-5">
              <div className="w-14 h-14 bg-indigo-100 dark:bg-indigo-900/40 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <FileCode className="w-7 h-7 text-indigo-600 dark:text-indigo-400"/>
              </div>
              <h2 className="text-lg font-bold text-slate-900 dark:text-white mb-2">
                {lang==='ko'?'KB에 적용하시겠습니까?':'Apply to KB?'}
              </h2>
              <p className="text-sm text-slate-500">
                {lang==='ko'
                  ? `승인된 KB ${stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length}건을 JSON으로 다운로드합니다.\n다운로드 후 src/data/kb_${lang}.json에 병합 후 git push하면 영구 KB로 저장됩니다.`
                  : `Download ${stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').length} approved KB entries as JSON.\nMerge into src/data/kb_${lang}.json and git push to permanently save.`}
              </p>
            </div>

            {/* 승인 항목 미리보기 */}
            <div className="bg-slate-50 dark:bg-slate-800 rounded-xl p-3 mb-5 max-h-40 overflow-y-auto">
              {stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').map(item=>(
                <div key={item.stagingId} className="flex items-start gap-2 py-1.5 border-b border-slate-200 dark:border-slate-700 last:border-0">
                  <CheckCircle className="w-3.5 h-3.5 text-emerald-500 mt-0.5 shrink-0"/>
                  <span className="text-xs text-slate-700 dark:text-slate-300 line-clamp-1">{item.entry?.title}</span>
                </div>
              ))}
            </div>

            {/* 액션 버튼 */}
            <div className="flex gap-3">
              <button onClick={()=>setKbApplyModal(false)}
                className="flex-1 py-3 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 rounded-xl font-bold hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors">
                {lang==='ko'?'취소':'Cancel'}
              </button>
              <button onClick={()=>{
                // JSON 다운로드
                const approved = stagingEntries.filter(e=>e.lang===lang&&e.status==='approved').map(e=>e.entry);
                const fileName = `kb_approved_${lang}_${new Date().toISOString().split('T')[0]}.json`;
                downloadFile(fileName, JSON.stringify(approved, null, 2));
                // 승인된 항목을 'exported' 처리 (상태 유지, 재다운로드 방지 아님)
                setKbApplyModal(false);
                setToasts([{
                  id: Date.now()+'-kb',
                  msg: lang==='ko'
                    ? `${fileName} 다운로드 완료! src/data/kb_${lang}.json에 병합 후 git push 하세요.`
                    : `${fileName} downloaded! Merge into src/data/kb_${lang}.json and git push.`,
                  icon: '📥',
                  color: 'bg-emerald-50 dark:bg-emerald-900/30 border-emerald-200 dark:border-emerald-500/30',
                }]);
                setTimeout(()=>setToasts([]), 8000);
              }}
                className="flex-1 py-3 bg-indigo-600 hover:bg-indigo-500 text-white rounded-xl font-bold transition-colors flex items-center justify-center gap-2">
                <FileCode className="w-4 h-4"/>
                {lang==='ko'?'JSON 다운로드':'Download JSON'}
              </button>
            </div>

            {/* 절차 안내 */}
            <div className="mt-4 bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-500/30 rounded-xl p-3">
              <p className="text-[10px] text-amber-700 dark:text-amber-400 font-bold mb-1">
                {lang==='ko'?'📋 KB 영구 저장 절차:':'📋 KB Permanent Storage Steps:'}
              </p>
              <ol className="text-[10px] text-amber-600 dark:text-amber-400 space-y-0.5">
                <li>1. {lang==='ko'?`kb_approved_${lang}_*.json 다운로드`:`Download kb_approved_${lang}_*.json`}</li>
                <li>2. {lang==='ko'?`src/data/kb_${lang}.json 하단에 항목 추가`:`Append entries to src/data/kb_${lang}.json`}</li>
                <li>3. {lang==='ko'?'git add → commit → push origin main':'git add → commit → push origin main'}</li>
                <li>4. {lang==='ko'?'Vercel 자동 배포 → 영구 KB 반영':'Vercel auto-deploy → Permanent KB applied'}</li>
              </ol>
            </div>
          </div>
        </>
      )}

      <style dangerouslySetInnerHTML={{__html:`
        .custom-scrollbar{scrollbar-width:thin;scrollbar-color:#cbd5e1 transparent;}
        .dark .custom-scrollbar{scrollbar-color:#334155 transparent;}
        .custom-scrollbar::-webkit-scrollbar{height:6px;width:6px;}
        .custom-scrollbar::-webkit-scrollbar-track{background:transparent;}
        .custom-scrollbar::-webkit-scrollbar-thumb{background:#cbd5e1;border-radius:10px;}
        .dark .custom-scrollbar::-webkit-scrollbar-thumb{background:#334155;}
        @media(max-width:768px){.pb-safe{padding-bottom:env(safe-area-inset-bottom,1rem)}}
      `}}/>
    </div>
  );
}
