# 末日余生 · Dead Zone: Survivors

俯视角末日生存射击网页游戏，用 Three.js 制作，不需要安装。
A top-down zombie survival shooter for the browser, built with Three.js. No install needed.

**[▶ 在线试玩 · Play online](https://iwishgg.github.io/dead-zone-survivors/)**

![游戏画面 / Gameplay](screenshots/play.png)

## 简介 · About

病毒爆发后的第 47 天，你守着河边的小营地。白天外出搜刮物资，夜里尸潮会循着枪声而来。

Day 47 after the outbreak. You hold a small camp by the river. Scavenge for supplies by day; at night the horde follows the sound of your gunfire.

## 特色 · Features

| 中文 | English |
|---|---|
| 昼夜循环，饱食、水分、体力管理 | Day and night cycle with hunger, thirst and stamina |
| 3 把枪：手枪、步枪、霰弹枪，可升级 | 3 upgradable guns: pistol, rifle and shotgun |
| 11 种配件：枪口、瞄具、弹匣、下挂 | 11 attachments: muzzle, optic, magazine and underbarrel |
| 弹种穿透与护甲等级、耐久 | Ammo penetration against armor level and durability |
| 3 种丧尸，以及会开枪的掠夺者小队 | 3 zombie types, plus raider squads that shoot back |
| 背包负重、搜刮、工作台制作 | Carry weight, looting and workbench crafting |
| 音效由 WebAudio 实时合成 | Sound effects synthesized live with WebAudio |
| 支持键鼠和手机触屏 | Keyboard and mouse, or touch controls on phones |

## 操作 · Controls

| 按键 Key | 中文 | English |
|---|---|---|
| WASD | 移动 | Move |
| Shift | 冲刺 | Sprint |
| 鼠标左键 / Left mouse | 射击 | Shoot |
| 鼠标右键 / Right mouse | 瞄准 | Aim |
| R | 换弹 | Reload |
| 1 / 2 / 3 / 滚轮 Wheel | 切换武器 | Switch weapon |
| E | 互动 / 搜刮 | Interact / loot |
| Q | 快速治疗 | Quick heal |
| Tab | 背包与配件 | Backpack and attachments |
| F | 手电筒 | Flashlight |
| T | 切换弹种 | Switch ammo type |
| Z | 切换视角 | Change camera view |
| M | 小地图 | Minimap |
| H | 操作说明 | Show controls |
| Esc | 暂停 | Pause |

## 运行 · Run

下载后用 Chrome、Edge 或 Firefox 打开 `index.html`，或者启动一个本地服务器：
Download the project and open `index.html` in Chrome, Edge or Firefox, or start a local server:

```
python -m http.server 8765
```

然后访问 / Then visit <http://localhost:8765>

- 需要联网加载 Three.js，浏览器要支持 WebGL。
  Needs an internet connection to load Three.js, and a browser with WebGL.
- 游戏界面目前只有中文，进度不会保存。
  The in-game interface is currently Chinese only, and progress is not saved.

## 目录 · Structure

| 路径 Path | 中文 | English |
|---|---|---|
| `index.html` | 页面和界面结构 | Page and UI markup |
| `css/` | 界面样式 | UI styles |
| `js/data.js` | 物品、武器、配方数值 | Items, weapons and recipes |
| `js/game.js` | 主逻辑 | Main game logic |
| `js/combat.js` | 弹种、护甲、负重、掠夺者 | Ammo, armor, weight and raiders |
| `js/world.js`、`js/models.js` | 地图和模型 | World and models |
| `js/post.js`、`js/surface.js`、`js/fx.js` | 后期、材质、特效着色器 | Post-processing, surface and FX shaders |
| `assets/models/` | 3D 模型（GLB） | 3D models (GLB) |

## 致谢 · Credits

- [Three.js](https://threejs.org/) (MIT)
- [glsl-studies](https://github.com/gokayfem/glsl-studies) (MIT)：部分着色器改编自该项目，许可声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)。
  Some shaders are adapted from it; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).
- Cinderwatch (MIT)：后期画面风格的参考。 Reference for the post-processing look.
- forma：用于生成 3D 模型。 Used to generate the 3D models.
