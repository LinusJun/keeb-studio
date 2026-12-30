import type {StudioSession} from '@4mplelab/keebline-zmk';
export interface StudioByteTransport {
  label:string;
  /** Opt-in, only during the two initial read-only discovery calls. */
  androidUsbHandshake?:boolean;
  resetUsbReply?:()=>void;
  diagnostics?:(event:{phase:string;message:string;action?:string;request?:string;attempt?:number})=>void;
  readable:ReadableStream<Uint8Array>;
  writable:WritableStream<Uint8Array>;
  abortController:AbortController;
  close():Promise<void>;
}
export function createStudioSession(transport:StudioByteTransport):Promise<StudioSession>;
