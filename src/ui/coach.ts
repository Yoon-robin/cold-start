/** 처음 두 번 미끄러질 때만, 스스로 잡아 보기 전까지만 잡는 법을 알려요. */
const SLIDE_TIPS = 2;
/** 빨간 표지에 브레이크를 이만큼 밟았으면 배운 것으로 보고 더 말하지 않아요. */
const BRAKE_LESSONS = 2;
/** 이보다 길게 흘렀다가 잡아야 드리프트로 쳐요(m). 차가 관성으로 도니 잠깐 비틀거려도 10 m는 넘게 흘러요. */
const DRIFT = 25;
/** 흐르기 시작한 때의 빠르기가 이만큼은 남아 있어야 잡은 거예요. 눈둑에 처박혀 멈춘 것과 길 밖으로 나간 것(isOff)은 칭찬하지 않아요. */
const KEPT = 0.5;

/** side는 미끄러져 가는 쪽(오른쪽이 +), isCaught는 방금 드리프트를 부딪히지 않고 잡았는지, hasCorner는 숫자가 적힌 코너 표지가 떠 있는지예요. */
export interface Moment { time: number; isTooFast: boolean; isBraking: boolean; slide: number; side: number; isCaught: boolean; speed: number; isOff: boolean; isOver: boolean; hasCorner: boolean }

/**
 * 처음 온 사람에게 그 일이 벌어진 순간에 한 줄로 알려요. 출발 전에 몰아서 알려 주면 달리면서 잊어요.
 * 배운 것은 다시 시작해도 되풀이하지 않아요.
 */
export class Coach {
  private lessons = 0;
  private slideTips = 0;
  private hasDrifted = false;
  private hasScale = false;
  /** 급한 말이 생기면 끝까지 보여 주지 않고 비켜 줄 글인지 */
  private canWait = false;
  private tip = '';
  private until = 0;
  private slide = 0;
  private entry = 0;
  private wasTold = false;

  restart(): void { this.until = this.slide = 0; this.wasTold = false; }

  /** 지금 보여 줄 글. slow는 이 기기에서 브레이크를 밟는 법이에요. */
  update({ time, isTooFast, isBraking, slide, side, isCaught, speed, isOff, isOver, hasCorner }: Moment, slow: string): string {
    const isSliding = slide > 4, wasSliding = this.slide > 4;
    if (isTooFast && isBraking && !this.wasTold) this.lessons++;
    this.wasTold = isTooFast && (isBraking || this.wasTold);
    if (isSliding && !wasSliding) this.entry = speed;
    if (isSliding && !wasSliding && !this.hasDrifted && this.slideTips < SLIDE_TIPS) {
      this.slideTips++;
      this.say(`미끄러져요. 핸들을 ${side < 0 ? '왼쪽' : '오른쪽'}으로 꺾어요`, time + 2);
    } else if (isCaught && this.slide >= DRIFT && speed > this.entry * KEPT && !this.hasDrifted && !isOff && !isOver) {
      this.hasDrifted = true;
      this.say(`드리프트 성공, ${Math.round(this.slide)} m`, time + 2.6);
    } else if (isTooFast && !isBraking && this.lessons < BRAKE_LESSONS && (this.canWait || time >= this.until - 0.9)) {
      this.say(`너무 빨라요. ${slow} 속도를 줄여요`, time + 0.9);
    } else if (hasCorner && !this.hasScale && !isTooFast && !isSliding && !isOver && time >= this.until) {
      // 첫 표지는 출발하고 곧은 길을 달릴 때 떠요. 그 뒤로는 바빠서 읽을 틈이 없어요.
      this.hasScale = true;
      this.say('숫자가 작을수록 급한 코너예요', time + 3.2, true);
    }
    this.slide = slide;
    // 길 밖에 처박힌 동안에는 잡는 법도 칭찬도 맞지 않아요.
    return time < this.until && !isOff ? this.tip : '';
  }

  private say(tip: string, until: number, canWait = false): void { this.tip = tip; this.until = until; this.canWait = canWait; }
}
