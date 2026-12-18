// my-brain 도구 4판 (2026-12-18). 세컨브레인에서 찾기와, 스킬이 셸(bash · PowerShell) 대신 쓰는 작은 명령.
// 읽기만 한다. 파일을 쓰지 않고 인터넷에 연결하지 않는다.
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { join } from 'node:path';
const M_core_js = (() => {
// 문서 · 파일 속성 · 목록을 읽고, 고친 곳만 바꾸는 규칙. 화면과 컴퓨터 파일을 모르므로 node로 그대로 시험한다.
/** 자료는 이 다섯 가지 중 꼭 하나다. 문서에 적지 않고 놓인 자리로 정한다(kindOf) */
const KINDS = ['외부데이터', '자료-폴더', '자료-파일', '컨텍스트', '지침'];
/** 뷰의 '데이터': 전체 = 다섯 종류 모두, 외부데이터 = 받아 온 것, 파일 = 자료-폴더 + 자료-파일 */
const TARGETS = { 전체: KINDS, 외부데이터: ['외부데이터'], 파일: ['자료-폴더', '자료-파일'] };
/** 외부데이터가 온 곳 */
const SOURCES = ['메일', '일정', '메신저', '저장소'];
/** 폴더째 한 건으로 보는 것 */
const BUNDLES = ['스킬', '코드', 'HTML'];
/** 커넥터로 받은 것 = 외부데이터, 스킬 · 코드 · HTML 폴더 = 자료-폴더, AI가 따르는 글 = 지침, 나를 설명하는 글 = 컨텍스트, 나머지 = 자료-파일 */
const kindOf = (path, written = '', bundle = '') => ['AGENTS.md', '목록.yaml'].includes(path) ? '지침' : path.startsWith('외부데이터/') ? '외부데이터' : bundle ? '자료-폴더' : written === '컨텍스트' ? '컨텍스트' : '자료-파일';
/** 3판까지는 종류에 "메일" · "스킬"처럼 적었다. 그때 저장한 뷰와 찾기 조건을 지금 이름으로 바꾼다 */
function filterNow(filter = {}) {
  const was = filter.종류 ?? [], old = v => SOURCES.includes(v) ? '외부데이터' : BUNDLES.includes(v) ? '자료-폴더' : ['문서', '파일'].includes(v) ? '자료-파일' : v;
  if (was.every(v => old(v) === v)) return filter; const { 종류: _, ...rest } = filter;
  return was.every(v => SOURCES.includes(v)) ? { ...rest, 출처: was } : was.every(v => BUNDLES.includes(v)) ? { ...rest, 형식: was } : { ...rest, 종류: [...new Set(was.map(old))] };
}
const STATUSES = ['진행 중', '보류', '완료'];
/** 맞는 프로젝트가 없는 자료가 가는 곳 */
const ETC = '기타';
/** 여러 개를 적는 칸 */
const MANY = ['프로젝트', '고객', '태그', '링크', '확인할 곳'];
/** AI가 고르는 칸. 내가 정한 값(설정/고친것.json)과 같을 때만 검정이고 나머지는 회색이다 */
const AI_FIELDS = { 문서: ['프로젝트', '고객', '요약', '링크'], 파일: ['프로젝트', '고객', '요약', '태그'], 지침: [], 프로젝트: ['상태', '시작일', '종료일', '고객', '다음 할 일', '요약'], 뷰: ['요약'] };

const pad = n => String(n).padStart(2, '0');
const dayOf = value => { const d = new Date(value); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const timeOf = value => { const d = new Date(value); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const addDays = (day, n) => { const [y, m, d] = day.split('-').map(Number); return dayOf(new Date(y, m - 1, d + n)); };
const oneLine = value => String(value ?? '').replace(/\s+/g, ' ').trim();
const asList = v => (Array.isArray(v) ? v : [v]).map(oneLine).filter(Boolean);
const fit = (field, v) => MANY.includes(field) ? [...new Set(asList(v))] : oneLine([v].flat()[0]);
const same = (a, b) => asList(a).join('\n') === asList(b).join('\n');

/* ── 문서 한 장: 맨 위 속성(YAML) + 본문 ── */
const HEAD = /^﻿?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/;
const PLAIN = /^(\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?|메일|일정|메신저|저장소|문서|컨텍스트|외부데이터|자료-파일|자료-폴더|지침)$/;
/** 글자 값은 따옴표로 감싼다. 감싸지 않으면 " #" 뒤가 메모로 읽혀 제목이 잘린다 */
const yamlValue = v => Array.isArray(v) ? `[${asList(v).map(x => JSON.stringify(x)).join(', ')}]` : (s => !s || PLAIN.test(s) ? s : JSON.stringify(s))(oneLine(v));
function readValue(raw) {
  const v = raw.trim();
  if (v.startsWith('"')) try { return JSON.parse(v); } catch { return v.replace(/^"|"$/g, ''); }
  if (v.startsWith("'")) return v.slice(1, -1).replaceAll("''", "'");
  if (v.startsWith('[') && v.endsWith(']')) return (v.slice(1, -1).match(/\s*(?:"(?:[^"\\]|\\.)*"|'[^']*'|[^,]+)/g) ?? []).map(readValue).filter(x => x !== '');
  return v;
}
function parseDoc(text) {
  const m = HEAD.exec(text), fields = {};
  if (!m) return { fields, body: text.trim() };
  let key = null;
  for (const line of m[1].split(/\r?\n/)) {
    const pair = /^([^\s:#-][^:]*):(?:[ \t]+(.*))?$/.exec(line), item = /^\s*-\s+(.*)$/.exec(line);
    if (pair) { key = pair[1].trim().normalize('NFC'); const v = (pair[2] ?? '').trim(); fields[key] = /^[>|][+-]?$/.test(v) ? '' : ['제목', '요약'].includes(key) && v.startsWith('[') ? v : readValue(v); }
    else if (item && key) fields[key] = [...(Array.isArray(fields[key]) ? fields[key] : []), readValue(item[1])];
    else if (/^\s+\S/.test(line) && key && typeof fields[key] === 'string') fields[key] = oneLine(`${fields[key]} ${line}`);
  }
  return { fields, body: text.slice(m[0].length).trim() };
}
/** 고친 칸의 줄만 바꾼다. 나머지 줄과 본문은 한 글자도 건드리지 않는다 */
function patchDoc(text, changes) {
  const m = HEAD.exec(text), lines = m ? m[1].split(/\r?\n/) : [];
  for (const [k, v] of Object.entries(changes)) {
    const line = `${k}: ${yamlValue(v)}`.trimEnd(), at = lines.findIndex(l => l.normalize('NFC').startsWith(`${k}:`));
    if (at < 0) { lines.push(line); continue; }
    let n = 1; while (at + n < lines.length && /^(\s+\S|-\s)/.test(lines[at + n])) n++;
    lines.splice(at, n, line);
  }
  return `---\n${lines.join('\n')}\n---\n${m ? text.slice(m[0].length) : `\n${text}`}`;
}
/** 속성만 YAML 글로. 화면에서 그대로 고칠 때 쓴다 */
const toYaml = (fields, keys) => keys.map(k => `${k}: ${yamlValue(MANY.includes(k) ? asList(fields[k]) : fields[k])}`.trimEnd()).join('\n');
function replaceBody(text, body) { const m = HEAD.exec(text); return `${m ? `${m[0].trimEnd()}\n\n` : ''}${body.trim()}\n`; }

/* ── 파일속성.jsonl: 파일마다 한 줄 ── */
const json = line => { try { const v = JSON.parse(line); return v && typeof v === 'object' ? v : null; } catch { return null; } };
const parseFiles = text => text.split(/\r?\n/).map(json).filter(v => v?.경로).map(v => ({ ...v, 경로: v.경로.normalize('NFC') }));
/** changes가 null이면 그 줄을 뺀다. 다른 줄은 그대로 둔다 */
function patchFiles(text, path, changes) {
  let found = false;
  const lines = text.split(/\r?\n/).flatMap(line => { const v = json(line); if (v?.경로?.normalize('NFC') !== path) return [line]; found = true; return changes ? [JSON.stringify({ ...v, ...changes })] : []; });
  while (lines.length && !lines.at(-1).trim()) lines.pop();
  if (!found && changes) lines.push(JSON.stringify({ 경로: path, ...changes }));
  return lines.length ? `${lines.join('\n')}\n` : '';
}

/* ── 폴더째 한 건: 스킬 · 코드베이스 · HTML 묶음은 안의 파일을 하나씩 보지 않고 폴더 한 줄로 본다 ── */
const CODE = /\.(m?js|cjs|jsx|tsx?|py|rb|go|rs|java|kt|swift|php|sh|vue|svelte)$/i, CODE_MARK = /^(package\.json|pyproject\.toml|requirements\.txt|cargo\.toml|go\.mod|composer\.json|\.git)$/i;
const PART = /\.(css|m?js|woff2?|ttf|otf|png|jpe?g|gif|webp|svg|mp4|webm|mp3|json)$/i, PART_DIR = /^(assets?|images?|img|css|js|fonts?|static|media|public)$/i, PAPER = /\.(pdf|docx?|pptx?|xlsx?|hwpx?|md|txt|csv)$/i;
/** 폴더 바로 안의 이름들만 보고 정한다. files · dirs = 이름 목록, skillDirs = skills/ 안에 SKILL.md가 있는 폴더가 있는지. 묶음이 아니면 빈 글 */
function bundleKind(files, dirs = [], skillDirs = false) {
  if (files.includes('SKILL.md') || skillDirs) return '스킬';
  const code = files.filter(f => CODE.test(f)).length; if ([...files, ...dirs].some(f => CODE_MARK.test(f)) || code >= 2 && code * 2 >= files.length) return '코드';
  if (!files.some(f => /\.html?$/i.test(f))) return '';
  // 이름이 index.html이면 묶음. 아니면 함께 쓰는 그림 · 글꼴이 있고 다른 문서가 섞여 있지 않을 때만
  return files.some(f => /^index\.html?$/i.test(f)) || (files.some(f => PART.test(f)) || dirs.some(d => PART_DIR.test(d))) && !files.some(f => PAPER.test(f) && !/^readme/i.test(f)) ? 'HTML' : '';
}
/** 사람이 '폴더로 인덱싱'으로 묶은 폴더들. 파일속성.jsonl의 그 폴더 줄에 "폴더만": true로 적는다 */
const FOLDED = '폴더만';
const foldedIn = rows => new Set(rows.filter(r => r[FOLDED] === true).map(r => r.경로));
/** 그 줄에 속성이 하나라도 적혀 있는지 */
const hasFields = row => !!row && Object.keys(row).some(k => ![FOLDED, '경로'].includes(k));
/** 폴더를 걸어가며 쓰는 판정: 저절로 묶이는 폴더면 그 형식, 사람이 묶은 폴더면 파일 모음 */
const foldKind = (path, folded, ...names) => bundleKind(...names) || (folded.has(path) ? '파일 모음' : '');
/** 고른 자료들이 함께 든 가장 안쪽 폴더. 파일/ 바로 아래뿐이면 첫 자료의 폴더, 그것도 없으면 빈 글 */
function folderFor(paths) {
  const up = p => p.split('/').slice(0, -1), all = paths.filter(p => p.startsWith('파일/')).map(up); if (!all.length) return '';
  const same = all.reduce((a, b) => a.slice(0, a.findIndex((v, i) => v !== b[i]) < 0 ? a.length : a.findIndex((v, i) => v !== b[i]))), best = same.length > 1 ? same : all.find(p => p.length > 1) ?? []; return best.join('/');
}
/** 묶음을 소개하는 글 */
const coverOf = files => ['SKILL.md', 'README.md', 'readme.md', 'index.html'].find(n => files.includes(n)) ?? files.find(f => /\.html?$/i.test(f)) ?? '';
/** 묶음 폴더에 아직 속성 줄이 없으면 안의 파일에 적어 둔 속성을 모아 쓴다 */
function bundleFields(rows, path) {
  const own = rows.find(r => r.경로 === path); if (own) return own;
  const inner = rows.filter(r => r.경로.startsWith(`${path}/`)); if (!inner.length) return null;
  const all = k => [...new Set(inner.flatMap(r => asList(r[k])))], days = k => inner.map(r => oneLine(r[k])).filter(Boolean).sort(), projects = all('프로젝트');
  return { 경로: path, 날짜: days('날짜')[0] ?? '', 수정일: days('수정일').at(-1) ?? '', 프로젝트: projects.length > 1 ? projects.filter(v => v !== ETC) : projects, 고객: all('고객'), 요약: '', 태그: all('태그').slice(0, 3), 물려받음: true };
}

/* ── 목록.yaml: 프로젝트 · 고객. 문서의 프로젝트 · 고객은 여기 있는 이름에서 고른다 ──
   모양은 구조기준.md 4절 하나뿐이다. 이름 줄은 "  - 이름:", 칸은 4칸, 요약 글은 6칸 들여 쓴다 */
const LISTS = { 프로젝트: ['이름', '상태', '시작일', '종료일', '고객', '다음 할 일', '요약', '요약 갱신', '확인할 곳'], 고객: ['이름', '메일 주소'] };
const LISTED = ['고객', '확인할 곳'], SPECIAL = /^$|^[\s[\]{}"'\-?&*!|>%@`#,:]|[:#]\s|\s#|:$|\s$/, plainText = (s, inList) => SPECIAL.test(s) || (inList && /[,[\]{}]/.test(s)) || /^(true|false|null|yes|no|on|off|~)$/i.test(s) || /^[\d.+-]+$/.test(s) ? JSON.stringify(s) : s;
const trimLines = v => String(v ?? '').replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
/** 칸 하나를 적을 줄들. 프로젝트의 요약은 늘 여러 줄(|-)로 적는다 */
function fieldLines(list, key, value, lead = '    ') {
  if (list === '프로젝트' && key === '요약') { const lines = trimLines(value); return lines.length ? [`${lead}${key}: |-`, ...lines.map(l => `      ${l}`)] : [`${lead}${key}:`]; }
  if (Array.isArray(value) || LISTED.includes(key)) { const v = asList(value); return [`${lead}${key}:${v.length ? ` [${v.map(x => plainText(x, true)).join(', ')}]` : ''}`]; }
  const v = oneLine(value); return [`${lead}${key}:${v ? ` ${/^\d{4}-\d{2}-\d{2}( \d{2}:\d{2})?$/.test(v) ? v : plainText(v)}` : ''}`];
}
const keyAt = line => /^(\s*)(- +)?(?:"([^"]+)"|([^\s:#"'\-[{][^:]*?))[ \t]*:(?:[ \t]+(.*))?$/.exec(line), blankLine = l => !l.trim() || /^\s*#/.test(l);
/** 낱말 뒤 " #"부터는 메모다 */
const bareValue = raw => { const v = raw.trim(); return /^["'[]/.test(v) ? v.replace(/(["'\]])\s+#.*$/, '$1') : v.replace(/(^|\s)#.*$/, '').trim(); };
/** 글을 항목으로 나눈다: { 프로젝트: [{ from, to, keys: { 칸: { from, to, value } } }] }. to는 끝 다음 줄 */
function scanLists(lines) {
  const out = {}; let name = null, item = null, field = null, deep = 0;
  const close = i => { if (field) field.to = i; field = null; }, shut = i => { close(i); if (item) item.to = i; item = null; };
  const indent = l => /^\s*/.exec(l)[0].length;
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].normalize('NFC');
    if (field?.block) { if (!l.trim() || indent(l) > field.indent) { field.lines.push(l); continue; } }
    if (blankLine(l)) continue;
    const m = keyAt(l), col = m && m[1].length + (m[2]?.length ?? 0);
    if (m && !m[2] && col === 0) { shut(i); name = (m[3] ?? m[4]).trim(); out[name] = { at: i, items: [], empty: bareValue(m[5] ?? '') }; continue; }
    if (!name) continue;
    if (m && m[2] && (!item || m[1].length <= deep)) { shut(i); item = { from: i, keys: {}, indent: col }; deep = m[1].length; out[name].items.push(item); }
    if (m && item && col === item.indent) {
      close(i); const raw = (m[5] ?? '').trim(); field = { from: i, indent: col, lines: [], block: /^[|>][+-]?$/.test(raw) ? raw[0] : '', raw: bareValue(raw) }; item.keys[(m[3] ?? m[4]).trim()] = field; continue;
    }
    const part = /^\s*-\s+(.*)$/.exec(l); if (!field) continue;
    if (part) (field.parts ??= []).push(readValue(bareValue(part[1]))); else field.raw = `${field.raw} ${l.trim()}`.trim();
  }
  shut(lines.length); for (const v of Object.values(out)) v.end = v.items.at(-1)?.to ?? v.at + 1;
  // 항목 끝의 빈 줄과 메모는 다음 것에 속한다
  for (const v of Object.values(out)) for (const it of v.items) { while (it.to > it.from + 1 && blankLine(lines[it.to - 1])) it.to--; for (const f of Object.values(it.keys)) f.to = Math.min(f.to, it.to); }
  return out;
}
function valueOfField(list, key, f) {
  if (f.block) { const own = f.lines.filter(l => l.trim()).map(l => l.trim()); return own.join(f.block === '>' ? ' ' : '\n'); }
  const v = f.parts ?? readValue(f.raw);
  if (LISTED.includes(key)) return (Array.isArray(v) ? v : String(v).split(',')).map(oneLine).filter(Boolean);
  if (Array.isArray(v)) return v.map(oneLine).join(', ');
  return list === '프로젝트' && key === '요약' ? trimLines(v).join('\n') : oneLine(v === '~' || v === 'null' ? '' : v);
}
function parseLists(text) {
  const found = scanLists(text.split(/\r?\n/));
  return Object.fromEntries(Object.keys(LISTS).map(name => [name, (found[name]?.items ?? []).map(it => Object.fromEntries(Object.entries(it.keys).map(([k, f]) => [k, valueOfField(name, k, f)]))).filter(r => r.이름)]));
}
/** 그 이름의 항목에서 바뀐 칸의 줄만 고친다. 없는 이름이면 항목을 더한다 */
function patchList(text, name, who, changes) {
  const lines = text.trim() ? text.replace(/\s+$/, '').split(/\r?\n/) : []; let found = scanLists(lines);
  if (!found[name]) { lines.push(`${name}:`); found = scanLists(lines); }
  const list = found[name], item = list.items.find(it => it.keys.이름 && valueOfField(name, '이름', it.keys.이름) === who);
  if (/^\[\s*\]$/.test(list.empty)) lines[list.at] = `${name}:`;
  if (!item) {
    const row = { ...(name === '프로젝트' ? { 상태: '', 시작일: '', 종료일: '', 고객: [], '다음 할 일': '', 요약: '' } : { '메일 주소': '' }), ...changes };
    let at = list.end; while (at > list.at + 1 && blankLine(lines[at - 1] ?? '')) at--;
    lines.splice(at, 0, ...fieldLines(name, '이름', who, '  - '), ...Object.entries(row).filter(([k]) => k !== '이름').flatMap(([k, v]) => fieldLines(name, k, v)));
    return `${lines.join('\n')}\n`;
  }
  const pad = ' '.repeat(item.indent);
  // 아래 줄부터 고쳐야 위의 줄 번호가 어긋나지 않는다
  const edits = Object.entries(changes).map(([k, v]) => { const f = item.keys[k], first = f?.from === item.from; return { from: f?.from ?? item.to, to: f?.to ?? item.to, put: fieldLines(name, k, v, first ? lines[item.from].slice(0, item.indent) : pad) }; });
  for (const e of edits.reverse().sort((a, b) => b.from - a.from)) lines.splice(e.from, e.to - e.from, ...e.put);
  return `${lines.join('\n')}\n`;
}
/** 같은 줄에서 이름만 바뀐 프로젝트 · 고객. 줄 수가 달라졌으면 이름 바꾸기로 보지 않는다 */
function renamedIn(before, after) {
  return Object.keys(LISTS).flatMap(field => {
    const was = before[field].map(r => r.이름), now = after[field].map(r => r.이름); if (was.length !== now.length) return [];
    return was.flatMap((from, i) => from !== now[i] && from !== '기타' && !now.includes(from) && !was.includes(now[i]) ? [{ field, from, to: now[i] }] : []);
  });
}
const emailsIn = v => asList(v).join(' ').toLowerCase().match(/[\w.+-]+@[\w.-]+\w/g) ?? [];
const SHARED = new Set(['gmail.com', 'naver.com', 'daum.net', 'hanmail.net', 'kakao.com', 'nate.com', 'outlook.com', 'hotmail.com', 'icloud.com', 'yahoo.com']);
/** 상대의 메일 주소로 찾은 고객들. 누구나 쓰는 메일은 주소 전체가 같아야 한다 */
function customersOf(people, lists) {
  const all = emailsIn(people);
  return lists.고객.filter(c => String(c['메일 주소'] ?? '').toLowerCase().split(/[\s,;]+/).map(k => k.replace(/^@/, '')).filter(Boolean).some(k => all.some(e => k.includes('@') ? e === k : !SHARED.has(k) && (e.endsWith(`@${k}`) || e.endsWith(`.${k}`))))).map(c => c.이름);
}

/* ── 회색과 검정 ──
   human = 설정/고친것.json {"외부데이터/…": {"프로젝트": {"값": ["가"], "날짜": "2026-12-14 10:20"}}, "프로젝트:이름": {…}}
   AI가 새 값을 쓰면 내가 정한 값과 달라지므로 저절로 회색으로 돌아간다 */
/** 여러 개를 적는 칸은 하나씩 본다: 내가 정한 것, 메일 주소로 찾은 고객, 첫 번째 링크(원래 글)는 검정이고 AI가 더한 것만 회색이다 */
function grayValues(item, field, human, known = []) {
  const value = asList(item.fields[field]); if (!(AI_FIELDS[item.type] ?? []).includes(field)) return [];
  const mine = human[item.key]?.[field], sure = [...asList(mine?.값), ...(field === '고객' ? known : field === '링크' ? value.slice(0, 1) : [])];
  return value.filter(v => !sure.includes(v));
}

/* ── 보기: 회색 값도 검정 값과 똑같이 거르고 묶는다 ── */
const valuesOf = (item, field) => asList(item.fields[field]);
function filterDocs(docs, conditions = {}, query = '') {
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean), on = Object.entries(conditions).filter(([, v]) => v.length);
  return docs.filter(d => on.every(([field, wanted]) => wanted.some(w => w === '' ? !valuesOf(d, field).length : valuesOf(d, field).includes(w)))
    && (!words.length || (text => words.every(w => text.includes(w)))([...Object.values(d.fields).flatMap(asList), d.body ?? ''].join(' ').toLowerCase())));
}
function groupDocs(docs, field, order = []) {
  const groups = new Map(), at = v => { const i = order.indexOf(v); return i < 0 ? order.length : i; };
  for (const d of docs) for (const v of valuesOf(d, field).length ? valuesOf(d, field) : ['']) groups.set(v, [...(groups.get(v) ?? []), d]);
  return [...groups].map(([value, list]) => ({ value, docs: list })).sort((a, b) => !a.value !== !b.value ? (a.value ? -1 : 1) : at(a.value) - at(b.value) || a.value.localeCompare(b.value, 'ko'));
}

/** 마지막 정리에서 알려야 할 문제. 없으면 빈 목록 */
const troubles = got => Object.entries(got?.커넥터 ?? {}).flatMap(([name, c]) => c.오류 ? [`${name}에서 받지 못함`] : [...(Number(c.빠짐) > 0 ? [`${name} ${c.빠짐}건 빠짐`] : []), ...(c.끝까지 === false ? [`${name}을(를) 끝까지 받지 못함`] : [])]);
/** 1회 한도에 닿아 다음 정리로 미룬 수 */
const waitingIn = got => Object.values(got?.커넥터 ?? {}).reduce((n, c) => n + (Number(c.대기) || 0), 0);
/** 문제가 있으면 그 커넥터가 어디까지 받았는지, 없으면 마지막 정리 시각 */
const gotUntil = got => { const bad = Object.values(got?.커넥터 ?? {}).filter(c => c.오류 || Number(c.빠짐) > 0 || c.끝까지 === false).map(c => oneLine(c.까지)).filter(Boolean).sort(); return bad[0] ?? oneLine(got?.['마지막 정리']); };

/* ── 기간 거르기 ── */
const PERIODS = ['이번 주', '이번 달', '지난 달', '최근 30일'];
function inPeriod(day, period, today) {
  if (!period) return true; const d = String(day ?? '').slice(0, 10); if (!d) return false;
  if (period === '최근 30일') return d >= addDays(today, -30) && d <= today;
  if (period === '이번 주') { const [y, m, n] = today.split('-').map(Number), from = addDays(today, -((new Date(y, m - 1, n).getDay() + 6) % 7)); return d >= from && d <= addDays(from, 6); }
  const month = period === '이번 달' ? today.slice(0, 7) : addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7); return d.startsWith(month);
}
/** 여러 개에 한 번에 적용한 뒤의 값. 프로젝트는 비지 않게 기타를 넣고, 다른 것이 있으면 기타를 뺀다 */
function bulkValue(field, now, { add = [], remove = [] }) {
  let next = [...new Set([...asList(now).filter(v => !remove.includes(v)), ...add])]; if (field !== '프로젝트') return next;
  if (next.length > 1) next = next.filter(v => v !== ETC); return next.length ? next : [ETC];
}

return { KINDS, TARGETS, SOURCES, BUNDLES, kindOf, filterNow, STATUSES, ETC, MANY, AI_FIELDS, dayOf, timeOf, addDays, oneLine, asList, fit, same, parseDoc, patchDoc, toYaml, replaceBody, parseFiles, patchFiles, bundleKind, FOLDED, foldedIn, hasFields, foldKind, folderFor, coverOf, bundleFields, LISTS, parseLists, patchList, renamedIn, customersOf, grayValues, valuesOf, filterDocs, groupDocs, troubles, waitingIn, gotUntil, PERIODS, inPeriod, bulkValue };
})();
const { parseDoc, parseFiles, parseLists, asList, oneLine, inPeriod, dayOf, PERIODS, bundleFields, coverOf, filterDocs, filterNow, foldedIn, foldKind, hasFields, kindOf, SOURCES, TARGETS } = M_core_js;

const VERSION = 4;
const HELP = `쓰는 법
  node find.mjs 맥락 "<질문 그대로>"
  node find.mjs 찾기 [낱말 …] [프로젝트=…] [고객=…] [종류=외부데이터|자료-폴더|자료-파일|컨텍스트|지침] [출처=메일|일정|메신저|저장소] [형식=스킬|코드|HTML] [태그=…] [뷰=저장한 뷰 이름] [기간=2026-12 | 2026-12-01~2026-12-14 | 이번 주 | 이번 달 | 지난 달 | 최근 30일] [--limit=20]
  node find.mjs 새파일                속성이 없는 새 파일. 스킬 · 코드 · HTML 묶음은 폴더 한 줄로 나온다
  node find.mjs 시각                  지금 시각(2026-12-15 09:00)
  node find.mjs 시간대                이 컴퓨터의 시간대(Asia/Seoul)
  node find.mjs 수정일 "<파일>"        파일이 고쳐진 날(2026-12-15)
  node find.mjs 같은지 "<파일1>" "<파일2>"   내용이 똑같으면 같음, 아니면 다름
  node find.mjs 판                    이 도구의 판`;
const nfc = s => String(s).normalize('NFC');
const say = text => process.stdout.write(`${text}\n`);
/** 멈출 때는 글을 다 쓴 뒤 끝나게 한다(Windows 터미널은 글을 나중에 쓴다) */
const HALT = Symbol('halt'), stop = text => { say(text); process.exitCode = 1; throw HALT; };
const exists = p => stat(p).then(() => true, () => false);
const read = p => readFile(p, 'utf8').then(t => nfc(t.replace(/^\uFEFF/, '')), () => '');

/** 작업폴더 안의 brain 폴더. 지금 폴더가 작업폴더면 여기, 아니면 ~/.my-brain.json이 가리키는 작업폴더 */
async function findRoot() {
  const here = process.cwd(), has = dir => exists(join(dir, '설정', '설정.json'));
  if (await has(join(here, 'brain'))) return join(here, 'brain');
  if (await has(here)) return here;
  let at = ''; try { at = JSON.parse(await read(join(homedir(), '.my-brain.json'))).폴더; } catch { /* 없음 */ }
  if (at && await exists(join(at, 'brain'))) return join(at, 'brain');
  return stop('세컨브레인 폴더를 찾지 못했습니다. "세컨브레인 만들어줘"라고 말해 주세요.');
}
/** 글(.md)과 폴더째 넣은 것(스킬 · 코드 · HTML 묶음, 사람이 묶은 폴더)을 모은다. 묶음은 폴더 한 건으로 보고 안의 파일을 따로 세지 않는다. all이면 다른 파일도 모은다 */
async function walk(root, dir, all = false, folded = new Set(), out = { docs: [], files: [], bundles: [] }, deep = 0) {
  const list = await readdir(join(root, dir), { withFileTypes: true }).catch(() => []), names = list.filter(e => e.isFile() && !e.name.startsWith('.')).map(e => nfc(e.name)), dirs = list.filter(e => e.isDirectory()).map(e => nfc(e.name));
  if (deep && !dir.startsWith('외부데이터')) {
    const inner = dirs.includes('skills') ? (await readdir(join(root, dir, 'skills'), { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory()).slice(0, 30) : [], skill = (await Promise.all(inner.map(e => exists(join(root, dir, 'skills', e.name, 'SKILL.md'))))).some(Boolean), kind = foldKind(nfc(dir), folded, names, dirs, skill);
    if (kind) { out.bundles.push({ path: nfc(dir), kind, cover: coverOf(names), inside: [...names, ...dirs.filter(d => !d.startsWith('.') && d !== 'node_modules').map(d => `${d}/`)] }); return out; }
  }
  for (const e of list) {
    if (e.name.startsWith('.') || ['desktop.ini', 'Thumbs.db'].includes(e.name)) continue;
    if (e.isDirectory()) await walk(root, `${dir}/${e.name}`, all, folded, out, deep + 1); else if (/\.md$/i.test(e.name)) out.docs.push(`${dir}/${e.name}`); else if (all) out.files.push(nfc(`${dir}/${e.name}`));
  }
  return out;
}
async function load(root) {
  const rows = parseFiles(await read(join(root, '파일속성.jsonl'))), [outer, own] = [await walk(root, '외부데이터'), await walk(root, '파일', false, foldedIn(rows))], paths = [...outer.docs, ...own.docs], items = [];
  for (let i = 0; i < paths.length; i += 64) items.push(...await Promise.all(paths.slice(i, i + 64).map(async p => { const { fields, body } = parseDoc(await read(join(root, p))), path = nfc(p), 종류 = kindOf(path, fields.종류), was = fields.출처 || fields.종류; return { path, fields: { ...fields, 종류, ...(종류 === '외부데이터' ? { 출처: SOURCES.includes(was) ? was : oneLine(fields.출처) } : {}) }, body }; })));
  for (const [path, at] of [['AGENTS.md', join(root, '..', 'AGENTS.md')], ['목록.yaml', join(root, '목록.yaml')]]) { const s = await stat(at).catch(() => null); if (s) items.push({ path, fields: { 종류: kindOf(path), 제목: path, 날짜: dayOf(s.mtimeMs), 수정일: dayOf(s.mtimeMs) }, body: await read(at) }); }
  for (const b of own.bundles) items.push({ path: b.path, fields: { ...bundleFields(rows, b.path), 종류: kindOf(b.path, '', b.kind), 형식: b.kind, 제목: b.path.split('/').pop() }, body: `${/\.md$/i.test(b.cover) ? parseDoc(await read(join(root, b.path, b.cover))).body : ''}\n${b.inside.join(' ')}` });
  for (const f of rows) if (!own.bundles.some(b => f.경로 === b.path || f.경로.startsWith(`${b.path}/`))) items.push({ path: f.경로, fields: { ...f, 종류: kindOf(f.경로), 제목: f.경로.split('/').pop() }, body: '' });
  return items;
}
/** 대시보드에서 저장한 뷰 */
const loadViews = async root => { try { const v = JSON.parse(await read(join(root, '설정/뷰.json'))).뷰; return Array.isArray(v) ? v.filter(x => oneLine(x?.이름)).map(x => ({ ...x, 거르기: filterNow(x.거르기) })) : []; } catch { return []; } };
const inView = (items, v) => filterDocs(items.filter(i => (TARGETS[v.데이터] ?? TARGETS.전체).includes(i.fields.종류)), v.거르기 ?? {}).filter(i => !PERIODS.includes(v.기간) || inPeriod(i.fields.날짜, v.기간, dayOf(Date.now())));
const viewText = v => [v.데이터 && v.데이터 !== '전체' && `데이터: ${v.데이터}`, ...Object.entries(v.거르기 ?? {}).filter(([, x]) => asList(x).length || x?.includes?.('')).map(([k, x]) => `${k}: ${x.map(y => y || '(비어 있음)').join(', ')}`), v.기간 && `기간: ${v.기간}`].filter(Boolean).join(' · ') || '모든 자료';

const dayText = i => oneLine(i.fields.날짜);
function when(day, period) {
  if (/^(이번|지난|최근)/.test(period)) return inPeriod(day, period.replace(/^(이번|지난)\s*/, '$1 ').replace(/^최근\s*30일$/, '최근 30일'), dayOf(Date.now()));
  const [from, to = from] = period.split('~').map(s => s.trim()), d = oneLine(day);
  return !!d && d.slice(0, from.length) >= from && (!to || d.slice(0, to.length) <= to);
}
const PERIOD = /^(\d{4}(-\d{2}(-\d{2})?)?(~(\d{4}(-\d{2}(-\d{2})?)?)?)?|이번 ?주|이번 ?달|지난 ?달|최근 ?30일)$/;
const bare = s => oneLine(s).toLowerCase().replace(/[\s·\-_.()]/g, '');

/** 제목 · 경로 → 속성 → 본문 순서. 같은 순서 안에서는 최근 것부터. need = 맞아야 하는 낱말 수 */
function search(items, words, conds, need = words.length) {
  const hits = [];
  for (const i of items) {
    if (!conds.every(([k, v]) => k === '기간' ? when(i.fields.날짜, v) : asList(i.fields[k]).some(x => bare(x) === bare(v)))) continue;
    const title = `${oneLine(i.fields.제목)} ${i.path}`.toLowerCase(), meta = Object.values(i.fields).flatMap(asList).join(' ').toLowerCase(), body = i.body.toLowerCase();
    const tiers = words.map(w => title.includes(w) ? 1 : meta.includes(w) ? 2 : body.includes(w) ? 3 : 0).filter(Boolean);
    if (tiers.length < need) continue;
    hits.push({ ...i, tier: Math.max(1, ...tiers), count: tiers.length });
  }
  return hits.sort((a, b) => b.count - a.count || a.tier - b.tier || dayText(b).localeCompare(dayText(a)) || a.path.localeCompare(b.path, 'ko'));
}
const short = (s, n) => s.length > n ? `${s.slice(0, n)}…` : s;
function line(i) {
  const f = i.fields, sum = oneLine(f.요약), state = oneLine(f.상태);
  return `${dayText(i) || '날짜 없음'} · ${oneLine(f.종류)}${f.출처 || f.형식 ? `(${oneLine(f.출처 || f.형식)})` : ''}${state ? `(${state})` : ''} · ${i.path}${sum ? ` — ${short(sum, 80)}` : ''}${i.tier === 3 ? ' [본문에서 찾음]' : ''}`;
}
function show(hits, limit, title = '') {
  say(`${title}${hits.length}건${hits.length > limit ? ` 중 ${limit}건만(더 보기 --limit=${Math.min(hits.length, limit * 5)})` : ''}`);
  for (const h of hits.slice(0, limit)) say(line(h));
}

const STOP = new Set(['관련', '확인', '정리', '현황', '상황', '어떻게', '어떤', '뭐야', '뭐', '있어', '찾아', '내용', '최근', '요약', '진행', '알려', '자료', '문서', '파일', '어디', '언제', '보여', '지금', '우리', '대해', '이번', '지난', '있지', '있나', '만든', '됐지', '됐나', '어디까지', '무슨', '얘기', '마지막', '전부', '모두']);
const stem = w => w.replace(/[?!.,"'“”‘’]/g, '').replace(/(에서|에게|으로|이랑|했어|됐어|해줘|은|는|이|가|을|를|의|에|과|와|랑|도|로|줘)$/, '');
function context(items, lists, question, limit, views = []) {
  const q = bare(question), words = [...new Set(question.split(/\s+/).map(stem).map(w => w.toLowerCase()).filter(w => w.length >= 2 && !STOP.has(w)))];
  /** 2 = 이름 전체가 질문에 있음, 1 = 이름의 낱말 2개 이상이나 첫 낱말(3자 이상)이 질문에 있음 */
  const score = name => { const b = bare(name); if (b.length >= 2 && q.includes(b)) return 2; const parts = oneLine(name).split(/[\s·\-_]+/).filter(p => p.length >= 2); return parts.length > 1 && (parts.filter(p => q.includes(bare(p))).length >= 2 || (bare(parts[0]).length >= 3 && q.includes(bare(parts[0])))) ? 1 : 0; };
  const best = rows => { const s = rows.map(r => [r, score(r.이름)]), top = Math.max(0, ...s.map(x => x[1])); return top ? s.filter(x => x[1] === top).map(x => x[0]) : []; };
  const projects = best(lists.프로젝트), customers = best(lists.고객), seen = best(views), shown = new Set(), used = [...projects, ...customers, ...seen].map(r => bare(r.이름)).join(' ');
  // 저장한 뷰의 이름이 질문에 있으면 그 뷰의 요약과 자료를 맨 앞에
  for (const v of seen) {
    const all = inView(items, v).sort((a, b) => dayText(b).localeCompare(dayText(a))); all.slice(0, limit).forEach(h => shown.add(h.path));
    say(`# 뷰: ${v.이름}\n${viewText(v)}`); if (v.요약) say(`요약${v['요약 갱신'] ? `(${v['요약 갱신']} 갱신)` : ''}:\n${v.요약.split('\n').map(l => `  ${l}`).join('\n')}`);
    say(`전체 ${all.length}건${all.length > limit ? ` · 전부 보기: 찾기 "뷰=${v.이름}" --limit=${all.length}` : ''}`); for (const h of all.slice(0, limit)) say(line(h)); say('');
  }
  if (!seen.length && /(^|\s)뷰/.test(question) && views.length) say(`질문과 이름이 맞는 뷰가 없음 · 있는 뷰: ${views.map(v => v.이름).join(', ')}\n`);
  for (const [field, rows] of [['프로젝트', projects], ['고객', customers]]) for (const r of rows) {
    say(`# ${field}: ${r.이름}`);
    const info = Object.entries(r).filter(([k, v]) => !['이름', '메일 주소', '요약', '요약 갱신'].includes(k) && asList(v).length).map(([k, v]) => `${k}: ${asList(v).join(', ')}`).join(' · '); if (info) say(info);
    if (r.요약) say(`요약${r['요약 갱신'] ? `(${r['요약 갱신']} 갱신)` : ''}:\n${r.요약.split('\n').map(l => `  ${l}`).join('\n')}`);
    // 질문의 다른 낱말이 맞는 것을 앞에 둔다
    const rest = words.filter(w => !used.includes(bare(w))), all = search(items, rest, [[field, r.이름]], 0), fresh = all.filter(h => !shown.has(h.path)), near = fresh.filter(h => h.count);
    // 질문의 낱말까지 맞는 것이 있으면 나머지는 최근 3건만. 앞 묶음에 나온 것은 다시 적지 않는다
    const list = near.length ? [...near, ...fresh.filter(h => !h.count).slice(0, 3)] : fresh; list.slice(0, limit).forEach(h => shown.add(h.path));
    say(`전체 ${all.length}건${all.length > fresh.length ? `(위에 나온 ${all.length - fresh.length}건 빼고)` : ''}${near.length ? ` · 질문 낱말도 맞는 것 ${near.length}건이 앞` : ''}${list.length > limit || list.length < fresh.length ? ` · 전부 보기: 찾기 "${field}=${r.이름}" --limit=${all.length}` : ''}`);
    for (const h of list.slice(0, limit)) say(line(h)); say('');
  }
  const left = words.filter(w => !used.includes(bare(w)));
  if (!left.length && shown.size) return;
  const asked = left.length ? left : words, all = search(items, asked, []).filter(h => !shown.has(h.path));
  if (all.length) return show(all, shown.size ? 5 : limit, `# ${shown.size ? '그 밖에 ' : ''}낱말이 모두 맞는 것(${asked.join(', ')}): `);
  if (shown.size) return;
  const some = asked.length > 1 ? search(items, asked, [], 1) : [];
  if (some.length) return show(some, Math.min(limit, 10), `# 낱말이 모두 맞는 것은 없음. 일부만 맞는 것(${asked.join(', ')}): `);
  say(`0건(${asked.join(', ') || question})`);
}

const pad = n => String(n).padStart(2, '0'), ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hash = path => new Promise((ok, fail) => { const h = createHash('sha256'); createReadStream(path).on('error', fail).on('data', c => h.update(c)).on('end', () => ok(h.digest('hex'))); });
const need = p => stat(p).then(s => { if (!s.isFile()) stop(`파일이 아닙니다: ${p}`); return s; }, () => stop(`파일이 없습니다: ${p}`));
/** 셸 명령 대신 쓰는 것. date · date -r · cmp와 같은 일을 어느 컴퓨터에서나 같은 모양으로 한다 */
const TOOLS = {
  시각: async () => { const d = new Date(); say(`${ymd(d)} ${pad(d.getHours())}:${pad(d.getMinutes())}`); },
  시간대: async () => say(Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'),
  수정일: async ([p]) => { if (!p) stop(HELP); say(ymd((await need(p)).mtime)); },
  같은지: async ([a, b]) => { if (!a || !b) stop(HELP); const [x, y] = await Promise.all([need(a), need(b)]); say(x.size === y.size && await hash(a) === await hash(b) ? '같음' : '다름'); },
  새파일: async () => {
    const root = await findRoot(), rows = parseFiles(await read(join(root, '파일속성.jsonl'))), own = await walk(root, '파일', true, foldedIn(rows)), has = new Set(rows.map(r => r.경로)); let gone = []; try { gone = JSON.parse(await read(join(root, '설정/고친것.json'))).버린것 ?? []; } catch { /* 없음 */ }
    const docs = []; for (const p of own.docs) if (!parseDoc(await read(join(root, p))).fields.종류) docs.push(nfc(p));
    const list = [...docs.map(p => `글 · ${p}`), ...own.files.filter(p => !has.has(p)).map(p => `파일 · ${p}`), ...own.bundles.filter(b => !hasFields(bundleFields(rows, b.path))).map(b => `${b.kind} 폴더 · ${b.path}${b.cover ? ` · 먼저 읽을 글 ${b.cover}` : ''}`)].filter(l => !gone.some(g => l.split(' · ').includes(nfc(g))));
    say(`폴더: ${nfc(root)}\n${list.length}건`); for (const l of list) say(l);
  },
  판: async () => say(`my-brain 도구 ${VERSION}판`)
};

async function main() {
const [command, ...args] = process.argv.slice(2).map(nfc);
if (Object.hasOwn(TOOLS, command)) return TOOLS[command](args);
if (!['맥락', '찾기'].includes(command)) stop(HELP);
const conds = [], rest = []; let limit = command === '맥락' ? 10 : 20;
for (const a of args) {
  const c = /^(프로젝트|고객|종류|출처|형식|태그|기간|뷰)=(.*)$/s.exec(a), n = /^--limit=(\d+)$/.exec(a);
  if (c) { const v = c[2].trim(); if (v) conds.push(...(c[1] === '종류' ? Object.entries(filterNow({ 종류: [v] })).map(([k, [x]]) => [k, x]) : [[c[1], v]])); } else if (n) limit = Math.max(1, Number(n[1])); else if (a.startsWith('--')) stop(`모르는 옵션: ${a}\n${HELP}`); else rest.push(a);
}
const period = conds.find(([k]) => k === '기간'); if (period && !PERIOD.test(period[1])) stop(`기간을 읽지 못했습니다: ${period[1]}\n${HELP}`);
if (!rest.join('').trim() && (command === '맥락' || !conds.length)) stop(HELP);
const root = await findRoot(), views = await loadViews(root), lists = parseLists(await read(join(root, '목록.yaml'))); let items = await load(root);
say(`폴더: ${nfc(root)}`);
if (command === '맥락') context(items, lists, rest.join(' '), limit, views);
else {
  const at = conds.findIndex(([k]) => k === '뷰');
  if (at >= 0) { const [, name] = conds.splice(at, 1)[0], v = views.find(x => bare(x.이름) === bare(name)); if (!v) stop(`저장한 뷰에 없음: ${name} · 있는 뷰: ${views.map(x => x.이름).join(', ') || '없음'}`); items = inView(items, v); say(`뷰: ${v.이름} · ${viewText(v)}`); }
  // 목록에 없는 이름이면 0건의 까닭을 알려 준다
  for (const [k, v] of conds) if (lists[k] && !lists[k].some(r => bare(r.이름) === bare(v))) say(`목록.yaml에 없는 ${k}: ${v} · 있는 이름: ${lists[k].map(r => r.이름).join(', ')}`);
  show(search(items, rest.join(' ').toLowerCase().split(/\s+/).filter(Boolean), conds), limit);
}
}
await main().catch(e => { if (e !== HALT) { say(`오류: ${e?.message ?? e}`); process.exitCode = 1; } });
