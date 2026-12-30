import { useCallback, useEffect, useMemo, useState } from 'react';
import { loadConnections, saveConnections } from './keyStore.js';

const EMPTY = { active: '', remember: false, items: {} };

export function useConnections() {
  const [connections, setConnections] = useState(EMPTY);
  useEffect(() => { loadConnections().then((c) => { if (c?.items) setConnections(c); }).catch(() => {}); }, []);
  const update = useCallback((next) => { setConnections(next); saveConnections(next).catch(() => {}); }, []);
  const ai = useMemo(() => {
    const item = connections.items[connections.active];
    return item ? { provider: connections.active, key: item.key, model: item.model } : null;
  }, [connections]);
  return { connections, update, ai };
}

// 브라우저에 남기는 앱 데이터(키는 여기에 넣지 않는다)
export function useStored(name, initial) {
  const [value, setValue] = useState(() => { try { return JSON.parse(localStorage.getItem(name)) ?? initial; } catch { return initial; } });
  useEffect(() => { try { localStorage.setItem(name, JSON.stringify(value)); } catch { /* 저장 공간이 없으면 이번 화면에서만 쓴다 */ } }, [name, value]);
  return [value, setValue];
}
