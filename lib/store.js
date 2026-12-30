import { Redis } from '@upstash/redis';

const url = process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL;
const token = process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN;

// 설정하지 않으면 null. 저장이 필요한 기능은 "연동 안 됨"으로 표시된다.
export const redis = url && token ? new Redis({ url, token }) : null;
