import type { Controls } from '../src/sim/car.ts';
import type { Drive, Mode } from '../src/sim/drive.ts';
import { START, STEP } from '../src/sim/road.ts';
import * as THREE from 'three';
import type { World } from '../src/view/world.ts';
import { botInput } from './bot.ts';

interface Game { readonly drive: Drive; readonly world: World; start(mode: Mode): void; clearTape(): void; readonly input: { read(): Controls } }

/** 개발 서버에서 window.rally로 쓰는 측정 도구. 화면 갱신 속도에 기대지 않고 직접 그려서 재요. */
export function createProbe(game: Game) {
  const quantile = (list: number[], p: number) => Number([...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * p))].toFixed(1));
  const place = (s: number, v = 16, lat = 0) => {
    const { drive, world } = game;
    drive.road.extend(s + 700);
    const p = drive.road.at(s);
    Object.assign(drive.car, { x: p.x + Math.cos(p.psi) * lat, z: p.z + Math.sin(p.psi) * lat, psi: p.psi, vx: v, vy: 0, r: 0, gear: 2, steer: 0, hand: 0 });
    drive.spot = { s, lat, index: Math.round((s - START) / STEP) };
    drive.outcome = null;
    // 눈보라가 앞지른 자리로 옮겨도 잡히지 않게 해요.
    Object.assign(drive, { front: s - 250 });
    world.settle();
    // 안 그러면 다시 보기가 아직 안 만든 풍경으로 뛰어 까맣게 보여요.
    game.clearTape();
  };
  return {
    place,
    /** 사람 대신 시험용 운전자가 몰아요. */
    ride(grip = 0.4) { game.input.read = () => botInput(game.drive, grip); },
    /** 여러 장면을 한 장에 모아 보여 줘요. */
    sheet(shots: { s: number; v?: number; lat?: number; view?: 'cabin' | 'hood' }[], columns = 3) {
      const { world, drive } = game;
      const stage = document.getElementById('stage') as HTMLCanvasElement;
      document.getElementById('sheet')?.remove();
      const sheet = document.createElement('canvas');
      sheet.id = 'sheet';
      sheet.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:99;object-fit:contain;background:#000';
      const w = Math.floor(1920 / columns), h = Math.round((w * stage.height) / stage.width);
      sheet.width = w * columns;
      sheet.height = h * Math.ceil(shots.length / columns);
      const g = sheet.getContext('2d')!;
      shots.forEach(({ s, v = 16, lat = 0, view = 'cabin' }, i) => {
        world.view = view;
        place(s, v, lat);
        for (let n = 0; n < 24; n++) { drive.step(botInput(drive), 1 / 60); world.render(1 / 30); }
        const x = (i % columns) * w, y = Math.floor(i / columns) * h;
        g.drawImage(stage, x, y, w, h);
        g.fillStyle = '#fff'; g.font = '16px sans-serif'; g.fillText(`${s} m`, x + 8, y + 20);
      });
      document.body.append(sheet);
    },
    /** 터널 안으로 산비탈이 뚫고 들어온 자리를 세요. */
    findLeaks(length = 3000) {
      const { drive, world } = game;
      const ray = new THREE.Raycaster(), down = new THREE.Vector3(0, -1, 0);
      const land = (world as unknown as { terrain: { group: THREE.Group } }).terrain.group;
      let points = 0;
      const leaks: string[] = [];
      drive.road.extend(length + 100);
      for (const note of drive.road.notes) {
        if (note.kind !== 'tunnel' || note.end > length) continue;
        for (let s = note.s + 2; s < note.end - 2; s += 2) {
          if ((s - note.s - 2) % 40 === 0) { place(s); world.scene.updateMatrixWorld(true); }
          for (const lat of [-4.8, -3, 0, 3, 4.8]) {
            const p = drive.road.at(s);
            ray.set(new THREE.Vector3(p.x + Math.cos(p.psi) * lat, p.y + 60, p.z + Math.sin(p.psi) * lat), down);
            const [hit] = ray.intersectObject(land);
            points++;
            if (hit && hit.point.y > p.y - 0.05) leaks.push(`${Math.round(s)}m/${lat} +${(hit.point.y - p.y).toFixed(1)}`);
          }
        }
      }
      return { points, count: leaks.length, some: leaks.filter((_, i) => i % Math.ceil(leaks.length / 6) === 0) };
    },
    /** 시험 운전자로 달리며 한 프레임에 드는 시간을 재요. */
    run(mode: Mode, seconds: number, budget = 20000) {
      game.start(mode);
      const { drive, world } = game;
      const gl = world.gl, pixel = new Uint8Array(4);
      const cpu: number[] = [], whole: number[] = [];
      const from = performance.now();
      while (!drive.outcome && drive.time < seconds && performance.now() - from < budget) {
        const a = performance.now();
        for (let k = 0; k < 2; k++) drive.step(botInput(drive, 0.45), 1 / 60);
        world.render(1 / 30);
        cpu.push(performance.now() - a);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        whole.push(performance.now() - a);
      }
      const show = (list: number[]) => ({ p50: quantile(list, 0.5), p95: quantile(list, 0.95), p99: quantile(list, 0.99), max: quantile(list, 1) });
      return { frames: cpu.length, cpu: show(cpu), whole: show(whole), at: Math.round(drive.distance), time: drive.time, outcome: drive.outcome };
    },
  };
}
