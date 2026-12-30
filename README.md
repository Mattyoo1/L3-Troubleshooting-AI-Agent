# L3 Troubleshooting AI Agent

인프라 장애 로그를 넣으면 과거 사례(KB)를 찾거나 AI가 원인과 조치를 제안하는 웹앱(PWA)입니다.

## AI 연결

화면 오른쪽 위 **AI 연결**에 API 키를 넣으면 회사를 알아내고, 그 키로 쓸 수 있는 모델 목록을 불러옵니다.
지원: Google Gemini, OpenAI, Anthropic Claude, OpenRouter, Groq, xAI, DeepSeek, Mistral.
키 모양만으로 회사를 알 수 없으면 직접 고릅니다.

- 키는 이 서버를 거쳐 해당 AI 회사로만 전달하며 서버에 저장하지 않습니다.
- 기본은 탭을 닫으면 지워집니다. "이 기기에 기억"을 켜면 암호화해 브라우저에 저장합니다.
- IP, 비밀번호, 키, 개인정보로 보이는 값은 보내기 전에 가립니다. 모든 형태를 찾지는 못합니다.

## 실제 연동

`.env.example`의 값을 Vercel 환경변수에 넣은 기능만 켜집니다. 넣지 않은 기능은 화면에 "설정 필요"로 표시됩니다.

| 기능 | 필요한 것 |
|---|---|
| 관리자 로그인 | `ADMIN_PASSWORD`, `SESSION_SECRET` |
| 알림 저장, 공유 KB, 서버 전체 호출 제한 | Upstash Redis |
| Grafana/Alertmanager 알림 수신 | 위 두 가지와 `ALERT_WEBHOOK_TOKEN` |
| Slack, 메일 전송 | `SLACK_WEBHOOK_URL` / Resend 설정 |
| 원격 복구 | 관리자 로그인과 AWX 설정 |

원격 복구는 `AWX_TEMPLATES`에 적은 AWX Job Template만 실행합니다. AI가 만든 스크립트는 서버로 보내지 않습니다.
AWX 토큰에는 해당 템플릿의 실행 권한만 주세요.

## 개발

```bash
npm ci
npm test
npm run lint
npm run build
npm run local   # http://localhost:3000 (화면과 /api를 함께 실행)
```

수정 내용과 문제 해결 방법은 [TROUBLESHOOTING.md](TROUBLESHOOTING.md)에 있습니다.
앱별 브랜치: `language-exchange`(말벗), `investment-tech`(머니보드)
