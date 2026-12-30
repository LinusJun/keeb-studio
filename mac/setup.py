"""Standalone desktop app, without Xcode or any Bluetooth entitlement override."""
from setuptools import setup
opts={
    'plist':{'CFBundleIdentifier':'com.linus.lismstudio.mac',
             'CFBundleName':'LisM Studio','CFBundleDisplayName':'LisM Studio',
             'CFBundleVersion':'30.0','CFBundleShortVersionString':'30.0',
             'LSUIElement':True,
             'NSBluetoothAlwaysUsageDescription':'仅在你选择“连接 Mac 已连接的 LisM”后访问当前已连接的 LisM，用于读取和修改键盘配置。',
             'NSBluetoothPeripheralUsageDescription':'连接你已经配对的 LisM 键盘进行配置。'},
    'excludes':['tkinter','PyInstaller','setuptools','pip','numpy','py2app','unittest','websockets','pytest'],
    'packages':['aiohttp','multidict','propcache','yarl','frozenlist','aiohappyeyeballs','aiosignal','attr','attrs','idna'],
    'includes':['receiver','local_server'],
    'resources':['web','Licenses','ssl_resources'],
    'strip':False,'arch':'arm64','argv_emulation':False}
setup(name="LisM Studio",app=['lism_mac.py'], options={'py2app':opts},version='30.0')
