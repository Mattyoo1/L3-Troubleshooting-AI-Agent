// 되돌리기 어려운 명령을 찾는다. 막는 것이 아니라 확인을 받기 위한 검사다.
const RULES = [
  /\brm['"]?\s+(?:-\S{1,40}\s{1,8}){0,12}(?:-[a-z]{0,20}r|--recursive)/i,
  /(-exec(dir)?|xargs)\s+(-\S{1,20}\s+){0,6}(sudo\s+)?(\/\S{1,40}\/)?(rm|shred|unlink)\b/i,
  /\brm\s+(?:-\S{1,40}\s{1,8}){0,12}(?:\/|~|\*)(?:\s|$|\*)/i,
  /\bfind\b.*\s-delete\b/i,
  /\bdd\s+.*\bof=/i,
  /\bmkfs(\.\w+)?\b/i,
  /\b(shred|wipefs|fdisk|parted|sgdisk|blkdiscard)\s/i,
  /\b(pv|vg|lv)remove\b/i,
  />\s*\/dev\/(sd|nvme|vd|xvd)/i,
  /\b(shutdown|poweroff|halt|reboot|init\s+[06])\b/i,
  /\bsystemctl\s+(stop|disable|mask|poweroff|reboot)\b/i,
  /\bkubectl\b.*\b(delete|drain|replace\s+.*--force|cordon)\b/i,
  /\bkubectl\b.*\bscale\b.*--replicas[= ]0\b/i,
  /\bkubeadm\s+reset\b/i,
  /\bhelm\s+(\S+\s+)*(uninstall|delete|rollback)\b/i,
  /\bvault\b.*\b(operator\s+(init|seal|rekey|rotate)|delete|destroy|(secrets|auth)\s+disable|lease\s+revoke|token\s+revoke)\b/i,
  /\bdocker(\s+|-)compose\b.*\bdown\b.*(\s-v\b|--volumes|--rmi)/i,
  /\bdocker\s+((volume|network|image|container|system|builder)\s+(rm|prune)|rm\s+-\S*f|rmi)\b/i,
  /\bterraform\s+(\S+\s+)*(destroy|state\s+rm)\b/i,
  /\bterraform\s+(\S+\s+)*apply\b.*-auto-approve/i,
  /\bDROP\s+(DATABASE|SCHEMA|TABLE|USER|INDEX|VIEW)\b/i,
  /\bTRUNCATE\s+(TABLE\s+)?[\w`".]+/i,
  /\bDELETE\s+FROM\s+[\w`".]+\s*(;|$|WHERE\s+1\s*=\s*1)/im,
  /\bUPDATE\s+[\w`".]+\s+SET\b(?![^;]*\bWHERE\b)/i,
  /\bRESET\s+(MASTER|SLAVE\s+ALL|REPLICA\s+ALL)\b/i,
  /\bFLUSH(ALL|DB)\b/i,
  /\bgit\s+push\b.*(\s-f\b|--force)/i,
  /\bgit\s+(reset\s+--hard|clean\s+-\S*f)/i,
  /\b(iptables|nft)\b.*(\s-F\b|\bflush\b)/i,
  /\bchmod\s+(-\S+\s+)*777\s+\//i,
  /\|\s{0,8}(sudo\s+(-\S{1,20}\s+){0,6})?(env\s+)?(\/\S{1,40}\/)?((ba|z|da|k)?sh|python[\d.]{0,5}|perl|ruby|node|php)\b/i,
  /\b((ba|z|da|k)?sh|source|eval|python[\d.]{0,5})\b[^\n]{0,60}(<\(|\$\(|`)\s{0,8}(curl|wget)\b/i,
  /\b(curl|wget)\b[^\n]{0,1500}[;&]\s{0,8}(sudo\s+)?(ba|z|da)?sh\s/i,
  /\baws\b[^\n]{0,300}\b(rm|rb|delete-\w|terminate-instances)/i,
  /\b(gcloud|az)\b[^\n]{0,300}\bdelete\b/i,
  /\betcdctl\b[^\n]{0,300}\s(del|snapshot\s+restore)\b/i,
  /\bservice\s+\S{1,60}\s+stop\b/i,
  /\b(zpool|zfs)\s+destroy\b/i,
  /\bcrontab\s+(-\S{1,20}\s+){0,4}-r\b/i,
  /\bgit\s+push\b[^\n]{0,200}\s\+\S/i,
  /\bALTER\s+TABLE\b[^;]{0,500}\bDROP\b/i,
  /\bstate\s{0,8}[:=]\s{0,8}["']?absent\b/i,
  /:\(\)\s*\{.*\};\s*:/,
];

const MAX_LINE = 2000;
const SQL = /^\s*(DELETE|UPDATE|DROP|TRUNCATE|ALTER)\b/i;

// 줄 이어쓰기(\, 줄 끝의 |)와 여러 줄 SQL을 한 줄로 이어 본다.
// 목록으로 찾는 방식이라 모든 위험을 찾지는 못한다. 경고가 없다고 안전한 것은 아니다.
export function findDangerousLines(text) {
  if (!text) return [];
  const out = [];
  let sql = '';
  const lines = String(text).replace(/\r/g, '').replace(/\\\n/g, ' ').replace(/\|[ \t]*\n/g, '| ').split('\n');
  for (const line of lines) {
    if (/^\s*(#|\[(INFO|SUCCESS|ERROR)\])/.test(line)) continue;
    // 지나치게 긴 줄은 검사하다 화면이 멈출 수 있어 바로 확인 대상으로 본다.
    if (line.length > MAX_LINE) { out.push(`${line.slice(0, 200)} …`); sql = ''; continue; }
    if (sql || (SQL.test(line) && !line.includes(';'))) {
      sql = `${sql}${sql ? ' ' : ''}${line.trim()}`.slice(0, MAX_LINE);
      if (line.includes(';') || !line.trim()) { if (RULES.some((r) => r.test(sql))) out.push(sql); sql = ''; }
      continue;
    }
    if (RULES.some((r) => r.test(line))) out.push(line);
  }
  if (sql && RULES.some((r) => r.test(sql))) out.push(sql);
  return out;
}
export const isDangerousCommand = (text) => findDangerousLines(text).length > 0;
