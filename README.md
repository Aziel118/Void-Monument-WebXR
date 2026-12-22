# Void Monument · WebXR

Unity VR 项目 [`Void Monument`](../Void%20Monument) 的 Three.js + WebXR 移植版本。这是一个**独立的新项目**，不依赖、不修改原 Unity 工程的任何文件。

## 发布到网站

这个文件夹对应 GitHub 仓库 `Aziel118/Void-Monument-WebXR` 的 **`xr-source` 分支**（网站首页在 `main` 分支）。在 VS Code 里提交并“同步/推送”到 `xr-source` 后，GitHub Actions 会自动：

1. 用 Vite 构建这个项目，生成 `webxr.html`；
2. 下载 Releases 里压缩分段好的模型；
3. 和 `main` 分支的首页合在一起，发布到 https://aziel118.github.io/Void-Monument-WebXR/ 。

大约几分钟后线上更新，进度在仓库的 Actions 页面可以看到。

**改了模型（.glb）时**：`public/models/` 里的原始模型太大，不进 git。先运行

```bash
npm run pack-models -- P2.glb
```

它会把模型压缩、切成 18MB 以内的分段放进 `packed-models/`，并更新 `src/scenes/modelParts.json`。把 `packed-models/` 里的文件上传到一个新的 GitHub Release（标签以 `models-` 开头，例如 `models-2027-01-10`），再提交推送 `modelParts.json`。

本地 `npm run dev` 直接读 `public/models/` 里的原始模型，不需要打包。

## 运行

```bash
npm install
npm run dev
```

打开终端里给出的 `http://localhost:5173`。桌面浏览器里没有头显也能预览：拖拽旋转视角，点击场景中发光的圆环传送门即可切换关卡。

### 用头显真机测试

WebXR 需要"安全上下文"（HTTPS，或 localhost）。要用头显通过局域网访问电脑上的开发机：

```bash
npm run dev -- --host
```

然后头显浏览器里通常需要用 `https://<你的局域网IP>:5173`（多数移动端 WebXR 只信任 HTTPS）。最简单的做法是用 [ngrok](https://ngrok.com/) 之类的工具把本地端口转发成一个临时 HTTPS 地址，或者给 Vite 配置本地证书（`@vitejs/plugin-basic-ssl`）。

## 结构

```
src/
  main.js               入口：渲染器/相机/灯光/桌面菜单/渲染循环
  xr/controllers.js      手柄射线 + 传送(teleport)锁定移动 + 传送门选取
  scenes/
    levelConfig.js        8 个关卡的数据表（对应原 Unity 8 个 Build 场景）
    sceneManager.js        关卡加载/卸载、传送门生成，对应原 SceneSwitcher.cs 的语义
  world/
    portal.js              可交互传送门标记（环形+文字标签）
    environment.js          还原每个场景真实的 Unity 天空盒（全景图/立方体贴图）+ 反射用 HDR
  behaviors/
    rotateSelfY.js          对应原 RotateSelfY.cs：物体每帧绕自身本地 Y 轴旋转
public/
  models/*.glb            从 Unity 批量导出的真实模型（见下）
  sky/*                    从每个场景 RenderSettings.m_SkyboxMaterial 顺藤摸瓜找到的真实天空贴图（已压缩）
  hdr/*                    P1、P3 场景里用于反射（不是天空盒）的原始 HDR/EXR
```

## 场景导航方式（相对原项目的改动）

原项目通过 `SceneSwitcher.cs` + Unity UI 按钮在 8 个场景间跳转，具体每个场景的按钮如何连线（哪个按钮指向哪个场景）需要读取 Unity 场景内的 UI 布局才能 1:1 还原，工作量较大且价值有限。这里改为更适合 VR 的**中心枢纽 + 传送门**结构：

- `玉石神器`（原 `Main Artifect.unity`）是枢纽，四周环绕 7 个传送门分别通向 P1–P7
- 每个 P 区里有一个"返回"传送门回到枢纽
- 进入任意场景时，默认视角会自动对准该场景中心（玉石神器/主体内容），不需要先转身找目标

手柄：按住扳机瞄准地面出现落点圆环，松开扳机传送；瞄准传送门时圆环变绿，松开扳机直接切换场景。桌面端拖拽鼠标环视、点击发光传送门切换场景。

桌面用的 `OrbitControls` 直接控制的是"玩家 rig"（`playerRig`，一个不带父级的空 Group），而不是相机本身——相机固定挂在 rig 下方（本地坐标 `(0,1.6,0)`）。这是因为 `OrbitControls` 内部按"自己控制的物体没有父级位移"来做世界坐标运算，如果直接控制作为 `playerRig` 子物体的相机，每次传送逻辑移动 `playerRig` 之后，`OrbitControls` 下一帧就会用旧的世界坐标数学结果覆盖相机的本地坐标，导致视角和实际所在关卡完全对不上（早期版本出现过点不中传送门、镜头方向错乱的问题，根源就在这里）。

## 模型是怎么导出的

真实模型不是手工重建的，而是从 Unity 里批量导出的，具体流程：

1. 把 `Void Monument` 整个 Unity 工程复制到一个一次性临时目录（原工程分毫未动）
2. 在临时副本里给 `Packages/manifest.json` 加一行 Unity 官方包 `com.unity.cloud.gltfast`（glTFast，支持 Editor 脚本导出）
3. 写一个 Editor 脚本 `Assets/Editor/WebXRExporter.cs`，依次打开 Build Settings 里的 8 个场景，用 glTFast 的 `GameObjectExport` API 把每个场景的根物体导出成自带纹理的 `.glb`
4. 用 `Unity.exe -batchmode -nographic -executeMethod WebXRExporter.ExportAll` 无头运行导出
5. 把导出的 8 个 `.glb` 拷进本项目 `public/models/`，临时副本随后被删除

**导出脚本按物体名过滤的坑**：一开始只在"场景根节点"这一层过滤掉 XR Origin / Main Camera / EventSystem 之类的装配物体，但实际它们全被包在一个叫 `XR Interaction Setup` 的父节点下面，根节点名字本身没命中过滤规则，导致这些开发期用的空物体也被导出进了每个 `.glb`。后来改成在**运行时**（`sceneManager.js` 的 `pruneRigObjects`）按名字关键词递归清理，而不是重新跑一遍 Unity 导出。另外 glTFast/Three.js 的 `GLTFLoader` 会把物体名里的空格换成下划线（`XR Interaction Setup` → `XR_Interaction_Setup`），过滤名字匹配时要按字母数字比较，不能直接按原始 Unity 名字里的空格去匹配。

**天空盒是怎么找到真实素材的**：Unity 的 Skybox 是 `RenderSettings.m_SkyboxMaterial` 指向的一个材质，不属于任何 GameObject，glTFast 导出场景物体时不会带上它。做法是直接读每个 `.unity` 场景文件里的 `m_SkyboxMaterial` GUID，顺着 GUID 找到对应的 `.mat`，再找到材质里引用的贴图（`Skybox/Panoramic` 材质用 `_MainTex` 单张全景图，`Skybox/6 Sided` 材质用 `_FrontTex`/`_BackTex`/`_LeftTex`/`_RightTex`/`_UpTex`/`_DownTex` 六张贴图），最后压缩成 web 用的 jpg 放进 `public/sky/`。P4、P5 两个场景确认引用的是 Unity 内置默认天空盒（没有自定义素材），所以这两个场景用纯色蓝天兜底，其余 6 个场景都还原了真实素材。

## 已知局限 / 后续可优化项

- **描边效果未移植**：原项目用的 `Easy Performant Outline` 插件是自定义渲染管线特性，这里没有做 1:1 移植。
- **材质是近似而非精确还原**：天空盒素材已经找到真实贴图并还原（见上），但场景里其它自定义 Shader 材质（`glass.mat` 玻璃、`Lake.mat` 水面等）在导出/PBR 转换后视觉效果可能和原版有出入，比如水面/玻璃的反射目前只是普通 PBR 材质 + 环境贴图，没有专门的水面波纹/折射效果，可能需要后续手动调整材质参数或加自定义 shader。
- **P4、P6 的源文件是 `.blend`**（而非 FBX）：批量导出日志显示这两个场景的 `.blend` 导入本身没有报错，但导出的 `P4.glb`（3.4MB）、`P6.glb`（5MB）明显比其它场景小很多，建议实际用头显/预览确认这两个区域的模型细节是否完整。
- **贴图体积较大**：原始贴图里有不少 2K/4K/8K 的 PBR 贴图，导出后 `public/models/` 总体积约 620MB（其中 `P2.glb` 180MB、`P7.glb` 188MB 最大）。本地/局域网测试没问题，但如果要真正部署到线上给头显加载，建议后续用 [gltf-transform](https://gltf-transform.dev/) 之类的工具把贴图转成 KTX2/Basis 压缩格式、做 Draco/meshopt 几何体压缩，否则头显上加载时间和显存压力会比较大。
- **`TreeDissolveEffect.cs` 没有移植**：原脚本本身是空实现（`Start`/`Update` 都是空的），没有任何可迁移的逻辑。
- 沉浸式 WebXR 会话（真机头显进入 VR 之后的效果）尚未用真实头显验证过，只做过桌面浏览器（非 XR）预览：模型加载、灯光、传送门点击切换、玉石神器自转都工作正常，控制台无报错。
