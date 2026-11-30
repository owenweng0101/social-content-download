import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile,mkdir,readdir,rm,symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {parseInput,mediaUrl,normalizeXhs,normalizeDouyin,detectFile,safeName} from '../scripts/download.mjs';
const exec=promisify(execFile);
const id='600000000000000000000001';
const source=`https://www.xiaohongshu.com/explore/${id}?xsec_token=test&xsec_source=pc_feed`;
const root=resolve(fileURLToPath(new URL('..',import.meta.url)));
const xhs={ok:true,data:{has_login:false,meta:{note_id:id,title:'测试标题',author:'test'},raw:{noteId:id,type:'normal',desc:'第一段\n第二段 #话题#',imageList:[{width:1,height:1},{width:1,height:1}]},images:[{index:1,label:'图片 1 · 原图',url:'https://sns-web-i10.rednotecdn.com/first.png'},{index:2,label:'图片 2 · 原图',url:'https://sns-web-i10.rednotecdn.com/broken.png'}]}};

test('Agent skill symlink executes the CLI instead of silently returning',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'social-skill-link-'));
  try {
    const link=join(dir,'linked-skill');await symlink(root,link);
    const {stdout}=await exec(process.execPath,[join(link,'scripts/download.mjs'),'--help']);
    assert.match(stdout,/--url/);
  } finally {await rm(dir,{recursive:true,force:true});}
});

test('share text retains signed URL, rejects spoofed host and homepage',()=>{
  assert.equal(parseInput(`文案 ${source}。 更多文字`).url,source);
  assert.equal(parseInput('https://www.douyin.com/jingxuan?modal_id=7000000000000000001').id,'7000000000000000001');
  assert.equal(parseInput('https://xhslink.cn/o/example').short,true);
  assert.throws(()=>parseInput('https://www.xiaohongshu.com.evil.test/explore/'+id));
  assert.throws(()=>parseInput('https://www.douyin.com/user/someone'));
});
test('mismatched or authenticated XHS response is rejected',()=>{
  assert.throws(()=>normalizeXhs(xhs,{id:'aaaaaaaaaaaaaaaaaaaaaaaa',url:source}));
  assert.throws(()=>normalizeXhs({...xhs,data:{...xhs.data,has_login:true}},{id,url:source}));
});
test('XHS raw text is unchanged and missing image slots remain failures',()=>{
  const j=structuredClone(xhs);j.data.images.pop();j.data.raw.imageList[1]={};
  const d=normalizeXhs(j,{id,url:source});assert.equal(d.description,'第一段\n第二段 #话题#');
  assert.equal(d.media.length,2);assert.deepEqual(d.media[1].candidates,[]);
});
test('Douyin keeps all images and accompanying live video',()=>{
  const d=normalizeDouyin({status_code:0,aweme_detail:{aweme_id:'7000000000000000001',desc:'原始文案',images:[{url_list:['https://p3.douyinpic.com/one.jpeg'],video:{play_addr:{url_list:['https://v3.douyinvod.com/live.mp4']}}},{url_list:[]}]}},{id:'7000000000000000001',url:'https://www.douyin.com/note/7000000000000000001'},'standard');
  assert.equal(d.media.length,3);assert.equal(d.media[1].kind,'live_video');assert.equal(d.media[2].candidates.length,0);assert.equal(d.title_source,'description');
});
test('media validation rejects HTML; untrusted locations and traversal are rejected',()=>{
  assert.throws(()=>detectFile(Buffer.from('<html>HTTP 200 captcha or error</html>')));
  assert.equal(mediaUrl('file:///etc/passwd'),null);assert.equal(mediaUrl('https://localhost/private'),null);
  assert.equal(mediaUrl('https://douyinvod.com.evil.test/file.mp4'),null);
  assert.ok(!safeName('../../danger/$(touch hacked)').includes('/'));
});
test('CLI partial archive: no silent loss, HTML rejected, next run does not overwrite',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'social-skill-test-')),bin=join(dir,'bin'),out=join(dir,'out');await mkdir(bin);
  const fixture=join(dir,'fixture.json');await writeFile(fixture,JSON.stringify(xhs));
  const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl6gVQAAAAASUVORK5CYII=','base64');
  const fake=`#!${process.execPath}\nconst fs=require('fs');const a=process.argv.slice(2);if(a[0]!=='-q'||!a.includes('Cookie:'))process.exit(11);const url=a.at(-1);if(url.includes('xiaohongshu-parser')){process.stdout.write(fs.readFileSync(process.env.TEST_FIXTURE,'utf8')+'\\n__STATUS__200');}else{const b=url.includes('first.png')?Buffer.from('${png.toString('base64')}','base64'):Buffer.from('<html>error</html>');fs.writeFileSync(a[a.indexOf('--output')+1],b);fs.writeFileSync(a[a.indexOf('--dump-header')+1],'HTTP/1.1 200 OK\\r\\nContent-Length: '+b.length+'\\r\\n\\r\\n');process.stdout.write('200');}`;
  await writeFile(join(bin,'curl'),fake,{mode:0o755});
  try{
    let previous;
    for(let i=0;i<2;i++){
      let caught;try{await exec(process.execPath,[join(root,'scripts/download.mjs'),'--url',source,'--out',out],{env:{...process.env,PATH:bin,TEST_FIXTURE:fixture}});}catch(e){caught=e;}
      assert.equal(caught?.code,2);const s=JSON.parse(caught.stdout);assert.equal(s.status,'partial');assert.equal(s.downloaded,1);assert.equal(s.failed,1);
      if(previous)assert.notEqual(s.folder,previous);previous=s.folder;
      const m=JSON.parse(await readFile(join(s.folder,'metadata.json'),'utf8'));assert.equal(m.description,xhs.data.raw.desc);
      assert.equal((await readdir(join(s.folder,'media'))).length,1);assert.equal(m.media[0].result.bytes,png.length);assert.equal(m.media[1].result.status,'failed');
      assert.match(await readFile(join(s.folder,'content.txt'),'utf8'),/第二段/);
    }
    assert.equal((await readdir(out)).length,2);
  }finally{await rm(dir,{recursive:true,force:true});}
});
