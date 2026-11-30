#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const exec = promisify(execFile);
async function check(command, args) {
  try {
    const { stdout } = await exec(command, args, { timeout: 10000, maxBuffer: 65536 });
    return { available: true, version: stdout.split('\n')[0] };
  } catch (error) {
    return { available: false, reason: error.code === 'ENOENT' ? 'not_installed' : 'command_failed' };
  }
}
const node = { available: Number(process.versions.node.split('.')[0]) >= 20, version: process.versions.node };
const curl = await check('curl', ['-q', '--version']);
const ffprobe = await check('ffprobe', ['-version']);
const ready = node.available && curl.available;
console.log(JSON.stringify({
  status: ready ? 'ready' : 'missing_dependencies',
  required: { node, curl }, optional: { ffprobe },
  warnings: ffprobe.available ? [] : ['ffprobe 未安装：仍可下载并校验文件格式与长度，不能保证报告视频尺寸和时长。'],
  network_tested: false,
  note: '此检查不访问平台；实际下载仍取决于链接有效性、平台和解析服务可用性。'
}, null, 2));
if (!ready) process.exitCode = 1;
