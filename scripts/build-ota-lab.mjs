import {build} from 'vite';
import react from '@vitejs/plugin-react';
await build({configFile:false,define:{'process.env.NODE_ENV':JSON.stringify('production')},base:'/',plugins:[react()],build:{
  lib:{entry:'tests-dfu/ota-ui.tsx',name:'OtaLab',formats:['iife'],fileName:()=> 'ota.js'},
  outDir:'.android-build/ota-ui',emptyOutDir:true
}});
