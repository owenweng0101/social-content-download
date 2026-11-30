#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { mkdir, mkdtemp, readFile, writeFile, rename, rm, stat, open } from 'node:fs/promises';
import { createReadStream, realpathSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { resolve, join } from 'node:path';
import { pathToFileURL } from 'node:url';
const exec = promisify(execFile);
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0.0.0 Safari/537.36';
const MOBILE = 'Mozilla/5.0 (Linux; Android 13) AppleWebKit/537.36 Chrome/123.0.0.0 Mobile Safari/537.36';
const TOOLPRO = 'https://www.toolpro.cc/tool/xiaohongshu-parser';
const pause = ms => new Promise(r => setTimeout(r, ms));
const unique = xs => [...new Set(xs.filter(Boolean))];
const progress = s => process.stderr.write(`[social-content-download] ${s}\n`);
const errorText = e => String(e.message || e).replace(/https?:\/\/\S+/g, '[URL]').slice(0, 700);

export function parseInput(text) {
  for (const part of String(text).match(/https?:\/\/[^\s<>"“”]+/g) || []) {
    let u; try { u = new URL(part.replace(/[.,;!?，。；！、）)】\]》」』]+$/u, '')); } catch { continue; }
    const h=u.hostname.toLowerCase();
    const xhs=['xiaohongshu.com','www.xiaohongshu.com','xhslink.com','www.xhslink.com','xhslink.cn'];
    const dy=['douyin.com','www.douyin.com','v.douyin.com','iesdouyin.com','www.iesdouyin.com'];
    if(!xhs.includes(h) && !dy.includes(h))continue;
    if(u.username || u.password || (u.port && !['80','443'].includes(u.port)))throw Error('作品链接不能带账号或非标准端口');
    const platform=xhs.includes(h)?'xiaohongshu':'douyin';
    const id=platform==='xiaohongshu'?u.pathname.match(/\/(?:explore|item)\/([a-f\d]{24})(?:\/|$)/i)?.[1]:u.searchParams.get('modal_id') || u.pathname.match(/\/(?:video|note)\/(\d+)(?:\/|$)/)?.[1];
    const short=['xhslink.com','www.xhslink.com','xhslink.cn','v.douyin.com'].includes(h);
    if(!short && !id)throw Error('需要单条作品链接，不支持主页或搜索页');
    if(platform==='douyin' && id && !/^\d{16,20}$/.test(id))throw Error('抖音作品 ID 无效');
    return {platform,id:id || null,url:u.href,short};
  }
  throw Error('未找到小红书或抖音官方作品链接');
}
export function mediaUrl(value) {
  if(typeof value!=='string')return null;
  try {
    const u=new URL(value.startsWith('//')?`https:${value}`:value),h=u.hostname.toLowerCase();
    const domains=['xhscdn.com','rednotecdn.com','xiaohongshu.com','douyinvod.com','douyinpic.com','douyin.com','douyinstatic.com','byteimg.com','ibytedtos.com','bytecdn.cn','zjcdn.com','snssdk.com','amemv.com','pstatp.com','toutiaoimg.com','toutiaovod.com','bytedance.com','akamaized.net'];
    if(!['http:','https:'].includes(u.protocol) || u.username || u.password || u.port)return null;
    if(!domains.some(s=>h===s || h.endsWith(`.${s}`)) && h!=='www.toolpro.cc')return null;
    if(u.protocol==='http:')u.protocol='https:';
    return u.href;
  }catch{return null;}
}
function curlArgs(seconds=65) {
  return ['-q','--silent','--show-error','--location','--max-redirs','6','--proto','=http,https','--proto-redir','=http,https','--connect-timeout','15','--max-time',String(seconds),'-A',UA,'-H','Cookie:'];
}
async function requestJson(url,{form,mobile=false,seconds=65}={}) {
  const args=curlArgs(seconds);
  if(mobile)args.push('-A',MOBILE);
  args.push('--compressed','--max-filesize','16777216');
  if(form){args.push('-H','Content-Type: application/x-www-form-urlencoded;charset=UTF-8');for(const [k,v] of Object.entries(form))args.push('--data-urlencode',`${k}=${v}`);}
  args.push('--write-out','\n__STATUS__%{http_code}',url);
  const {stdout}=await exec('curl',args,{maxBuffer:17*1024*1024,timeout:(seconds+5)*1000});
  const pos=stdout.lastIndexOf('\n__STATUS__'),status=Number(stdout.slice(pos+11));
  if(status!==200)throw Error(`解析服务 HTTP ${status}`);
  try{return JSON.parse(stdout.slice(0,pos));}catch{throw Error('解析服务返回非 JSON，可能暂时不可用或需要人工验证');}
}
function candidate(url,extra={}){const v=mediaUrl(url);return v?{url:v,...extra}:null;}
function candidates(urls,extra={}){return unique(urls).map(u=>candidate(u,extra)).filter(Boolean);}
function listUrls(node){return Array.isArray(node?.url_list)?node.url_list:Array.isArray(node?.urlList)?node.urlList:[];}
function signedUrl(item){if(!item?.signed?.u || !item.signed.sig)return null;const u=new URL(TOOLPRO);u.search=new URLSearchParams({action:'download',u:item.signed.u,sig:item.signed.sig,name:'media'}).toString();return u.href;}
function toolCandidates(item){return candidates([item?.url,signedUrl(item)],{provider_label:item?.label || null});}

export function normalizeXhs(j,input) {
  if(!j.ok || !j.data)throw Error(j.error || '小红书解析失败');
  const d=j.data,m=d.meta || {},raw=d.raw || {},id=String(m.note_id || raw.noteId || '');
  if(d.has_login)throw Error('解析服务意外返回登录态，已停止');
  if(!/^[a-f\d]{24}$/i.test(id) || (input.id && input.id!==id))throw Error('小红书返回的作品 ID 不匹配');
  const type=raw.type || m.type,media=[],rawImages=Array.isArray(raw.imageList)?raw.imageList:[];
  const originals=(d.images || []).filter(x=>String(x.label).includes('原图'));
  if(type!=='video') {
    const indexes=originals.map((x,i)=>Number(x.index)||i+1),count=Math.max(rawImages.length,originals.length,...indexes,0);
    if(count>100)throw Error('图片数量异常');
    for(let i=0;i<count;i++) {
      const entry=originals.find((x,k)=>(Number(x.index)||k+1)===i+1),r=rawImages[i] || {};
      media.push({kind:'image',index:i+1,declared_width:r.width || null,declared_height:r.height || null,candidates:entry?toolCandidates(entry):candidates([r.urlDefault,r.url,...(r.infoList || []).filter(x=>x.imageScene!=='WB_PRV').map(x=>x.url)])});
    }
  } else {
    const variants=[...(d.videos || [])].sort((a,b)=>((b.width||0)*(b.height||0))-((a.width||0)*(a.height||0)) || (b.bitrate||0)-(a.bitrate||0));
    media.push({kind:'video',index:1,candidates:variants.flatMap(toolCandidates)});
  }
  for(const [i,item] of (d.live || []).entries())media.push({kind:'live_video',index:i+1,candidates:toolCandidates(item)});
  const expectedLive=rawImages.filter(x=>x.livePhoto).length;
  for(let i=(d.live || []).length;i<expectedLive;i++)media.push({kind:'live_video',index:i+1,candidates:[]});
  if(!media.length)throw Error('解析结果没有媒体清单');
  return {platform:'xiaohongshu',id,type:type==='video'?'video':expectedLive?'live':'image',title:m.title ?? raw.title ?? '',title_source:'title',description:raw.desc ?? m.desc ?? '',author:{name:m.author || raw.user?.nickname || '',id:m.author_id || raw.user?.userId || null},hashtags:m.hashtags || [],published_at:m.create_time?new Date(m.create_time*1000).toISOString():null,source_url:input.url,provider:'toolpro_guest',login_used:false,media,warnings:[]};
}
function dyVideoCandidates(video,quality) {
  const variants=[];
  if(quality==='best' && /^[a-z\d]+$/i.test(video?.play_addr?.uri || ''))variants.push(candidate(`https://aweme.snssdk.com/aweme/v1/play/?video_id=${encodeURIComponent(video.play_addr.uri)}&ratio=default&line=0`,{quality:'original_endpoint',original_unverified:true}));
  const main=video?.play_addr || {},rates=[...(video?.bit_rate || [])].sort((a,b)=>(b.bit_rate||0)-(a.bit_rate||0));
  for(const r of quality==='standard'?[{play_addr:main},...rates]:[...rates,{play_addr:main}]){
    const p=r.play_addr || {};variants.push(...candidates(listUrls(p),{quality:r.gear_name || 'primary',declared_width:p.width || null,declared_height:p.height || null}));
  }
  return variants.filter(Boolean).filter((x,i,a)=>a.findIndex(y=>y.url===x.url)===i);
}
export function normalizeDouyin(j,input,quality='best') {
  const d=j.aweme_detail;
  if(j.status_code!==0 || !d || String(d.aweme_id)!==input.id)throw Error('抖音没有返回匹配的作品详情；可能不可公开访问或暂时不可用');
  const media=[],images=d.images || d.image_list || [];
  if(images.length)for(const [i,im] of images.entries()){
    media.push({kind:'image',index:i+1,declared_width:im.width || null,declared_height:im.height || null,candidates:candidates(listUrls(im))});
    if(im.video)media.push({kind:'live_video',index:i+1,candidates:dyVideoCandidates(im.video,quality)});
  }else media.push({kind:'video',index:1,candidates:dyVideoCandidates(d.video || {},quality)});
  return {platform:'douyin',id:input.id,type:images.length?'image':'video',title:d.desc ?? '',title_source:'description',description:d.desc ?? '',author:{name:d.author?.nickname || '',id:d.author?.uid || null},hashtags:(d.text_extra || []).map(x=>x.hashtag_name).filter(Boolean),published_at:d.create_time?new Date(d.create_time*1000).toISOString():null,duration_seconds:(d.video?.duration || 0)/1000 || null,source_url:input.url,provider:'douyin_anonymous_detail',login_used:false,media,warnings:[]};
}
function normalizeBugpk(j,input,quality) {
  if(j.code!==200 || !j.data)throw Error(j.msg || 'BugPk 解析失败');
  const d=j.data;
  if(d.extra?.aweme_id && String(d.extra.aweme_id)!==input.id)throw Error('备用服务作品 ID 不匹配');
  const media=[];
  for(const [i,im] of (d.images || []).entries())media.push({kind:'image',index:i+1,candidates:candidates([typeof im==='string'?im:im.url])});
  for(const [i,v] of (d.live_photo || []).entries())media.push({kind:'live_video',index:i+1,candidates:candidates([v.video])});
  if(!media.length){const back=(d.video_backup || []).map(v=>typeof v==='string'?v:v.url);media.push({kind:'video',index:1,candidates:candidates(quality==='standard'?[...back,d.url]:[d.url,...back])});}
  return {platform:'douyin',id:input.id,type:d.type || 'video',title:d.title ?? d.desc ?? '',title_source:'description',description:d.desc ?? '',author:d.author || {},source_url:input.url,provider:'bugpk',login_used:false,media,warnings:['使用第三方备用解析服务。']};
}
async function resolveContent(input,quality) {
  if(input.platform==='xiaohongshu') {
    let j;
    for(let attempt=0;attempt<2;attempt++){
      try{j=await requestJson(TOOLPRO,{form:{action:'parse',text:input.url,cookie:''},seconds:100});break;}
      catch(e){if(attempt || !/HTTP 5|timed out|Timeout|timeout/.test(e.message))throw e;await pause(2000);}
    }
    return {data:normalizeXhs(j,input),raw:j};
  }
  if(!input.id){
    const {stdout}=await exec('curl',[...curlArgs(25),'--output',process.platform==='win32'?'NUL':'/dev/null','--write-out','%{url_effective}',input.url],{timeout:30000,maxBuffer:16384});
    const resolved=parseInput(stdout);if(resolved.platform!=='douyin' || !resolved.id)throw Error('无法从抖音短链接识别作品 ID');input={...input,id:resolved.id};
  }
  try{
    const u=new URL('https://api.amemv.com/aweme/v1/aweme/detail/');u.search=new URLSearchParams({aweme_id:input.id,aid:'6383',device_platform:'web',version_code:'190500',version_name:'19.5.0'}).toString();
    const j=await requestJson(u.href,{mobile:true,seconds:35});return {data:normalizeDouyin(j,input,quality),raw:j};
  }catch(e){
    progress(`抖音直连接口未成功，尝试公开备用服务：${errorText(e)}`);
    const u=new URL('https://api.bugpk.com/api/short_videos');u.searchParams.set('url',input.url);const j=await requestJson(u.href);return {data:normalizeBugpk(j,input,quality),raw:j};
  }
}
export function detectFile(b) {
  if(b.length>=24 && b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))return {ext:'png',kind:'image',width:b.readUInt32BE(16),height:b.readUInt32BE(20)};
  if(b.length>=30 && b.toString('ascii',0,4)==='RIFF' && b.toString('ascii',8,12)==='WEBP'){
    const type=b.toString('ascii',12,16);let width=null,height=null;
    if(type==='VP8X'){width=1+b.readUIntLE(24,3);height=1+b.readUIntLE(27,3);}
    if(type==='VP8 ' && b[23]===0x9d && b[24]===1 && b[25]===0x2a){width=b.readUInt16LE(26)&16383;height=b.readUInt16LE(28)&16383;}
    if(type==='VP8L' && b[20]===0x2f){const bits=b.readUInt32LE(21);width=(bits&16383)+1;height=((bits>>>14)&16383)+1;}
    return {ext:'webp',kind:'image',width,height};
  }
  if(b.length>=10 && /^GIF8[79]a/.test(b.toString('ascii',0,6)))return {ext:'gif',kind:'image',width:b.readUInt16LE(6),height:b.readUInt16LE(8)};
  if(b.length>=3 && b[0]===255 && b[1]===216 && b[2]===255){
    for(let i=2;i+9<b.length;){if(b[i]!==255){i++;continue;}const marker=b[i+1];i+=2;if(marker===0xd8 || marker===0xd9)continue;if(i+2>b.length)break;const len=b.readUInt16BE(i);if(len<2)break;if([0xc0,0xc1,0xc2,0xc3,0xc5,0xc6,0xc7,0xc9,0xca,0xcb,0xcd,0xce,0xcf].includes(marker))return {ext:'jpg',kind:'image',width:b.readUInt16BE(i+5),height:b.readUInt16BE(i+3)};i+=len;}
    return {ext:'jpg',kind:'image',width:null,height:null};
  }
  if(b.length>=16 && b.toString('ascii',4,8)==='ftyp'){
    const brands=b.toString('ascii',8,Math.min(b.length,40));
    if(/avif|avis/.test(brands))return {ext:'avif',kind:'image'};
    if(/heic|heix|hevc|mif1/.test(brands))return {ext:'heic',kind:'image'};
    return {ext:'mp4',kind:'video'};
  }
  throw Error('收到的不是有效图片/MP4 文件（可能是错误页）');
}
async function inspectFile(file,expectedKind,headers) {
  const size=(await stat(file)).size;if(!size)throw Error('文件为空');
  const last=headers.trim().split(/\r?\n\r?\n/).at(-1) || '',expected=last.match(/^content-length:\s*(\d+)/im)?.[1];
  if(expected && Number(expected)!==size)throw Error(`文件长度不完整：${size}/${expected}`);
  const fd=await open(file,'r'),b=Buffer.alloc(Math.min(size,65536));try{await fd.read(b,0,b.length,0);}finally{await fd.close();}
  const detected=detectFile(b);if(detected.kind!==(expectedKind==='image'?'image':'video'))throw Error('下载文件类型与预期不符');
  let probe=null,verification='file_signature_and_length';
  try{
    const {stdout}=await exec('ffprobe',['-v','error','-show_entries','format=duration,size:stream=codec_name,codec_type,width,height','-of','json',file],{timeout:30000,maxBuffer:1024*1024});
    probe=JSON.parse(stdout);const stream=probe.streams?.find(s=>s.codec_type==='video');
    if(!stream?.width || !stream?.height)throw Error('文件没有可识别的图像/视频轨道');
    detected.width=stream.width;detected.height=stream.height;verification='ffprobe_and_length';
  }catch(e){if(e.code!=='ENOENT')throw Error(`媒体文件验证失败：${errorText(e)}`);}
  const hash=createHash('sha256');for await(const chunk of createReadStream(file))hash.update(chunk);
  return {...detected,bytes:size,sha256:hash.digest('hex'),verification,duration_seconds:probe?.format?.duration?Number(probe.format.duration):null};
}
async function downloadSlot(slot,dir,maxBytes) {
  const errors=[],seen=new Set();
  for(const c of slot.candidates.slice(0,6)){
    if(seen.has(c.url))continue;seen.add(c.url);
    const stem=`${slot.kind}-${String(slot.index).padStart(2,'0')}`,part=join(dir,`${stem}.part`),header=join(dir,`${stem}.headers`);
    try{
      const {stdout}=await exec('curl',[...curlArgs(600),'--speed-limit','1024','--speed-time','40','--max-filesize',String(maxBytes),'--output',part,'--dump-header',header,'--write-out','%{http_code}',c.url],{timeout:610000,maxBuffer:65536});
      if(Number(stdout)!==200)throw Error(`媒体 HTTP ${stdout}`);
      const info=await inspectFile(part,slot.kind,await readFile(header,'utf8')),name=`${stem}.${info.ext}`;await rename(part,join(dir,name));
      return {status:'downloaded',path:`media/${name}`,source_url:c.url,selected_quality:c.quality || c.provider_label || null,...info,attempt_errors:errors};
    }catch(e){errors.push(errorText(e));}finally{await rm(part,{force:true});await rm(header,{force:true});}
  }
  return {status:'failed',errors:errors.length?errors:['解析结果缺少可下载的媒体地址']};
}
export function safeName(s){return String(s).replace(/[\x00-\x1f\x7f/\\:*?"<>|]/g,'_').replace(/\.{2,}/g,'_').trim().slice(0,60) || 'untitled';}
function summary(d,folder){return {status:d.status,platform:d.platform,id:d.id,title:d.title,folder,media_total:d.media.length,downloaded:d.media.filter(x=>x.result?.status==='downloaded').length,failed:d.media.filter(x=>x.result?.status==='failed').length,warnings:d.warnings};}
async function saveArchive(data,raw,folder) {
  await writeFile(join(folder,'metadata.json'),JSON.stringify(data,null,2)+'\n');
  await writeFile(join(folder,'provider.json'),JSON.stringify(raw,null,2)+'\n');
  await writeFile(join(folder,'content.txt'),`${data.title}\n\n${data.description}\n`);
  const lines=[`# ${data.title || '（原作品无标题）'}`,'',`作者：${data.author?.name || '未知'}`,`来源：${data.source_url}`,`状态：${data.status}`,'','## 原始正文','',data.description,'','## 媒体',''];
  for(const slot of data.media){const r=slot.result;lines.push(`- ${slot.kind} ${slot.index}：${r?.status==='downloaded'?`[${r.path}](${r.path}) · ${r.width || '?'}×${r.height || '?'} · ${r.bytes} bytes`:r?.status==='failed'?`失败：${r.errors.join('；')}`:'未下载'}`);}
  if(data.warnings.length)lines.push('','## 注意','',...data.warnings.map(x=>`- ${x}`));
  await writeFile(join(folder,'content.md'),lines.join('\n')+'\n');
}
export async function run({url,out,quality='best',metadataOnly=false,maxBytes=1024**3}) {
  const input=parseInput(url);progress(`解析 ${input.platform}，不使用账号或 Cookie`);
  const {data,raw}=await resolveContent(input,quality);data.collected_at=new Date().toISOString();data.requested_quality=quality;
  const parent=resolve(out);await mkdir(parent,{recursive:true});
  const folder=await mkdtemp(join(parent,`${data.platform}_${data.id}_${safeName(data.title)}_`));
  data.status=metadataOnly?'metadata_only':'in_progress';await saveArchive(data,raw,folder);
  if(metadataOnly)return summary(data,folder);
  await mkdir(join(folder,'media'));
  for(const [index,slot] of data.media.entries()){
    progress(`下载 ${index+1}/${data.media.length}：${slot.kind}`);slot.result=await downloadSlot(slot,join(folder,'media'),maxBytes);
    if(slot.result.status==='downloaded'){
      const dw=slot.declared_width,dh=slot.declared_height,r=slot.result;
      if(dw && dh && r.width && r.height && (dw!==r.width || dh!==r.height))data.warnings.push(`媒体 ${slot.index}：来源标称 ${dw}×${dh}，实际文件 ${r.width}×${r.height}。`);
      if(slot.kind!=='image' && quality==='best' && r.selected_quality!=='original_endpoint' && data.platform==='douyin')data.warnings.push('使用当前可下载的视频流，未验证为上传原文件。');
    }
    await saveArchive(data,raw,folder);if(index<data.media.length-1)await pause(800);
  }
  data.warnings=unique(data.warnings);data.status=data.media.length>0 && data.media.every(x=>x.result?.status==='downloaded')?'complete':'partial';
  await saveArchive(data,raw,folder);return summary(data,folder);
}
async function main() {
  const args=process.argv.slice(2),options={out:resolve('downloads')};
  if(args.includes('--help') || args.includes('-h')){console.log('node download.mjs --url <链接或分享文案> [--out <目录>] [--quality best|standard] [--metadata-only] [--max-mb 1024]');return;}
  for(let i=0;i<args.length;i++){
    const a=args[i];
    if(a==='--metadata-only')options.metadataOnly=true;
    else if(['--url','--out','--quality','--max-mb'].includes(a)){
      const v=args[++i];if(!v || v.startsWith('--'))throw Error(`${a} 缺少参数`);
      if(a==='--max-mb'){const n=Number(v);if(!Number.isFinite(n)||n<1||n>20480)throw Error('--max-mb 必须为 1..20480');options.maxBytes=Math.floor(n*1024**2);}else options[a.slice(2)]=v;
    }else throw Error(`未知参数：${a}`);
  }
  if(!options.url)throw Error('需要 --url 参数');if(options.quality && !['best','standard'].includes(options.quality))throw Error('--quality 只能是 best 或 standard');
  const result=await run(options);console.log(JSON.stringify(result,null,2));if(result.status==='partial')process.exitCode=2;
}
if(process.argv[1] && import.meta.url===pathToFileURL(realpathSync(resolve(process.argv[1]))).href)main().catch(e=>{console.log(JSON.stringify({status:'failed',error:errorText(e)},null,2));process.exitCode=1;});
