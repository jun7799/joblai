/**
 * JobLai 采集策略 — config.json 白名单读写（前端面板 / DSH 对话共用）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '../../../..');
const CONFIG_PATH = path.join(ROOT, 'config.json');

/** 策略字段白名单：key → { get(config), set(config, value), 校验 } */
export const STRATEGY_FIELDS = {
  keywords:        { label: '搜索关键词', type: 'string[]', min: 1, max: 10 },
  cities:          { label: '城市', type: 'string[]', min: 1, max: 8 },
  max_per_city:    { label: '每城市抓取上限', type: 'int', min: 5, max: 100 },
  min_salary_k:    { label: '薪资下限(K, 0=关)', type: 'int', min: 0, max: 100 },
  exclude_keywords:{ label: '标题排除词', type: 'string[]', max: 20 },
  match_auto:      { label: '采集后自动LLM匹配', type: 'bool' },
  greet_daily_limit:{ label: '打招呼每日上限', type: 'int', min: 1, max: 50 },
};

export function readStrategy(config) {
  const s = config.search || {}, m = config.match || {}, g = config.greet || {};
  return {
    keywords: s.keywords || [],
    cities: s.cities || [],
    max_per_city: Number(s.max_per_city) || 30,
    min_salary_k: Number(s.min_salary_k) || 0,
    exclude_keywords: s.exclude_keywords || [],
    match_auto: m.auto !== false,
    greet_daily_limit: Number(g.daily_limit) || 20,
  };
}

/** 写入（部分字段），返回 { ok, strategy } 或 { ok:false, error }；直接落盘 config.json */
export function writeStrategy(patch) {
  const cfg = fs.existsSync(CONFIG_PATH) ? JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8')) : {};
  const out = {};
  for (const [k, v] of Object.entries(patch || {})) {
    const spec = STRATEGY_FIELDS[k];
    if (!spec) return { ok: false, error: `未知策略项: ${k}（可用: ${Object.keys(STRATEGY_FIELDS).join(', ')}）` };
    let val = v;
    if (spec.type === 'string[]') {
      val = Array.isArray(v) ? v : String(v).split(/[,，]/).map(x => x.trim()).filter(Boolean);
      if (spec.min && val.length < spec.min) return { ok: false, error: `${spec.label}至少 ${spec.min} 项` };
      if (spec.max && val.length > spec.max) return { ok: false, error: `${spec.label}最多 ${spec.max} 项` };
    } else if (spec.type === 'int') {
      val = parseInt(v); if (Number.isNaN(val)) return { ok: false, error: `${spec.label}须为数字` };
      if (val < spec.min || val > spec.max) return { ok: false, error: `${spec.label}范围 ${spec.min}-${spec.max}` };
    } else if (spec.type === 'bool') {
      val = v === true || v === 'true' || v === 1 || v === '1' || v === '开' || String(v).includes('开');
    }
    out[k] = val;
  }
  // 合并进 config 结构
  cfg.search = { ...(cfg.search || {}) };
  cfg.match = { ...(cfg.match || {}) };
  cfg.greet = { ...(cfg.greet || {}) };
  if ('keywords' in out) cfg.search.keywords = out.keywords;
  if ('cities' in out) cfg.search.cities = out.cities;
  if ('max_per_city' in out) cfg.search.max_per_city = out.max_per_city;
  if ('min_salary_k' in out) cfg.search.min_salary_k = out.min_salary_k;
  if ('exclude_keywords' in out) cfg.search.exclude_keywords = out.exclude_keywords;
  if ('match_auto' in out) cfg.match.auto = out.match_auto;
  if ('greet_daily_limit' in out) cfg.greet.daily_limit = out.greet_daily_limit;
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2) + '\n', 'utf-8');
  return { ok: true, updated: out, strategy: readStrategy(cfg) };
}
