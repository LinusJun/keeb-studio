/** The settings implemented by the LisM firmware, independent of upstream RIP. */
export type LisMPointerOptions = {
  numerator: number;
  denominator: number;
  yNumerator?: number;
  yDenominator?: number;
  scroll: number;
  snap: boolean;
  swapXY?: boolean;
};

export interface LisMPointerControl {
  readonly demo?: boolean;
  pointer(): Promise<LisMPointerOptions>;
  setPointer(value: LisMPointerOptions): Promise<unknown>;
}

export function validateLisMPointer(value: LisMPointerOptions) {
  if ((value.yNumerator===undefined)!==(value.yDenominator===undefined))throw Error('Y 轴倍率不完整');
  for (const n of [value.numerator, value.denominator, value.yNumerator??value.numerator, value.yDenominator??value.denominator,value.scroll]) {
    if (!Number.isInteger(n) || n < 1 || n > 1000) throw Error('倍率和分母需为 1–1000 的整数');
  }
  if(value.swapXY!==undefined && typeof value.swapXY!=='boolean') throw Error('坐标轴设置无效');
  if (typeof value.snap !== 'boolean') throw Error('Snap 状态不合法');
}

/** One editable demo session; neither device IO nor browser persistence. */
export class DemoLisMPointer implements LisMPointerControl {
  readonly demo = true;
  private value: LisMPointerOptions = {numerator: 1, denominator: 1, scroll: 16, snap: true};
  private saved = {...this.value};
  async pointer() { return {...this.value}; }
  async setPointer(value: LisMPointerOptions) {
    validateLisMPointer(value);
    this.value = {...value};
  }
  get unsaved() { return JSON.stringify(this.value) !== JSON.stringify(this.saved); }
  save() { this.saved = {...this.value}; }
  discard() { this.value = {...this.saved}; }
}

/** Exact rational. Never round an existing non-decimal ratio on save. */
export function parseAxis(text:string):[number,number] {
  const input=text.trim().replace('，','.').replace(',','.').replace('／','/');
  let n:number,d:number;
  if(/^\d{1,6}\/\d{1,6}$/.test(input)){
    [n,d]=input.split('/').map(Number);
  }else if(/^(?:\d{1,4}(?:\.\d{0,6})?|\.\d{1,6})$/.test(input)){
    const [whole,decimal='']=input.split('.');
    n=Number(whole+decimal);d=10**decimal.length;
  }else throw Error('请填写倍率，例如 1.83 或 183/100');
  if(!n||!d)throw Error('倍率和分母都需要大于 0');
  let x=n,y=d;
  while(y){const r=x%y;x=y;y=r;}
  if(n/x>1000||d/x>1000)throw Error('约分后的分子和分母均需在 1–1000 之间');
  return [n/x,d/x];
}
export function axisText(n:number,d:number):string {
  return (1000000*n)%d===0 ? String(n/d) : n+'/'+d;
}
