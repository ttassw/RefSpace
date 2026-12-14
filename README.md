# RefSpace

RefSpace 是给角色美术和视觉创作者做的本地参考画布。把参考、分组和修改意见放在一起，不用在图集和反馈文档之间来回找。

RefSpace is a local reference canvas for character artists. Arrange visual references, group them by purpose, and pair numbered annotations with review notes.

## 启动 / Quick start

需要 Node.js 20.19.x 或 22.12+，以及 npm。建议使用桌面 Chromium 浏览器。

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 4187 --strictPort
```

打开 `http://127.0.0.1:4187/flow/new`。这是首版候选的独立浏览器入口，不是客户端安装包。请勿将本地服务开放到公网。

## 示例 / Sample

把 `examples/` 里的两张原创示意图导入空白画板，一张用于整体轮廓，一张用于衣领和口袋。尝试把参考图放在一起，在衣领处加编号批注，并写下对应的修改意见。保存时用一个新建的测试目录，不要用已有白板目录。

## 维护 / Checks

`npm run check:web` 依次运行类型检查、代码检查、测试和构建。

这个候选不启动、不打包 Codex、即梦或 Anytype 的本地桥接服务。这些集成不在本版验收范围内。贡献者如发现问题，可用示例素材复现，避免上传工作画板、API 密钥或私人路径。

## License

RefSpace core is available under the [MIT License](LICENSE). Dependencies remain under their respective licenses.
