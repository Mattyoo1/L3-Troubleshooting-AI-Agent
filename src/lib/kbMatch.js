// 로그와 KB 연결. 고유한 단서는 3점, 흔한 단서는 1점이며 3점부터 일치로 본다.
const S = {
  'TS-LINUX-001': [[/xrdp/, /polkit/, /black\s?screen/], [/gnome.session/]],
  'TS-UBUNTU-002': [[/vsftpd/, /500 oops/], [/passive mode/, /\bftp\b/]],
  'TS-TOMCAT-003': [[/catalina\.out/, /ghost file/], [/tomcat/, /no space left/, /\bnas\b/, /catalina/]],
  'TS-K8S-004': [[/kubespray/, /x509.*(certificate|unknown authority)/], [/x509/, /kubeadm/, /apiserver/, /:6443/]],
  'TS-NCP-005': [[/ncloud/, /invalidserverimageproductcode/], [/terraform/]],
  'TS-DB-006': [[/thread_concurrency/, /mysql_install_db/], [/binlog/, /mysqld|mariadb/]],
  'TS-DB-007': [[/errno: 1593/, /masterha/], [/server[-_]id/, /\bmha\b/, /\bslave\b/, /replication/]],
  'TS-DB-008': [[/skip-grant/, /tablespace.*(missing|discard)/], [/usepam/, /innodb/, /tablespace/]],
  'TS-IDE-009': [[/remote-ssh/, /icacls/], [/vscode/, /permission denied \(publickey/]],
  'TS-WEB-010': [[/ghostcat/, /mod_jk/, /secretrequired/], [/\bajp\b/, /tomcat/]],
  'TS-API-011': [[/enotfound/, /uri malformed/, /getaddrinfo/], [/base_url/, /\bdns\b/]],
  'TS-API-012': [[/proxy_set_header/, /authorization header/], [/\b401\b/, /unauthorized/, /\bjwt\b/, /bearer/]],
};
const words = (s) => new Set(String(s || '').toLowerCase().match(/[a-z][a-z0-9_.-]{3,}|[가-힣]{2,}/g) || []);

export function matchKb(log, entries) {
  const text = String(log || '').toLowerCase();
  const seen = words(text);
  let best = null;
  for (const e of entries) {
    let score = 0;
    if (S[e.id]) {
      const [strong, weak] = S[e.id];
      score = strong.filter((r) => r.test(text)).length * 3 + weak.filter((r) => r.test(text)).length;
    } else {
      // 승인해서 추가한 KB: 제목의 단어가 3개 이상, 그리고 60% 이상 로그에 있어야 한다.
      const t = [...words(e.title)];
      const hit = t.filter((w) => seen.has(w)).length;
      if (hit >= 3 && hit / t.length >= 0.6) score = hit;
    }
    if (score >= 3 && score > (best?.score || 0)) best = { score, entry: e };
  }
  return best?.entry || null;
}

// KB가 늘어도 질문과 가까운 것만 AI에 보낸다.
export function relevantKb(question, entries, max = 12) {
  if (entries.length <= max) return entries;
  const q = words(question);
  return entries.map((e) => ({ e, n: [...words(`${e.title} ${e.rootCause}`)].filter((w) => q.has(w)).length }))
    .sort((a, b) => b.n - a.n).slice(0, max).map((x) => x.e);
}
