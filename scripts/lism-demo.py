"""Generate the editor demo from the audited emitted DTS, never guessed macros."""
from pathlib import Path
import json

ROOT = Path(__file__).resolve().parents[1]
inventory = json.loads((ROOT / 'docs/lism-integration/firmware-inventory.json').read_text())
folder = ROOT / 'src/keyboards/lism'
definition = json.loads((folder / 'keyboard.json').read_text())
definition.update(bodyKeyCount=42, logicalKeyCount=58, fixedLayers=True)
definition['card'] = {'catch': '你的 LisM，你的配置。', 'note': 'Home／Work 接收器与键盘独立模式', 'labels': {}}
definition['links'] = {'guide': 'https://github.com/LinusJun/zmk-config-LisM'}
# Do not recommend the author's incompatible firmware as an update.
definition.pop('firmware', None)
definition['layout'] = definition['layout'][:42]
for position in range(42, 58):
    definition['layout'].append(dict(position=position, x=(position-42)*80, y=500,
                                    width=70, height=70, r=0, rx=0, ry=0))

def slot(id, half, label, position, positions, index, mode, uses, external=False):
    return dict(id=id, half=half, label=label, position=position, positions=positions,
                orientation=0, zeroshift={'slot': index}, preserveBindings=True,
                external=external, defaultType=mode, uses={'none': {}, mode: uses})

definition['slots'] = [
    slot('left-stick', 'left', '左手 4waystick', 33, [33,42,43,44,45], 0, 'stick4',
         {'42':'向上','43':'向右','44':'向下','45':'向左'}),
    slot('right-ball', 'right', '右手轨迹球', 38, [38], 0, 'trackball', {}),
    slot('jp19', 'left', 'Home JP19', 46, list(range(46,52)), 1, 'jp19',
         dict(zip(map(str,range(46,52)), ['向上','向下','向左','向右','按下','冲刺'])), True),
    slot('circlepad', 'left', 'Home CirclePad', 52, list(range(52,58)), 2, 'circlepad',
         dict(zip(map(str,[52,53,54,55,57]), ['向上','向下','向左','向右','冲刺'])), True),
]
definition['slots'][1]['pointer'] = {'processor':'trackball','scroll':'device_scroll','scrollDivisor':16}
definition['slots'][1]['ballRemoves'] = {'19': 39}
definition['modules'] = [
    {'type':'none','name':'关闭','zeroshiftMode':0},
    {'type':'stick4','name':'4waystick','zeroshiftMode':4},
    {'type':'trackball','name':'轨迹球','zeroshiftMode':5,'ballSizes':[12,14,19],'defaultBallSize':14},
    {'type':'jp19','name':'JP19','zeroshiftMode':6},
    {'type':'circlepad','name':'CirclePad','zeroshiftMode':7},
]
definition['behaviors'] = {
    'kb_route': {'name':'LisM Route','group':'LisM', 'values':[
        {'value':0,'label':'接收器自动连接'}, {'value':1,'label':'键盘独立模式'},
        *[{'value':10+i,'label':f'独立 BLE 配置 {i+1}'} for i in range(5)],
        {'value':30,'label':'连接接收器记录 1'}, {'value':31,'label':'连接接收器记录 2'}]},
    'stick_scroll': {'name':'Stick Scroll','group':'LisM','values':[
        {'value':25,'label':'向上滚动'}, {'value':65511,'label':'向下滚动'},
        {'value':4293328896,'label':'向左滚动'}, {'value':1638400,'label':'向右滚动'}]},
}
demo = {'maxLayers':8, 'scroll':200, 'layers':[
    {'name':layer['name'], 'bindings':[
        '&none' if b['behavior']=='screen_next' else '&'+b['behavior']+''.join(' '+str(p) for p in b['params']) for b in layer['bindings']
    ]} for layer in inventory['layers']
]}
for file, data in [('keyboard.json',definition), ('demo.json',demo)]:
    (folder/file).write_text(json.dumps(data,ensure_ascii=False,indent=2)+'\n')
print('Generated 42 body positions, 58 logical inputs, 8 layers / 464 audited bindings.')
