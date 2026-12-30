export function errorText(e) {
  if (e?.status === 401) return '키가 올바르지 않거나 권한이 없습니다. 연결 설정을 확인하세요.';
  if (e?.status === 429) return '요청이 많습니다. 잠시 뒤 다시 시도하세요.';
  if (e?.status === 0) return '인터넷에 연결되지 않았습니다.';
  if (e?.status === 504 || e?.status === 502) return '제공 기관이 응답하지 않습니다. 잠시 뒤 다시 시도하세요.';
  return e?.message || '처리하지 못했습니다.';
}
