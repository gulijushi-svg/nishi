# 泥石界面预览

以下截图来自 Windows 上的 Edge，使用浏览器模拟不同视口。课表和待办使用演示数据。

## 手机

| 登录 | 首页 | 周课表 |
| :--: | :--: | :--: |
| [![欢迎登录](./login.png)](./login.png) | [![浅色首页](./home.png)](./home.png) | [![七天课表](./schedule.png)](./schedule.png) |

<details>
<summary>深色首页</summary>

<img src="./home-dark.png" alt="深色首页" width="360" />

</details>

## 桌面

[![桌面端双栏首页](./desktop.png)](./desktop.png)

## 字体和图像

- [全局样式](../src/styles/app.css) 首选系统中的苹方简体（`PingFang SC`）。正文、标签和标题分别使用 400、500、600 字重，表单控件继承相同字体。本次截图环境没有安装苹方，浏览器实际使用 Noto Sans SC。项目没有内嵌苹方字体文件。
- [页面 Logo](../src/nishi-logo.png) 直接使用[原生欢迎页 Logo](../../app/src/main/res/drawable-nodpi/ic_app_logo.png)。PWA 安装图标和 Apple 触控图标由 [iOS 原版图标](../../ios/NishiApp/Resources/Assets.xcassets/AppIcon.appiconset/AppIcon-1024.png) 等比缩放生成。
- 登录页、天光顶幅与桌面端左侧画布共用同一张[校园插画](../src/campus.webp)。该插画以 Wikimedia Commons 上 CC BY-SA 4.0 许可的[郑州师范学院图书馆与校园湖实景照片](https://commons.wikimedia.org/wiki/File:Library_of_Zhengzhou_Normal_University_20181123.jpg)为建筑与场景底图，经 `gemini-nano-banana-3` 重绘为晴朗水彩插画风格（非未经处理的原始实拍照片），再通过 FFmpeg 转为 WebP（1024×1024）随应用缓存。

<details>
<summary>实景转绘说明</summary>

- **实景建筑与湖面底图**：`File:Library_of_Zhengzhou_Normal_University_20181123.jpg`（CC BY-SA 4.0，郑州师范学院东校区图书馆主楼、弧形裙楼与校园湖实景）。
- **风格化处理**：保留郑州师范学院图书馆三列深蓝窗格、浅米石材竖条外立面、右侧红陶立面折边、弧形裙楼与湖岸护栏、湖心小岛和白天鹅，将深秋阴天实景转绘为晴朗夏日的通透水彩插画质感，并保持左上角纯蓝晴空以承接浅色文字。

</details>
