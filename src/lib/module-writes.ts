import type {ZeroShiftDescriptor} from '@4mplelab/keebline-zmk';
import type {ModuleType} from './definitions';
import type {SocketState} from './modules-view';

/** ZeroShift writes a whole side. Merge every changed slot before one write,
 * retaining all saved choices and refusing unknown/unsupported slots. */
export function moduleWrites(sockets: SocketState[], choice: Record<string, string>,
                             modules: ModuleType[], descriptor: ZeroShiftDescriptor) {
  const changed = sockets.filter(s => choice[s.slot.id] && choice[s.slot.id] !== s.savedType);
  return [...new Set(changed.map(s => s.slot.half))].map(side => {
    const declared = descriptor.sides.find(s => s.side === side);
    if (!declared) throw Error('设备未提供该模块分组');
    const ids = declared.slots.map((fw, i) => {
      const socket = sockets.find(s => s.slot.half === side && s.slot.zeroshift.slot === i);
      if (!socket) throw Error('模块数量与设备不一致，请重新读取');
      const type = choice[socket.slot.id] ?? socket.savedType;
      const mode = modules.find(m => m.type === type)?.zeroshiftMode;
      if (mode === undefined || !fw.modes.some(m => m.id === mode)) throw Error('设备不支持所选模块，未写入');
      return mode;
    });
    return {side, ids};
  });
}
