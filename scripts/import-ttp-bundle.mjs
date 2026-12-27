import {lstat, mkdir, readFile, realpath, rename, rm, writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {load} from 'js-yaml';
import {ttpRepository, ttpRunId} from './ttp-sync-source.mjs';
const root = fileURLToPath(new URL('../', import.meta.url));
const exists = file => lstat(file).catch(error => {if (error.code === 'ENOENT') return null; throw error;});
const idPattern = /^ttp-t\d{4}(?:-\d{3})?$/;

async function safePath(base, relative) {
  let current = base;
  const parts = relative.split('/');
  for (const [index, part] of parts.entries()) {
    current = path.join(current, part);
    const info = await exists(current);
    if (info && (info.isSymbolicLink() || (index < parts.length - 1 ? !info.isDirectory() : !info.isFile()))) throw new Error(`Unsafe TTP destination: ${relative}`);
  }
  return current;
}
function metadata(article) {
  const match = article.match(/^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/);
  if (!match) throw new Error('TTP article needs YAML front matter');
  const data = load(match[1]);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('TTP front matter must be a mapping');
  return data;
}
async function changed(file, text) {
  if (await readFile(file, 'utf8').catch(error => {if (error.code === 'ENOENT') return null; throw error;}) === text) return;
  await mkdir(path.dirname(file), {recursive: true});
  const temporary = path.join(path.dirname(file), `.ttp-sync-${randomUUID()}.tmp`);
  try {await writeFile(temporary, text, {flag: 'wx'}); await rename(temporary, file);} finally {await rm(temporary, {force: true});}
}
export async function importTtpBundle({siteRoot = root, bundle, expectedRevision, runId} = {}) {
  siteRoot = await realpath(siteRoot);
  const sourceRunId = ttpRunId(runId);
  if (!/^[a-f0-9]{40}$/.test(expectedRevision || '') || bundle?.schemaVersion !== 1 || bundle.sourceRepository !== ttpRepository || bundle.sourceRevision !== expectedRevision || !Array.isArray(bundle.entries) || bundle.entries.length > 2000) throw new Error('Invalid TTP bundle identity/schema');
  if (Buffer.byteLength(JSON.stringify(bundle)) > 20 * 1024 * 1024) throw new Error('TTP bundle exceeds 20 MiB');
  const manifestFile = await safePath(siteRoot, 'library/ttp-library.json');
  const previousText = await readFile(manifestFile, 'utf8').catch(error => {if (error.code === 'ENOENT') return null; throw error;});
  const previous = previousText ? JSON.parse(previousText) : null;
  // Accept the legacy catalog for migration; incoming bundles must use the current repository.
  if (previous && (previous.schemaVersion !== 1 || ![ttpRepository, 'cradle-lang/cradle-lib'].includes(previous.sourceRepository) || !Array.isArray(previous.entries) || previous.entries.some(entry => !idPattern.test(entry.id)))) throw new Error('Invalid previous TTP sync manifest');
  const seen = new Set(), plans = [], entries = [];
  for (const entry of bundle.entries) {
    if (!entry || !idPattern.test(entry.id) || !/^T\d{4}(?:\.\d{3})?$/.test(entry.module) || entry.id !== `ttp-${entry.module.toLowerCase().replaceAll('.', '-')}` || seen.has(entry.id)) throw new Error('Invalid/duplicate TTP identity');
    seen.add(entry.id);
    const sourceUrl = `https://github.com/${ttpRepository}/tree/${expectedRevision}/heuristics/ttp/${entry.module}`;
    if (entry.sourceUrl !== sourceUrl || typeof entry.article !== 'string' || Buffer.byteLength(entry.article) > 1024 * 1024) throw new Error('Invalid TTP source URL/article');
    const data = metadata(entry.article);
    if (data.sourceUrl !== sourceUrl || data.framework !== 'ttp' || data.identifier !== entry.module || typeof data.draft !== 'boolean' || ![data.title, data.description].every(value => typeof value === 'string' && value.trim()) || ['id', 'slug', 'deployment'].some(key => data[key] !== undefined)) throw new Error('TTP article metadata does not match source');
    const file = await safePath(siteRoot, `library/heuristics/${entry.id}/index.md`);
    if (await exists(path.join(path.dirname(file), 'index.mdx'))) throw new Error(`${entry.id}: resolve existing index.mdx before syncing`);
    const old = await readFile(file, 'utf8').catch(error => {if (error.code === 'ENOENT') return null; throw error;});
    if (old) {
      const oldData = metadata(old);
      if (oldData.framework !== 'ttp' || oldData.identifier !== entry.module) throw new Error('TTP destination collides with an unrelated article');
    }
    plans.push({file, text: entry.article});
    entries.push({id: entry.id, module: entry.module, title: data.title, description: data.description, draft: data.draft, sourceUrl});
  }
  // Retire only entries we previously managed. Keep supporting assets and manual/CVE articles.
  const retired = [];
  for (const entry of previous?.entries || []) {
    if (seen.has(entry.id)) continue;
    const file = await safePath(siteRoot, `library/heuristics/${entry.id}/index.md`);
    const old = await readFile(file, 'utf8').catch(error => {if (error.code === 'ENOENT') return null; throw error;});
    if (old) {
      const data = metadata(old);
      if (data.framework !== 'ttp' || data.identifier !== entry.module || data.sourceUrl !== entry.sourceUrl) throw new Error('Removed TTP article was manually reassigned; resolve before syncing');
      const text = old.replace(/^draft:.*$/m, 'draft: true');
      if (text === old && data.draft !== true) throw new Error('Cannot retire TTP without explicit draft flag');
      plans.push({file, text}); retired.push(entry.id);
    }
  }
  const manifest = {schemaVersion: 1, sourceRepository: ttpRepository, sourceRevision: expectedRevision, sourceRunId, entries: entries.sort((a,b) => a.id.localeCompare(b.id))};
  plans.push({file: manifestFile, text: JSON.stringify(manifest, null, 2) + '\n'});
  for (const plan of plans) await changed(plan.file, plan.text);
  return {manifest, retired};
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const info = await lstat(process.env.TTP_BUNDLE || '');
    if (!info.isFile() || info.size > 20 * 1024 * 1024) throw new Error('TTP_BUNDLE must name a regular JSON file of at most 20 MiB');
    const result = await importTtpBundle({bundle: JSON.parse(await readFile(process.env.TTP_BUNDLE, 'utf8')), expectedRevision: process.env.SOURCE_SHA, runId: process.env.SOURCE_RUN_ID});
    console.log(`Imported ${result.manifest.entries.length} TTPs; retired ${result.retired.length} removed entries.`);
  } catch (error) {console.error(error.message); process.exitCode = 1;}
}
