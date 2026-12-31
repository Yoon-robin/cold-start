// 지난 버전을 5184에 켜요. 지금 고치는 버전(5183)과 나란히 찍고 잴 때 써요. 끌 때는 Ctrl+C.
//   node tools/old.mjs [커밋 HEAD] [포트 5184]      그 커밋을 shots/old/에 꺼내고, 꾸러미는 이 저장소 것을 같이 써요
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, rmSync } from 'node:fs';

const [commit = 'HEAD', port = '5184'] = process.argv.slice(2);
const id = execFileSync('git', ['rev-parse', '--short', `${commit}^{commit}`], { encoding: 'utf8' }).trim(), folder = `shots/old/${id}`;
if (!existsSync(`${folder}/package.json`)) {
  mkdirSync(folder, { recursive: true });
  execFileSync('git', ['archive', '--format=tar', `--output=${folder}.tar`, id]);
  execFileSync('tar', ['-xf', `${id}.tar`, '-C', id], { cwd: 'shots/old' });
  rmSync(`${folder}.tar`);
}
console.log(`${id} → http://localhost:${port}`);
spawn(process.execPath, ['node_modules/vite/bin/vite.js', folder, '--port', port, '--strictPort'], { stdio: 'inherit' }).on('exit', (code) => process.exit(code ?? 0));
