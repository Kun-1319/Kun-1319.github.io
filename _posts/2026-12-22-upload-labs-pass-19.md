---
layout: post
title: Upload-Labs第19关MyUpload类封装与重命名竞争审计Writeup
date: "2026-12-22 16:20:00 +0800"
categories: [CTF, Upload-Labs, Web]
tags: [upload-lab, file-upload, myupload, rename-race, path-concat, web]
---

## 一、学习环境

- 靶机：Upload-Labs第19关MyUpload类封装与重命名竞争审计（目录：`Pass-19/index.php`）
- 地址：本地phpStudy环境upload-labs靶场（`D:\phpstudy_pro\WWW\upload-labs\Pass-19`），具体访问端口以本机服务为准
- 本地环境：Windows环境phpStudy与OWASP BWA，192.168.216.129
- 常用工具：Burp Suite Proxy、Burp Repeater、浏览器DevTools、VS Code代码审计

## 二、题目信息

- 平台：Upload-Labs
- 题型：Web，文件上传第19关
- 请求方式与参数：POST（multipart/form-data），核心参数为`upload_file`（上传文件字段）与`submit`（表单提交触发标志）
- 核心关注点：`MyUpload::move()`无斜杠路径拼接、`MyUpload::renameFile()`滞后重命名与宽泛白名单配置
- 考点：第三方旧版上传类审计、`move()`到`rename()`竞争窗口、缺失目录分隔符拼接缺陷与过宽白名单风险

## 三、解题思路

在实际项目审计中，开发人员经常直接复用年代久远的开源上传工具类，并误以为“封装成面向对象类就足够专业安全”。Pass-19正是这种真实场景的缩影：`index.php`引入了一个写于2002年的PHP4风格类`MyUpload`（位于`Pass-19/myupload.php`），表面上提供了错误码枚举、扩展名白名单、体积上限与自动重命名等完整功能。然而深入逐行审计`index.php`、`config.php`与`myupload.php`三份源码后，我们会发现路径分隔符缺失、白名单过于宽泛、先移动后重命名的竞争窗口、重命名失败不回滚以及过时语法等多重安全隐患。

`Pass-19/index.php`第11行以秒级时间戳`$imgFileName = time()`作为新文件名基名，第12行实例化`MyUpload`并调用`$u->upload(UPLOAD_PATH)`。在`myupload.php`的`upload()`方法内部，程序依次执行`isUploadedFile()`、`setDir($dir)`、`checkExtension()`、`checkSize()`、可选的`checkFileExists()`（默认标志`cls_file_exists = 0`因此跳过），随后调用`move()`将临时文件移动到`$this->cls_upload_dir . $this->cls_filename`，最后才调用`renameFile()`把文件改名为`$this->cls_file_rename_to . strrchr($this->cls_filename, ".")`。值得注意的是，`config.php`中`UPLOAD_PATH`定义为`"../upload"`而末尾没有斜杠，导致`move()`与页面回显路径直接拼接成`../upload原文件名`这种跨目录语义错位路径。

审计封装型上传类必须穿透调用入口，逐个审查类属性默认值与每个内部方法的真实实现。第一，检查跨文件契约一致性，核对调用方传入的`$dir`参数是否符合类内部假设的尾部斜杠约定。第二，逐项核查默认安全配置，重点检视`cls_arr_ext_accepted`是否混入活跃网页格式、`cls_max_filesize`是否过大、`cls_file_exists`覆盖保护是否默认关闭。第三，追踪`move()`与`renameFile()`之间的时序间隙，确认是否存在重命名竞争窗口以及`RENAME_FAILURE`状态码返回时是否缺少清理回滚。第四，排查PHP4遗留语法在现代PHP版本中的兼容性与弱随机数问题。

## 四、解题步骤

1、基线抓包与报文结构分析。打开对应练习页面并在Burp Suite Proxy与浏览器DevTools网络面板中捕获一次正常业务交互，记录真实请求行、关键请求头、会话标识与参数载体，确认请求最终落到`Pass-19/index.php`。以下为依据关卡本地源码结构整理的典型基线HTTP报文示例。

```http
POST /upload-labs/Pass-19/index.php HTTP/1.1
Host: 192.168.216.129
Content-Type: multipart/form-data; boundary=----WebKitFormBoundaryPass19
User-Agent: Mozilla/5.0
Accept: text/html,application/xhtml+xml
Connection: close

------WebKitFormBoundaryPass19
Content-Disposition: form-data; name="upload_file"; filename="doc.jpg"
Content-Type: image/jpeg

[binary JPEG image content]
------WebKitFormBoundaryPass19
Content-Disposition: form-data; name="submit"

上传
------WebKitFormBoundaryPass19--
```

上传合规图片`doc.jpg`且`../upload`可写时，类方法先通过扩展名与32MB大小检查，随后`move()`将文件写至`../uploaddoc.jpg`（因`UPLOAD_PATH`缺少尾部斜杠而写到了父级目录而非`upload`子目录内部），再经`renameFile()`改为`../upload`加时间戳加`.jpg`。`index.php`收到状态码1后，第17行同样拼接出缺失斜杠的`$img_path`并渲染img标签。这从运行现象上直接证实了跨文件目录契约不一致导致的路径拼接缺陷，也是黑盒容易困惑而白盒一眼定位的典型问题。

2、输入源与前置逻辑定位。顺着`index.php`第10至17行追踪至`myupload.php`第47至58行，可以清晰看到多个危险默认值。`cls_max_filesize`设为33554432字节（32MB），远超普通图片场景所需。`cls_arr_ext_accepted`不仅包含图片，还放行了`.html`、`.xml`、`.doc`、`.pdf`、`.zip`、`.rar`、`.7z`等15种后缀，其中`.html`与`.xml`可直接导致存储型XSS或主动内容执行。`cls_file_exists`默认为0，意味着同名文件覆盖检查被直接跳过。同时，`cls_filename`直接接收`$_FILES["upload_file"]["name"]`而从未调用`basename()`，`strrchr()`也未过滤尾随空字符或异常路径成分。此外，`Pass-19/myupload.php`第67行使用与类名相同的PHP4构造函数`function MyUpload(...)`，在PHP7中已废弃，在PHP8中不再作为构造函数自动执行。

3、核心汇聚点白盒审计。核心风险聚集在`myupload.php`的四个方法之间。第一，`move()`第145行直接拼接`$this->cls_upload_dir . $this->cls_filename`而未规范化尾部斜杠或调用`basename()`，结合`config.php`的`"../upload"`配置，既导致目标目录偏离预期，也带来潜在的相对路径越界风险。第二，`upload()`第244至256行将`move()`置于`renameFile()`之前，同样构成TOCTOU竞争窗口：在移动完成到重命名结束之间，文件以用户原始名称短暂暴露；更严重的是，若`rename()`失败返回状态码2，`upload()`直接返回结果而不会调用`unlink()`清理已落盘的原文件。第三，`checkExtension()`第117行仅用`strtolower(strrchr(...))`校验最后扩展名，完全没有检测MIME类型或真实文件内容。第四，`index.php`传入秒级`time()`作为重命名基名，且`renameFile()`自带的后备分支仍使用弱随机函数`mt_srand((double)microtime()*1000000)`与`mt_rand()`，并发上传易产生覆盖与可预测路径。

4、边界对照与响应观测。在Burp Repeater与浏览器DevTools中固定无关变量，对照正常基线与边界输入在HTTP状态码、响应体结构、DOM渲染或服务时延上的差异。以下为受控诊断与代码审计对照记录。

```text
[源码审计链] index.php+config.php+myupload.php关键缺陷清单
1. 路径拼接错位 (config.php L11 + myupload.php L145 + index.php L17)
   UPLOAD_PATH = "../upload"（无末尾斜杠）
   拼接结果    = "../upload" . "doc.jpg" -> "../uploaddoc.jpg"
   安全影响    = 实际写入路径偏离隔离目录，同时缺basename()易越界

2. 先移动后重命名竞争窗口 (myupload.php L244-L256)
   步骤A: move()以用户原始文件名落地目标路径
   步骤B: renameFile()重命名为time().extension
   步骤C: 若rename失败返回状态码2，缺少unlink()回滚清理

3. 宽泛白名单与零内容检测 (myupload.php L52-L54、L113-L122)
   允许列表含: .html/.xml（存储型XSS风险）及多种文档压缩包后缀
   检测深度  : 仅检查strtolower(strrchr())，无MIME与魔数校验

4. 命名冲突与默认覆盖 (myupload.php L55、L180-L188、index.php L11)
   cls_file_exists = 0（跳过重名检查）
   外部传入基名    = time()（秒级可预测且高并发冲突）
   内部后备随机    = mt_srand(microtime)+mt_rand（非密码学安全）

5. PHP版本兼容性隐患 (myupload.php L67)
   PHP4风格构造函数function MyUpload()在PHP8中失效
```

5、工程级修复与安全加固。对于`MyUpload`这类年代久远且架构陈旧的上传组件，工程上应优先整体替换而非零碎打补丁。若必须短期修复，第一，显式修正路径契约，在`setDir()`中用`realpath()`校验合法目录并统一追加`DIRECTORY_SEPARATOR`，同时对目标路径做严格前缀校验与`basename()`净化。第二，彻底消除`move()`再`renameFile()`的两段式操作，先在临时文件阶段完成扩展名严格白名单（仅保留业务必需的`.jpg`、`.png`、`.gif`，移除`.html`、`.xml`等主动内容格式）、文件大小收敛、`finfo`真实MIME验证与图像重编码，再用`random_bytes()`生成最终唯一文件名并一次性移动到位。第三，在任何失败路径上保障清理回滚，禁止残留已写入文件。第四，升级为现代PHP8类结构（`__construct`、严格类型声明与异常机制），并将存储目录移至Web根目录外或独立静态域名下。

6、修复后回归验证。修复后应在本地受控环境执行全面回归验证。第一，检查合规图片是否精准写入目标`upload`子目录内部而非父级拼接路径，确认数据库或响应返回的文件路径与磁盘实际位置完全一致。第二，验证`.html`、`.xml`及非业务后缀文件被严格拒绝，不再出现高危静态网页内容落盘。第三，验证高并发与同秒多次上传均生成不重复的高熵文件名，不存在覆盖与原始文件名瞬时暴露现象。第四，模拟目标文件不可重命名或目录权限异常场景，确认程序不遗留半成品文件且日志清晰记录状态码，同时在PHP7与PHP8环境验证构造函数与类型声明正常工作。本文基于本地upload-labs真实PHP源码与OWASP防护资料整理，所有诊断记录与修复验证均在防御性、可控教学口径下编写，未在公网或未授权环境执行真实攻击，也未伪造通关结果。

## 五、踩坑记录

1、盲目信任第三方旧版上传类而未审计默认配置。

- 现象：开发以为复用封装类已涵盖安全校验，实际却放行了`.html`、`.xml`并关闭了重名检查。
- 原因：`MyUpload`是2002年的通用示例类，默认允许15种后缀、32MB上限且`cls_file_exists`设为0。
- 解决：引入任何第三方组件前必须审查默认白名单与边界配置，优先使用维护活跃的现代库并按最小集合裁剪。

2、忽略UPLOAD_PATH缺少尾部斜杠引发的跨目录写盘。

- 现象：文件没有出现在预期的`upload/`目录中，页面图片预览也可能因路径错位异常。
- 原因：`config.php`定义`../upload`无末尾斜杠，而`MyUpload`直接做字符串拼接未补齐分隔符。
- 解决：统一使用`rtrim($dir, "/\\") . DIRECTORY_SEPARATOR`规范路径，并结合`realpath()`校验结果位于合法根目录内。

3、忽视rename失败返回状态码2时不执行回滚清理。

- 现象：当系统报错“文件已经被上传但没有重命名”时，原始文件其实仍留在目标位置。
- 原因：`upload()`在`renameFile()`失败后直接返回状态码2，没有追加`unlink()`清理已`move()`的原文件。
- 解决：消除两段式落盘并直接以最终随机名写入，或在任何异常分支通过事务式清理确保无残余文件。

4、沿用PHP4风格构造函数与弱随机命名策略。

- 现象：升级PHP8后类属性未初始化导致上传逻辑全线失效，并发上传出现秒级命名冲突。
- 原因：同名构造函数`function MyUpload()`已被PHP8移除，`time()`与`mt_rand()`熵值均不足。
- 解决：改用`__construct()`与严格类型声明，并将重命名逻辑升级为密码学安全的`random_bytes()`。

## 六、问题与解答

**问：为什么说Pass-19的MyUpload类同时存在路径缺陷和时序缺陷？**

答：路径缺陷源于`config.php`中`UPLOAD_PATH`值为`"../upload"`（不含尾随斜杠），而`myupload.php`第145行直接执行`$this->cls_upload_dir . $this->cls_filename`，加上未调用`basename()`净化，导致文件被写到`../upload原文件名`这一偏离预期的位置。时序缺陷在于`upload()`先调用`move()`把原始文件名写入目标位置，之后才调用`renameFile()`改名，并在重命名失败时缺乏回滚删除，形成竞争窗口与滞留风险。

**问：MyUpload允许上传.html和.xml后缀会带来什么安全后果？**

答：虽然`.html`和`.xml`不会由PHP解释器执行服务端代码，但在同源Web目录下它们属于浏览器可直接解析渲染的主动内容格式。如果攻击者或恶意输入上传了含内联脚本的HTML或SVG/XML文档，其他用户访问该URL时脚本就会在站点同源上下文中执行，从而触发存储型XSS、会话窃取或钓鱼欺诈。对于只应接收图片的接口，必须从白名单中彻底剔除网页与标记文档后缀。

**问：相比Pass-18，Pass-19的竞争窗口有什么相同点和不同点？**

答：相同点在于两者都在重命名或最终定稿之前，将用户提交的文件以原始文件名落盘到了公开或半公开目录，导致`move`与`rename`之间存在瞬时暴露窗口。不同点在于Pass-18对非白名单后缀执行“先落地后删除”，而Pass-19在`move()`前做了扩展名检查，但在`renameFile()`失败返回状态码2时没有任何回滚删除逻辑，同时还叠加了无斜杠路径拼接、秒级时间戳命名和宽泛白名单等问题。

**问：为什么代码审计时要特别关注PHP4遗留上传类的构造函数写法？**

答：像`MyUpload`这种写于2002年的老代码使用与类名相同的方法`function MyUpload(...)`充当构造函数。在PHP7中会触发废弃告警（只是被`error_reporting(0)`隐藏），到了PHP8则会彻底丧失构造函数语义，导致实例化时文件名、临时路径与大小参数全部为空，使后续所有校验逻辑发生不可预测的退化。老旧组件往往同时伴随着弱随机函数与陈旧安全假设，建议直接替换而非继续沿用。

**问：在现代项目中设计安全文件上传组件应遵循哪些基本原则？**

答：应当坚持五项工程准则：一是最小白名单原则，扩展名、大小与真实MIME类型均按业务最小需求严格放行；二是先验后写原则，所有检查、重编码净化与哈希计算均在不可访问的临时区完成；三是高熵重命名原则，彻底抛弃用户文件名并改用随机标识；四是隔离存储原则，文件落入无脚本执行权限的独立域或对象存储并附加`nosniff`响应头；五是原子失败回滚原则，确保任何异常都不会在磁盘遗留半成品文件。

## 七、总结

- 封装成类的老旧第三方组件不代表安全，必须逐行审查默认白名单、路径拼接与异常处理分支。
- `UPLOAD_PATH`缺少尾部斜杠与`MyUpload::move()`直接拼接相叠加，造成了真实的跨目录写盘缺陷。
- 应消除`move()`后`rename()`的两段式落盘并补充失败回滚，彻底关闭重命名竞争与滞留窗口。
- 及时替换PHP4遗留语法、移除`.html`/`.xml`等主动内容格式，并将文件隔离至独立非执行存储。

参考资料：[Upload-Labs官方项目](https://github.com/c0ny1/upload-labs)、[OWASP文件上传防护指南](https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html)
