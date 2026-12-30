# 트러블슈팅

2026-12-30 작업에서 찾은 문제, 고친 방법, 확인 명령을 정리했습니다. 근거는 각 항목의 `[출처: 파일]`에 있습니다.

## 1. 브랜치와 실행

| 브랜치 | 내용 |
|---|---|
| `feature/any-key-real-integrations` | L3 에이전트 보완(모든 AI 키 지원, 실제 연동, 보안 수정) |
| `language-exchange` | 말벗: AI 언어교환·교정·단어장 |
| `fintech` | 머니보드: 금리·주식·환율 |

```bash
git switch language-exchange            # 보고 싶은 브랜치
npm ci --ignore-scripts --include=dev
npm run build
npm run local                           # L3 3001, 말벗 3002, 머니보드 3003 포트
```

## 2. 기능 문제

| 증상 | 원인 | 고친 방법 |
|---|---|---|
| 모델이 종료되면 AI가 멈춤 | 모델 이름이 코드에 고정됨 | 키로 회사를 찾고 그 회사의 모델 목록을 불러옴 `[출처: lib/providers.js, api/models.js]` |
| 저장한 Gemini 키가 깨짐 | 100자 미만 값을 잘못 복원 | 저장 방식을 교체. 기본은 탭을 닫으면 삭제, 선택하면 AES-GCM 암호화 `[출처: src/lib/keyStore.js]` |
| 오류 하나에 AI를 3번 호출 | 모든 오류를 재시도 | 연결 끊김, 429, 503만 재시도 `[출처: src/lib/client.js]` |
| 질문할 때마다 번역까지 호출 | 질문과 답을 늘 미리 번역 | 언어를 바꿀 때만 번역 `[출처: src/App.jsx]` |
| 하루 사용량이 오전 9시에 초기화 | 날짜를 UTC로 계산 | 기기의 현지 날짜로 계산 `[출처: src/lib/client.js]` |
| 토큰 차트가 두 배로 보임 | 오늘 사용량을 두 번 더함 | 저장된 값만 표시 `[출처: src/App.jsx]` |
| 엉뚱한 KB가 나옴 | 흔한 단어 하나로 일치 처리 | 고유 단서 3점, 흔한 단서 1점의 점수제 `[출처: src/lib/kbMatch.js]` |
| 승인한 KB가 검색되지 않음 | 파일 내려받기만 있었음 | 승인 즉시 검색에 사용, 관리자는 공유 저장 `[출처: api/kb.js]` |
| 가짜 "조치 성공" 표시 | 시연용 화면 | 실제 AWX 작업 실행과 상태 조회로 교체. 설정이 없으면 "설정 필요" 표시 `[출처: api/remediate.js]` |
| 가짜 "긴급 장애" 버튼 | 시연용 화면 | Grafana/Alertmanager 수신, Slack·메일 전송으로 교체 `[출처: api/alerts.js]` |

## 3. 보안 문제

| 문제 | 고친 방법 |
|---|---|
| 버튼만 누르면 누구나 관리자 | 서버가 비밀번호와 서명 쿠키로 확인. 로그아웃한 쿠키는 재사용 불가(저장소 연결 시) `[출처: lib/auth.js]` |
| 채팅 원문이 가려지지 않고 AI로 전송 | 모든 AI 호출이 마스킹을 거침 `[출처: src/App.jsx fetchLLM]` |
| AI 답변에 되돌린 비밀번호가 다음 질문에 섞여 전송 | 한 번 가린 값은 문맥이 바뀌어도 계속 가림 `[출처: lib/mask.js]` |
| `mysql -p`, 컨테이너 로그 등의 비밀값 누락 | 명령행, 이스케이프된 JSON, 쿠키, 키 이름 규칙 추가 `[출처: lib/mask.js]` |
| 긴 한 줄 입력에서 화면이 멈춤 | 정규식 반복 길이 제한, 시간 시험 추가 `[출처: tests/redos.test.js]` |
| 위험 명령 경고 누락 | 검사 규칙 확대, 여러 줄 SQL과 이어 쓴 명령 검사 `[출처: lib/danger.js]` |
| 화면에 없던 내용이 내려받은 스크립트에 포함 | 최종 파일 전체를 보여 주고 확인받은 뒤 저장 `[출처: src/App.jsx FilePreview]` |
| `sk-` 키가 다른 AI 회사로도 전송 | 회사가 확실하지 않으면 보내지 않고 물음 `[출처: api/models.js]` |
| Origin 없는 호출 허용 | 같은 사이트의 JSON 요청만 허용 `[출처: lib/http.js]` |
| 호출 제한 없음 | IP별 제한, 막힌 요청은 저장소를 부르지 않음 `[출처: lib/http.js]` |
| 콘텐츠 보안 정책 없음 | CSP와 권한 정책 추가, 인라인 스크립트 제거 `[출처: vercel.json, index.html]` |
| 취약한 의존성 16건 | Vite 등 업데이트 후 0건 `[출처: package-lock.json]` |

확인 명령:

```bash
npm test                 # 보안 회귀 시험 포함
npm run lint
npm audit                # 취약점 0건이어야 함
npm audit signatures     # 패키지 서명
```

### 남은 한계

- 마스킹과 위험 명령 검사는 알려진 형식을 찾는 방식이라 **완벽하지 않습니다.** 중요한 값은 직접 지우고, 스크립트는 읽은 뒤 실행하세요.
- Redis를 연결하지 않으면 호출 제한은 서버 인스턴스별로만 동작합니다. 공개 서비스라면 Redis와 Vercel Firewall을 함께 쓰세요.
- 과거 커밋에 `node_modules`가 들어 있습니다. 개인키 형식의 파일이 보이지만 라이브러리의 시험용 키입니다.

## 4. 자주 만나는 문제

**"키가 올바르지 않거나 권한이 없습니다"**
키를 발급한 회사의 화면에서 키 상태와 사용 한도를 확인합니다. `sk-`로만 시작하는 키는 회사를 직접 골라야 합니다.

**연동이 "설정 필요"로 나옴**
`.env.example`의 값을 Vercel 환경변수에 넣고 다시 배포합니다. 비밀번호는 12자, `SESSION_SECRET`은 32자 이상이어야 합니다.

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"   # SESSION_SECRET, ALERT_WEBHOOK_TOKEN 만들기
```

**알림 수신 시험**

```bash
curl -X POST https://<사이트>/api/alerts \
  -H "Authorization: Bearer <ALERT_WEBHOOK_TOKEN>" -H "Content-Type: application/json" \
  -d '{"alerts":[{"status":"firing","labels":{"alertname":"test","severity":"info"}}]}'
```

**`vite`를 찾을 수 없음**
개발 의존성이 빠진 설치입니다. `npm ci --ignore-scripts --include=dev`로 다시 설치합니다.

**배포했는데 이전 화면이 보임**
이전 서비스 워커가 남은 경우입니다. 탭을 모두 닫고 다시 열거나, 개발자 도구 > Application > Service Workers에서 Unregister를 누릅니다.

**포트가 이미 사용 중(EADDRINUSE)**
다른 프로그램이 쓰는 포트입니다. 다른 번호로 띄웁니다.

```powershell
$env:PORT=3010; npm run local
```

**push가 403으로 거부됨**
다른 GitHub 계정으로 로그인된 상태입니다. 저장소 주인 계정을 주소에 적습니다.

```bash
git push https://Mattyoo1@github.com/Mattyoo1/L3-Troubleshooting-AI-Agent.git <브랜치>
```
