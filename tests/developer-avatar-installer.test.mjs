import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, copyFile, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const kitRoot = fileURLToPath(new URL('../', import.meta.url));
const oldSource = process.env.EDITOR_FIXTURE ?? join(kitRoot, 'tests', 'fixtures-developer-editor.mjs');

async function setup() {
  const root = await mkdtemp(join(tmpdir(), 'avatar-patch-'));
  await mkdir(join(root,'scripts'),{recursive:true});
  await mkdir(join(root,'src','data'),{recursive:true});
  await mkdir(join(root,'src','pages','developers'),{recursive:true});
  await mkdir(join(root,'data','backups','manual'),{recursive:true});
  await mkdir(join(root,'data','review'),{recursive:true});
  await copyFile(oldSource, join(root,'scripts','developer-editor.mjs'));
  await copyFile(join(kitRoot,'scripts','avatar-url.mjs'),join(root,'scripts','avatar-url.mjs'));
  await copyFile(join(kitRoot,'scripts','install-developer-avatars.mjs'),join(root,'scripts','install-developer-avatars.mjs'));
  await copyFile((process.env.IDUTILS_FIXTURE ?? join(kitRoot, 'tests', 'fixtures-id-utils.mjs')),join(root,'scripts','id-utils.mjs'));
  const validation = `import { readFileSync } from 'node:fs';\nconst d = JSON.parse(readFileSync(process.env.DEVELOPERS_JSON_PATH ?? './src/data/developers.json','utf8'));\nif(!Array.isArray(d)) process.exit(1);\n`;
  const zodLikeValidator = 'import { readFileSync } from "node:fs";\nconst developerSchema = z.strictObject({\n    id: text,\n    slug,\n    name: text,\n    type: z.enum(["person", "studio", "team", "unknown"]),\n    country: text,\n    aliases: z.array(developerAliasSchema),\n    links: z.array(linkSchema),\n});\n';
  await writeFile(join(root,'scripts','validate-data.mjs'),zodLikeValidator);
  await writeFile(join(root,'src','data','developers.json'),JSON.stringify([{id:'dev-1',slug:'studio',name:'Test Studio',country:'Україна',type:'studio',aliases:[],links:[]}],null,2));
  await writeFile(join(root,'src','data','games.json'),'[]');
  await writeFile(join(root,'src','pages','developers','[slug].astro'), `---
import developers from "../../data/developers.json";
const { developer } = Astro.props;
---
<header class="developer-header">
  <h1>{developer.name}</h1>
  <p>{developer.country}</p>
</header>
<style>
  .developer-header { margin-bottom: 32px; }
</style>`);
  return root;
}

test('safe installation, idempotence and form fields', async (t) => {
  const root = await setup();
  t.after(()=>rm(root,{recursive:true,force:true}));
  const run=(...args)=>execFileSync(process.execPath,[join(root,'scripts','install-developer-avatars.mjs'),...args],{cwd:root,encoding:'utf8'});
  const before = await readFile(join(root,'scripts','developer-editor.mjs'),'utf8');
  const report=run();
  assert.match(report,/DRY-RUN/);
  assert.equal(await readFile(join(root,'scripts','developer-editor.mjs'),'utf8'),before);
  run('--write');
  const editor=await readFile(join(root,'scripts','developer-editor.mjs'),'utf8');
  const validator=await readFile(join(root,'scripts','validate-data.mjs'),'utf8');
  const page=await readFile(join(root,'src','pages','developers','[slug].astro'),'utf8');
  assert.match(page, /DeveloperAvatar developer=\{developer\}/);
  assert.match(page, /developer-heading-content/);
  assert.match(editor,/avatarField\(dev\.avatar/);
  assert.match(editor,/const avatar = readAvatar\(form\)/);
  assert.match(validator,/avatar: z\.string\(\)/);
  assert.match(validator,/isAllowedDeveloperAvatar/);
  assert.match(editor,/recordVersion/);
  assert.match(editor,/validateAndWrite/);
  run('--write');
  assert.equal(await readFile(join(root,'scripts','developer-editor.mjs'),'utf8'),editor);
  assert.equal(await readFile(join(root,'scripts','validate-data.mjs'),'utf8'),validator);
  assert.equal(await readFile(join(root,'src','pages','developers','[slug].astro'),'utf8'),page);
  const backups=await readdir(join(root,'scripts'));
  assert.ok(backups.filter(x=>x.includes('before-avatar')).length>=2);

  const { renderDeveloperEditor, renderNewDeveloper } = await import(pathToFileURL(join(root,'scripts','developer-editor.mjs')).href);
  assert.match(await renderNewDeveloper('secret'), /name="avatar"/);
  assert.match(await renderDeveloperEditor('dev-1','secret'), /name="avatar"/);
});
