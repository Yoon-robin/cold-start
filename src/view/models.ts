import * as THREE from 'three';

const asked = new Map<string, Promise<unknown>>();

/** 게임 옆에 따로 둔 모델을 받아요. 그림(이름.webp)과 정점 묶음(이름.bin)이 한 벌이고, tag는 구운 도구가 적어 둔 둘의 지문이에요.
 *  못 받으면 null이고 다음에 다시 받아 봐요. 파일을 두 번 눌러 연 경우(file://)에도 null이라, 부르는 쪽은 그동안 코드로 그린 것을 세워 둬요. */
export function fetchModel<Model>(name: string, tag: string, read: (map: THREE.Texture, bytes: ArrayBuffer) => Model): Promise<Model | null> {
  const load = async () => {
    const map = new THREE.Texture(new Image());
    map.image.src = `./${name}.webp?v=${tag}`;
    const [reply] = await Promise.all([fetch(`./${name}.bin?v=${tag}`), map.image.decode()]);
    if (!reply.ok) throw new Error(`${reply.status}`);
    Object.assign(map, { flipY: false, premultiplyAlpha: true, colorSpace: THREE.SRGBColorSpace, anisotropy: 4, needsUpdate: true });
    return read(map, await reply.arrayBuffer());
  };
  if (!asked.has(name)) asked.set(name, location.protocol === 'file:' ? Promise.resolve(null)
    : load().catch((error: unknown) => { asked.delete(name); console.warn(`${name}을 받지 못했어요`, error); return null; }));
  return asked.get(name) as Promise<Model | null>;
}
