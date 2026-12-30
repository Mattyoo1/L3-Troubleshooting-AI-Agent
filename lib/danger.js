// 되돌리기 어려운 명령을 찾는다. 막는 것이 아니라 확인을 받기 위한 검사다.
const RULES = [
  /\brm\s+(?=(?:-\S{1,40}\s{1,8}){0,12}(?:-[a-z]{0,20}r|--recursive))(?=(?:-\S{1,40}\s{1,8}){0,12}(?:-[a-z]{0,20}f|--force))/i,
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
  /\b(curl|wget)\b[^|\n]*\|\s*(sudo\s+)?(ba|z|da)?sh\b/i,
  /:\(\)\s*\{.*\};\s*:/,
];

// 주석과 줄 이어쓰기(\)를 정리한 뒤 한 줄씩 본다.
export function findDangerousLines(text) {
  if (!text) return [];
  return String(text).replace(/\r/g, '').replace(/\\\n/g, ' ').split('\n')
    .filter((line) => !/^\s*(#|\/\/|\[(INFO|SUCCESS|ERROR)\])/.test(line) && RULES.some((r) => r.test(line)));
}
export const isDangerousCommand = (text) => findDangerousLines(text).length > 0;
